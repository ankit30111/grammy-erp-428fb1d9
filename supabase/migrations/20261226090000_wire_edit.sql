-- Wires: every code can be completed and corrected, the search starts from any detail, and a whole specification
-- sheet is compared at once. Only adds and replaces functions. No wire, BOM, PO or stock figure is changed by this file.

ALTER TABLE public.wire_decisions DROP CONSTRAINT IF EXISTS wire_decisions_choice_check;
ALTER TABLE public.wire_decisions ADD CONSTRAINT wire_decisions_choice_check CHECK (choice IN ('NEW', 'USE', 'LONGER', 'REPLACE', 'DETAILS'));
ALTER TABLE public.wire_text_issues ADD COLUMN IF NOT EXISTS settled_at timestamptz;
COMMENT ON COLUMN public.wire_text_issues.settled_at IS 'When somebody checked the wire and filled in what is right.';

-- Name and old text disagreed, and now the detail is filled in by a person: off the list, the row stays.
CREATE OR REPLACE FUNCTION public.wire_issues_settle(p_part uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.wire_text_issues i SET settled_at = now() FROM public.wires w
   WHERE i.part_id = p_part AND w.part_id = p_part AND i.settled_at IS NULL
     AND CASE i.field WHEN 'End-1' THEN w.end1_id IS NOT NULL AND NOT 'end1' = ANY (w.unverified) WHEN 'End-2' THEN w.end2_id IS NOT NULL AND NOT 'end2' = ANY (w.unverified)
           WHEN 'Length' THEN w.length_mm IS NOT NULL AND NOT 'length' = ANY (w.unverified) WHEN 'Gauge' THEN w.strands IS NOT NULL AND NOT 'gauge' = ANY (w.unverified) ELSE false END $$;

CREATE OR REPLACE FUNCTION public.wire_match(p_spec jsonb, p_wide boolean DEFAULT false)
RETURNS TABLE (part_id uuid, part_code text, name text, details jsonb, turned boolean, differences jsonb, length_diff numeric, very_close boolean,
               blocked boolean, needs_check boolean, identical boolean, used_in text, used_count int, stock numeric, lifecycle text, place int)
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
#variable_conflict use_column
DECLARE q public.wires := public.wire_read(p_spec); v_close numeric := (SELECT close_mm FROM public.wire_settings);
BEGIN
  -- Any detail starts the search; branched alone says nothing.
  IF num_nonnulls(q.end1_id, q.end2_id, q.seq1, q.seq2, q.colours1, q.colours2, q.length_mm, q.gauge, q.od_mm, q.wire_type) = 0 THEN RETURN; END IF;
  RETURN QUERY
  WITH s AS (  -- each wire as stored, and turned round
    SELECT w.part_id AS id, false AS t, w.end1_id AS e1, w.seq1 AS s1, w.colours1 AS c1, w.tt1_mm AS t1, w.end2_id AS e2, w.seq2 AS s2, w.colours2 AS c2, w.tt2_mm AS t2,
           ('end1' = ANY (w.unverified)) AS u1, ('end2' = ANY (w.unverified)) AS u2, w.* FROM public.wires w
    UNION ALL
    SELECT w.part_id, true, w.end2_id, w.seq2, w.colours2, w.tt2_mm, w.end1_id, w.seq1, w.colours1, w.tt1_mm, ('end2' = ANY (w.unverified)), ('end1' = ANY (w.unverified)), w.* FROM public.wires w
  ), c AS (
    SELECT s.*, a.is_bare AS b1, b.is_bare AS b2, qa.is_bare AS qb1, qb.is_bare AS qb2,
           CASE WHEN q.end1_id IS NULL THEN 'skip' WHEN s.e1 IS NULL THEN 'unknown' WHEN s.e1 <> q.end1_id THEN 'different' WHEN s.u1 THEN 'unchecked' ELSE 'same' END AS k1,
           CASE WHEN q.end2_id IS NULL THEN 'skip' WHEN s.e2 IS NULL THEN 'unknown' WHEN s.e2 <> q.end2_id THEN 'different' WHEN s.u2 THEN 'unchecked' ELSE 'same' END AS k2
      FROM s LEFT JOIN public.wire_connectors a ON a.id = s.e1 LEFT JOIN public.wire_connectors b ON b.id = s.e2
      LEFT JOIN public.wire_connectors qa ON qa.id = q.end1_id LEFT JOIN public.wire_connectors qb ON qb.id = q.end2_id
  ), k AS (
    SELECT c.*,
           CASE WHEN q.seq1 IS NULL AND q.seq2 IS NULL THEN 'skip'
                WHEN q.end1_id IS NULL OR q.end2_id IS NULL OR public.wire_path(q.seq1, qb1, q.seq2, qb2) IS NULL THEN CASE WHEN c.s1 IS NULL AND NOT coalesce(b1, false) THEN 'unknown' ELSE 'skip' END
                WHEN c.e1 IS NULL OR c.e2 IS NULL OR public.wire_path(c.s1, b1, c.s2, b2) IS NULL THEN 'unknown'
                WHEN public.wire_path(c.s1, b1, c.s2, b2) = public.wire_path(q.seq1, qb1, q.seq2, qb2) THEN 'same' ELSE 'different' END AS ks,
           CASE WHEN q.wire_count IS NULL THEN 'skip' WHEN c.wire_count IS NULL THEN 'unknown' WHEN 'wire_count' = ANY (c.unverified) THEN CASE WHEN c.wire_count = q.wire_count THEN 'unchecked' ELSE 'doubtful' END
                WHEN c.wire_count = q.wire_count THEN 'same' ELSE 'different' END AS kn,
           CASE WHEN q.strands IS NULL THEN 'skip' WHEN c.strands IS NULL THEN 'unknown' WHEN c.strands <> q.strands OR (c.gauge ~ '/' AND q.gauge ~ '/' AND c.gauge <> q.gauge) THEN 'different' WHEN 'gauge' = ANY (c.unverified) THEN 'unchecked' ELSE 'same' END AS kg,
           CASE WHEN q.tt1_mm IS NULL OR c.k1 = 'different' THEN 'skip' WHEN c.t1 IS NULL THEN 'unknown' WHEN c.t1 <> q.tt1_mm THEN 'different' WHEN c.u1 THEN 'unchecked' ELSE 'same' END AS kt1,
           CASE WHEN q.tt2_mm IS NULL OR c.k2 = 'different' THEN 'skip' WHEN c.t2 IS NULL THEN 'unknown' WHEN c.t2 <> q.tt2_mm THEN 'different' WHEN c.u2 THEN 'unchecked' ELSE 'same' END AS kt2,
           CASE WHEN q.length_mm IS NULL THEN 'skip' WHEN c.length_mm IS NULL THEN 'unknown' WHEN c.length_mm <> q.length_mm THEN 'different' WHEN 'length' = ANY (c.unverified) THEN 'unchecked' ELSE 'same' END AS kl,
           CASE WHEN q.colours1 IS NULL AND q.colours2 IS NULL THEN 'skip' WHEN c.c1 IS NULL AND c.c2 IS NULL THEN 'unknown'
                WHEN (q.colours1 IS NULL OR q.colours1 IS NOT DISTINCT FROM c.c1) AND (q.colours2 IS NULL OR q.colours2 IS NOT DISTINCT FROM c.c2) THEN 'same' ELSE 'different' END AS kc,
           CASE WHEN q.od_mm IS NULL THEN 'skip' WHEN c.od_mm IS NULL THEN 'unknown' WHEN c.od_mm = q.od_mm THEN 'same' ELSE 'different' END AS ko,
           CASE WHEN q.wire_type IS NULL THEN 'skip' WHEN c.wire_type IS NULL THEN 'unknown' WHEN c.wire_type = q.wire_type THEN 'same' ELSE 'different' END AS ky,
           CASE WHEN q.branched IS NULL THEN 'skip' WHEN c.branched IS NULL THEN 'unknown' WHEN c.branched <> q.branched THEN 'different' WHEN 'branched' = ANY (c.unverified) THEN 'unchecked' ELSE 'same' END AS kb
      FROM c
     WHERE (c.k1 <> 'different' AND c.k2 <> 'different') OR (p_wide AND (c.k1 IN ('same', 'unchecked') OR c.k2 IN ('same', 'unchecked')))
  ), kk AS (  -- without a connector only wires that share something with what was typed
    SELECT * FROM k WHERE q.end1_id IS NOT NULL OR q.end2_id IS NOT NULL
       OR (k.kn NOT IN ('different', 'doubtful') AND (k.kl <> 'different' OR abs(k.length_mm - q.length_mm) <= greatest(v_close, q.length_mm * 0.1)) AND k.kg <> 'different'
           AND ('same' IN (k.kn, k.kg, k.kl, k.kc, k.ko, k.ky) OR 'unchecked' IN (k.kn, k.kg, k.kl) OR (k.kl = 'different')))
  ), r AS (
    SELECT DISTINCT ON (k.id) k.*,
           (k.k1 = 'different')::int + (k.k2 = 'different')::int AS far,
           (k.k1 = 'unknown')::int + (k.k2 = 'unknown')::int AS blind
      FROM kk k ORDER BY k.id, (k.k1 = 'different')::int + (k.k2 = 'different')::int, (k.k1 = 'unknown')::int + (k.k2 = 'unknown')::int, array_position(ARRAY['same','skip','unknown','different'], k.ks), (k.kc = 'different'), (k.kt1 = 'different')::int + (k.kt2 = 'different')::int, k.t
  ), u AS (
    SELECT r.id, string_agg(x.code, ', ' ORDER BY x.code) FILTER (WHERE x.n <= 6) AS codes, count(x.code)::int AS n FROM r LEFT JOIN LATERAL (
      SELECT pp.part_code || CASE WHEN y.is_set THEN ' (set)' ELSE '' END AS code, row_number() OVER (ORDER BY pp.part_code) AS n
        FROM (SELECT b.parent_part_id AS pid, false AS is_set FROM public.bom b WHERE b.child_part_id = r.id AND b.is_active UNION SELECT l.set_part_id, true FROM public.wire_set_lines l WHERE l.wire_part_id = r.id) y JOIN public.parts pp ON pp.id = y.pid) x ON true
     GROUP BY r.id
  )
  SELECT p.id, p.part_code, btrim(p.name), public.wire_details(p.id), r.t,
         (SELECT coalesce(jsonb_agg(jsonb_build_object('field', d.f, 'state', d.k, 'text', d.x) ORDER BY d.o), '[]') FROM (VALUES
            (1, 'end1', r.k1, CASE r.k1 WHEN 'different' THEN 'other connector at End-1' WHEN 'unknown' THEN 'End-1 not known' END),
            (2, 'end2', r.k2, CASE r.k2 WHEN 'different' THEN 'other connector at End-2' WHEN 'unknown' THEN 'End-2 not known' END),
            (3, 'sequence', r.ks, CASE r.ks WHEN 'different' THEN 'different sequence' WHEN 'unknown' THEN 'sequence not known' END),
            (4, 'wire_count', r.kn, CASE r.kn WHEN 'different' THEN r.wire_count || ' wires, not ' || q.wire_count WHEN 'doubtful' THEN 'old text says ' || r.wire_count || ' wires, not checked' WHEN 'unknown' THEN 'number of wires not known' END),
            (5, 'gauge', r.kg, CASE r.kg WHEN 'different' THEN 'gauge ' || coalesce(r.gauge, r.strands::text) || ', not ' || q.gauge WHEN 'unknown' THEN 'gauge not known' END),
            (6, 'tt1', r.kt1, CASE r.kt1 WHEN 'different' THEN 'TT ' || public.wire_num(r.t1) || ' mm at End-1, not ' || public.wire_num(q.tt1_mm) WHEN 'unknown' THEN 'TT length at End-1 not known' END),
            (7, 'tt2', r.kt2, CASE r.kt2 WHEN 'different' THEN 'TT ' || public.wire_num(r.t2) || ' mm at End-2, not ' || public.wire_num(q.tt2_mm) WHEN 'unknown' THEN 'TT length at End-2 not known' END),
            (8, 'length', r.kl, CASE r.kl WHEN 'different' THEN public.wire_num(abs(r.length_mm - q.length_mm)) || ' mm ' || CASE WHEN r.length_mm < q.length_mm THEN 'shorter' ELSE 'longer' END WHEN 'unknown' THEN 'length not known' END),
            (9, 'colour', r.kc, CASE r.kc WHEN 'different' THEN 'other colours' WHEN 'unknown' THEN 'colours not known' END),
            (10, 'od', r.ko, CASE r.ko WHEN 'different' THEN 'OD ' || public.wire_num(r.od_mm) || ' mm, not ' || public.wire_num(q.od_mm) WHEN 'unknown' THEN 'OD not known' END),
            (11, 'type', r.ky, CASE r.ky WHEN 'different' THEN r.wire_type || ', not ' || q.wire_type WHEN 'unknown' THEN 'type not known' END),
            (12, 'branched', r.kb, CASE r.kb WHEN 'different' THEN CASE WHEN r.branched THEN 'branched' ELSE 'not branched' END WHEN 'unknown' THEN 'branched not known' END)) d(o, f, k, x) WHERE d.k <> 'skip'),
         r.length_mm - q.length_mm, coalesce(abs(r.length_mm - q.length_mm) <= v_close, false) AND r.far = 0 AND r.ks <> 'different',
         (r.k1 = 'different' AND NOT r.u1) OR (r.k2 = 'different' AND NOT r.u2) OR r.ks = 'different' OR r.kn = 'different',
         r.k1 <> 'same' OR r.k2 <> 'same' OR r.ks <> 'same' OR r.kn <> 'same',
         r.k1 = 'same' AND r.k2 = 'same' AND r.ks = 'same' AND r.kn = 'same' AND r.kg = 'same' AND r.kt1 IN ('same', 'skip') AND r.kt2 IN ('same', 'skip') AND r.kl = 'same' AND r.kc = 'same' AND r.ko = 'same' AND r.ky = 'same' AND r.kb = 'same',
         u.codes, u.n, coalesce((SELECT sum(b.quantity) FROM public.stock_balance b WHERE b.part_id = p.id), 0), p.lifecycle,
         (row_number() OVER (ORDER BY r.far, r.blind, (p.lifecycle <> 'ACTIVE'), array_position(ARRAY['same','skip','unknown','different'], r.ks), array_position(ARRAY['same','unchecked','skip','unknown','doubtful','different'], r.kn),
            CASE WHEN q.length_mm IS NOT NULL AND abs(r.length_mm - q.length_mm) <= v_close THEN 0 ELSE 1 END,
            array_position(ARRAY['same','unchecked','skip','unknown','different'], r.kg), (r.kt1 = 'different')::int + (r.kt2 = 'different')::int, abs(r.length_mm - q.length_mm) NULLS LAST, r.length_mm NULLS LAST, p.part_code))::int
    FROM r JOIN public.parts p ON p.id = r.id JOIN u ON u.id = r.id
   WHERE p.is_active AND p.category = 'Y'
   ORDER BY 16;
END $$;

CREATE OR REPLACE FUNCTION public.wire_use(p_part uuid, p_spec jsonb, p_checked boolean DEFAULT false, p_shown jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE q public.wires := public.wire_read(p_spec); w public.wires; m record; v_code text; v_ecn uuid; v_no text; v_choice text := 'USE';
BEGIN
  PERFORM public.wire_check_new(q);
  SELECT * INTO w FROM public.wires x WHERE x.part_id = p_part FOR UPDATE;
  SELECT * INTO m FROM public.wire_match(p_spec, true) x WHERE x.part_id = p_part;
  IF w.part_id IS NULL OR m.part_id IS NULL THEN RAISE EXCEPTION 'That wire does not fit. Look for it again'; END IF;
  v_code := m.part_code;
  IF m.lifecycle <> 'ACTIVE' THEN RAISE EXCEPTION '% is replaced and cannot be used for new work', v_code; END IF;
  IF m.blocked THEN RAISE EXCEPTION '% has another connector, sequence or number of wires, so it cannot be used here', v_code; END IF;
  IF m.needs_check AND NOT coalesce(p_checked, false) THEN RAISE EXCEPTION 'Check the wire or its drawing first: connectors, sequence and number of wires of % are not confirmed', v_code; END IF;
  IF EXISTS (SELECT 1 FROM public.ecns e WHERE e.old_part_id = p_part AND e.change_type = 'REVISION' AND e.status IN ('DRAFT', 'SUBMITTED', 'APPROVED')) AND q.length_mm > coalesce(w.length_mm, 0) THEN
    RAISE EXCEPTION 'A longer length of % is already waiting for approval', v_code; END IF;
  -- What the person confirmed is known from now on. The code, its name, text and length stay.
  IF p_checked AND m.needs_check THEN
    UPDATE public.wires SET
      end1_id = CASE WHEN m.turned THEN q.end2_id ELSE q.end1_id END, end2_id = CASE WHEN m.turned THEN q.end1_id ELSE q.end2_id END,
      seq1 = CASE WHEN m.turned THEN q.seq2 ELSE q.seq1 END, seq2 = CASE WHEN m.turned THEN q.seq1 ELSE q.seq2 END, wire_count = q.wire_count,
      unverified = ARRAY(SELECT v FROM unnest(unverified) v WHERE v NOT IN ('end1', 'end2', 'wire_count')), updated_by = auth.uid(), updated_at = now() WHERE part_id = p_part;
  END IF;
  -- The same wire was confirmed, so what the ERP did not know about it is known from now on. Nothing known is changed.
  IF p_checked THEN
    UPDATE public.wires x SET
      colours1 = coalesce(x.colours1, CASE WHEN m.turned THEN q.colours2 ELSE q.colours1 END), colours2 = coalesce(x.colours2, CASE WHEN m.turned THEN q.colours1 ELSE q.colours2 END),
      tt1_mm = coalesce(x.tt1_mm, CASE WHEN m.turned THEN q.tt2_mm ELSE q.tt1_mm END), tt2_mm = coalesce(x.tt2_mm, CASE WHEN m.turned THEN q.tt1_mm ELSE q.tt2_mm END),
      gauge = coalesce(x.gauge, CASE WHEN x.strands IS NULL OR x.strands = q.strands THEN q.gauge END), strands = coalesce(x.strands, q.strands),
      od_mm = coalesce(x.od_mm, q.od_mm), wire_type = coalesce(x.wire_type, q.wire_type), branched = coalesce(x.branched, q.branched),
      unverified = ARRAY(SELECT v FROM unnest(x.unverified) v WHERE NOT ((v = 'gauge' AND x.strands = q.strands) OR (v = 'branched' AND x.branched = q.branched) OR (v = 'length' AND x.length_mm = q.length_mm)))
     WHERE x.part_id = p_part;
    PERFORM public.wire_issues_settle(p_part);
  END IF;
  IF w.length_mm IS NULL OR q.length_mm > w.length_mm THEN
    v_choice := 'LONGER';
    INSERT INTO public.ecns (title, reason, change_type, old_part_id, new_part_id, wire_from_mm, wire_to_mm)
    VALUES (format('%s: %s mm%s', v_code, public.wire_num(q.length_mm), coalesce(', was ' || public.wire_num(w.length_mm) || ' mm', '')), 'Wire Maker: used for a longer wire. The higher length stays', 'REVISION', p_part, p_part, w.length_mm, q.length_mm) RETURNING id, ecn_no INTO v_ecn, v_no;
    PERFORM public.ecn_submit(v_ecn);
  END IF;
  INSERT INTO public.wire_decisions (part_id, part_code, choice, wanted, shown, checked, ecn_id) VALUES (p_part, v_code, v_choice, p_spec, p_shown, coalesce(p_checked, false), v_ecn);
  RETURN jsonb_build_object('id', p_part, 'part_code', v_code, 'ecn_id', v_ecn, 'ecn_no', v_no);
END $$;

/* The details of a wire that has a code. What is empty or was only copied from old text is filled in by whoever edits parts.
   A detail that is known, and any length, is corrected only by Management or Admin with a reason: it goes into BOMs and POs.
   An empty field in p_spec keeps what is stored. The code and its name stay. */
CREATE OR REPLACE FUNCTION public.wire_save_details(p_part uuid, p_spec jsonb, p_checked boolean DEFAULT false, p_reason text DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE q public.wires := public.wire_read(p_spec); o public.wires; n public.wires; p public.parts; v_old jsonb; v_new text[] := '{}'; v_changed text[] := '{}'; v_bad text; v_bare boolean;
BEGIN
  IF NOT public.can_edit_masters() THEN RAISE EXCEPTION 'Only R&D, Management or Admin can change a wire' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.parts WHERE id = p_part AND category = 'Y' AND is_active;
  IF p.id IS NULL THEN RAISE EXCEPTION 'Choose a wire'; END IF;
  INSERT INTO public.wires (part_id) VALUES (p_part) ON CONFLICT DO NOTHING;
  SELECT * INTO o FROM public.wires WHERE part_id = p_part FOR UPDATE; v_old := public.wire_details(p_part); n := o;
  -- Written from the other end: the same wire, so it is turned to how it is stored.
  IF q.end1_id <> q.end2_id AND q.end1_id = o.end2_id AND q.end2_id = o.end1_id THEN
    p_spec := p_spec || jsonb_build_object('end1', p_spec->'end2', 'end2', p_spec->'end1', 'seq1', p_spec->'seq2', 'seq2', p_spec->'seq1', 'colours1', p_spec->'colours2', 'colours2', p_spec->'colours1', 'tt1', p_spec->'tt2', 'tt2', p_spec->'tt1');
    q := public.wire_read(p_spec);
  END IF;
  n.end1_id := coalesce(q.end1_id, o.end1_id); n.seq1 := coalesce(q.seq1, o.seq1); n.colours1 := coalesce(q.colours1, o.colours1);
  n.end2_id := coalesce(q.end2_id, o.end2_id); n.seq2 := coalesce(q.seq2, o.seq2); n.colours2 := coalesce(q.colours2, o.colours2);
  SELECT is_bare INTO v_bare FROM public.wire_connectors WHERE id = n.end1_id; n.tt1_mm := CASE WHEN v_bare THEN coalesce(nullif(p_spec->>'tt1', '')::numeric, o.tt1_mm) END;
  v_bare := NULL; SELECT is_bare INTO v_bare FROM public.wire_connectors WHERE id = n.end2_id; n.tt2_mm := CASE WHEN v_bare THEN coalesce(nullif(p_spec->>'tt2', '')::numeric, o.tt2_mm) END;
  n.length_mm := coalesce(q.length_mm, o.length_mm); n.length2_mm := nullif(CASE WHEN q.length_mm IS NULL THEN o.length2_mm ELSE q.length2_mm END, n.length_mm);
  n.gauge := coalesce(q.gauge, o.gauge); n.strands := coalesce(q.strands, o.strands); n.od_mm := coalesce(q.od_mm, o.od_mm);
  n.wire_type := coalesce(q.wire_type, o.wire_type); n.branched := coalesce(q.branched, o.branched);
  n.wire_count := coalesce(nullif(greatest(public.wire_filled(n.seq1), public.wire_filled(n.seq2)), 0), o.wire_count);
  -- What is said must fit together. What is still missing may stay missing.
  SELECT string_agg(x, '; ') INTO v_bad FROM unnest(public.wire_problems(n)) x WHERE x ~ 'positions' OR (x ~ '^The same wires' AND n.seq1 IS NOT NULL AND n.seq2 IS NOT NULL)
     OR (x = 'End-1 colour of every wire' AND n.colours1 IS NOT NULL AND n.seq1 IS NOT NULL) OR (x = 'End-2 colour of every wire' AND n.colours2 IS NOT NULL AND n.seq2 IS NOT NULL);
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION '%: %', p.part_code, v_bad; END IF;
  SELECT array_agg(f) FILTER (WHERE had IS NULL OR (key = ANY (o.unverified) AND key <> 'length')), array_agg(f) FILTER (WHERE had IS NOT NULL AND (key = 'length' OR NOT key = ANY (o.unverified))) INTO v_new, v_changed
    FROM (VALUES ('End-1 connector', 'end1', o.end1_id::text, n.end1_id::text), ('End-1 sequence', 'seq1', o.seq1::text, n.seq1::text), ('End-1 colours', 'colours1', o.colours1::text, n.colours1::text), ('End-1 TT length', 'tt1', o.tt1_mm::text, n.tt1_mm::text),
      ('End-2 connector', 'end2', o.end2_id::text, n.end2_id::text), ('End-2 sequence', 'seq2', o.seq2::text, n.seq2::text), ('End-2 colours', 'colours2', o.colours2::text, n.colours2::text), ('End-2 TT length', 'tt2', o.tt2_mm::text, n.tt2_mm::text),
      ('Length', 'length', public.wire_num(o.length_mm), public.wire_num(n.length_mm)), ('Length at End-2', 'length', public.wire_num(coalesce(o.length2_mm, o.length_mm)), public.wire_num(coalesce(n.length2_mm, n.length_mm))),
      ('Gauge', 'gauge', coalesce(o.gauge, o.strands::text), coalesce(n.gauge, n.strands::text)), ('Wire OD', 'od', public.wire_num(o.od_mm), public.wire_num(n.od_mm)), ('Wire type', 'type', o.wire_type, n.wire_type), ('Branched', 'branched', o.branched::text, n.branched::text)) d(f, key, had, has)
   WHERE had IS DISTINCT FROM has;
  v_changed := coalesce(v_changed, '{}'); v_new := coalesce(v_new, '{}');
  IF 'Length' = ANY (v_changed) THEN v_changed := array_remove(v_changed, 'Length at End-2'); END IF;
  IF cardinality(v_changed) > 0 THEN
    IF NOT public.can_approve() THEN RAISE EXCEPTION '% of % is known already. Management or Admin corrects it', array_to_string(v_changed, ', '), p.part_code USING ERRCODE = '42501'; END IF;
    IF length(btrim(coalesce(p_reason, ''))) < 5 THEN RAISE EXCEPTION 'Write down why % of % is corrected', array_to_string(v_changed, ', '), p.part_code; END IF;
    IF 'Length' = ANY (v_changed) AND EXISTS (SELECT 1 FROM public.ecns e WHERE e.old_part_id = p_part AND e.change_type = 'REVISION' AND e.status IN ('DRAFT', 'SUBMITTED', 'APPROVED')) THEN RAISE EXCEPTION 'A new length of % is waiting for approval already', p.part_code; END IF;
    n.revision := coalesce(o.revision, 1) + 1;
  END IF;
  -- Filled in by a person = checked. With p_checked all of it was compared with the wire or its drawing.
  n.unverified := CASE WHEN p_checked THEN '{}' ELSE ARRAY(SELECT v FROM unnest(o.unverified) v WHERE NOT CASE v
      WHEN 'end1' THEN n.end1_id IS DISTINCT FROM o.end1_id OR n.seq1 IS DISTINCT FROM o.seq1 WHEN 'end2' THEN n.end2_id IS DISTINCT FROM o.end2_id OR n.seq2 IS DISTINCT FROM o.seq2
      WHEN 'wire_count' THEN n.seq1 IS NOT NULL OR n.seq2 IS NOT NULL WHEN 'length' THEN n.length_mm IS DISTINCT FROM o.length_mm
      WHEN 'gauge' THEN n.gauge IS DISTINCT FROM o.gauge WHEN 'branched' THEN n.branched IS DISTINCT FROM o.branched ELSE false END) END;
  UPDATE public.wires SET end1_id = n.end1_id, seq1 = n.seq1, colours1 = n.colours1, tt1_mm = n.tt1_mm, end2_id = n.end2_id, seq2 = n.seq2, colours2 = n.colours2, tt2_mm = n.tt2_mm, length_mm = n.length_mm, length2_mm = n.length2_mm,
         wire_count = n.wire_count, strands = n.strands, gauge = n.gauge, od_mm = n.od_mm, wire_type = n.wire_type, branched = n.branched, unverified = n.unverified, revision = n.revision, updated_by = auth.uid(), updated_at = now() WHERE part_id = p_part;
  PERFORM public.wire_issues_settle(p_part);
  IF 'Length' = ANY (v_changed) THEN  -- everybody who works with it is told
    INSERT INTO public.part_notices (part_id, kind, message, stock_at) VALUES (p_part, 'LENGTH', format('%s is %s mm, corrected from %s mm', p.part_code, public.wire_num(n.length_mm), public.wire_num(o.length_mm)),
      coalesce((SELECT sum(b.quantity) FROM public.stock_balance b WHERE b.part_id = p_part), 0));
  END IF;
  INSERT INTO public.wire_decisions (part_id, part_code, choice, wanted, shown, reason, checked) VALUES (p_part, p.part_code, 'DETAILS', p_spec, v_old, nullif(btrim(p_reason), ''), coalesce(p_checked, false));
  RETURN jsonb_build_object('part_code', p.part_code, 'filled', to_jsonb(v_new), 'corrected', to_jsonb(v_changed), 'details', public.wire_details(p_part));
END $$;

-- Every wire of a specification sheet: its closest three.
CREATE OR REPLACE FUNCTION public.wire_match_many(p_specs jsonb) RETURNS TABLE (line int, matches jsonb) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT (x.n - 1)::int, coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.place) FROM public.wire_match(x.s) m WHERE m.place <= 3), '[]')
    FROM jsonb_array_elements(CASE WHEN jsonb_array_length(p_specs) <= 100 THEN p_specs ELSE '[]' END) WITH ORDINALITY x(s, n) $$;

CREATE OR REPLACE FUNCTION public.wire_list() RETURNS TABLE (details jsonb, old_text text, lifecycle text, replaced_by text, issues jsonb, used_count int) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT public.wire_details(p.id), p.specification, p.lifecycle, r.part_code,
         coalesce((SELECT jsonb_agg(jsonb_build_object('field', i.field, 'name', i.in_name, 'text', i.in_text) ORDER BY i.field) FROM public.wire_text_issues i WHERE i.part_id = p.id AND i.settled_at IS NULL), '[]'),
         ((SELECT count(DISTINCT b.parent_part_id) FROM public.bom b WHERE b.child_part_id = p.id AND b.is_active) + (SELECT count(DISTINCT l.set_part_id) FROM public.wire_set_lines l WHERE l.wire_part_id = p.id))::int
    FROM public.parts p LEFT JOIN public.parts r ON r.id = p.replaced_by WHERE p.category = 'Y' AND p.is_active ORDER BY p.part_code $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['wire_save_details(uuid, jsonb, boolean, text)', 'wire_match_many(jsonb)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon'; EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated'; END LOOP;
  REVOKE ALL ON FUNCTION public.wire_issues_settle(uuid) FROM PUBLIC, anon, authenticated;
END $$;
