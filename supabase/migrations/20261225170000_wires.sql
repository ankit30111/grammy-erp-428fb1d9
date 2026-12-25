-- Wires: details in their own fields, matching before a new code, one controlled way to replace a code,
-- contents of a wire set, and those contents on the purchase order.
-- Only adds. No part code, name, specification text, BOM, PO or stock figure is changed by this file.

-- 1. Tables ------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wire_connectors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL UNIQUE,
  pins int CHECK (pins > 0), family text NOT NULL, is_bare boolean NOT NULL DEFAULT false,
  is_listed boolean NOT NULL DEFAULT true, created_by uuid DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (is_bare = (pins IS NULL)));
COMMENT ON TABLE public.wire_connectors IS 'Connectors at the end of a wire, e.g. 3 Pin 201: pins and family apart. TT = bare twisted and tinned end. is_listed false = found in old text only, not offered in the list.';
INSERT INTO public.wire_connectors (name, pins, family) SELECT p || ' Pin ' || f, p, f FROM (VALUES ('201', ARRAY[2,3,4,5,6,7,8,9]), ('101', ARRAY[3]), ('2515', ARRAY[2,3,4,6]), ('393', ARRAY[2,3,4])) v(f, ps), unnest(ps) p ON CONFLICT DO NOTHING;
INSERT INTO public.wire_connectors (name, pins, family, is_bare) VALUES ('TT', NULL, 'TT', true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.wires (
  part_id uuid PRIMARY KEY REFERENCES public.parts(id) ON DELETE CASCADE,
  end1_id uuid REFERENCES public.wire_connectors(id), seq1 text[], colours1 text[], tt1_mm numeric CHECK (tt1_mm > 0),
  end2_id uuid REFERENCES public.wire_connectors(id), seq2 text[], colours2 text[], tt2_mm numeric CHECK (tt2_mm > 0),
  length_mm numeric CHECK (length_mm > 0), length2_mm numeric CHECK (length2_mm > 0),
  wire_count int CHECK (wire_count > 0), strands int CHECK (strands > 0), gauge text, od_mm numeric CHECK (od_mm > 0),
  wire_type text CHECK (wire_type IN ('Ribbon', 'Single Core', 'Twisted Pair')), branched boolean,
  revision int NOT NULL DEFAULT 1, drawing_pending boolean NOT NULL DEFAULT false,
  unverified text[] NOT NULL DEFAULT '{}',
  created_by uuid DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now(), updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now());
COMMENT ON TABLE public.wires IS 'Details of a single wire (Y code) as on the wire specification sheet. unverified = fields copied from the old name or text that nobody checked yet. seq holds one entry per pin position, x = empty. length2_mm only when End-2 differs.';

CREATE TABLE IF NOT EXISTS public.wire_text_issues (
  part_id uuid NOT NULL REFERENCES public.parts(id) ON DELETE CASCADE, field text NOT NULL, in_name text, in_text text, PRIMARY KEY (part_id, field));
COMMENT ON TABLE public.wire_text_issues IS 'Where the old name and the old specification text of a wire disagree, or say something the ERP does not know. The field stays empty.';

CREATE TABLE IF NOT EXISTS public.wire_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), part_id uuid REFERENCES public.parts(id) ON DELETE SET NULL, part_code text NOT NULL,
  choice text NOT NULL CHECK (choice IN ('NEW', 'USE', 'LONGER', 'REPLACE')), wanted jsonb NOT NULL, shown jsonb, reason text, checked boolean NOT NULL DEFAULT false,
  ecn_id uuid REFERENCES public.ecns(id) ON DELETE SET NULL, decided_by uuid DEFAULT auth.uid(), decided_at timestamptz NOT NULL DEFAULT now());
COMMENT ON TABLE public.wire_decisions IS 'What a person chose in the Wire Maker, what they asked for and which close matches they were shown.';

CREATE TABLE IF NOT EXISTS public.wire_settings (one boolean PRIMARY KEY DEFAULT true CHECK (one), close_mm numeric NOT NULL DEFAULT 10 CHECK (close_mm >= 0));
COMMENT ON TABLE public.wire_settings IS 'Wires within close_mm of the wanted length are highlighted as very close. Highlight only.';
INSERT INTO public.wire_settings DEFAULT VALUES ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.wire_sets (part_id uuid PRIMARY KEY REFERENCES public.parts(id) ON DELETE CASCADE, updated_by uuid DEFAULT auth.uid(), updated_at timestamptz NOT NULL DEFAULT now());
COMMENT ON TABLE public.wire_sets IS 'C codes that are wire sets. Power cords and other cables are not here.';
CREATE TABLE IF NOT EXISTS public.wire_set_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), set_part_id uuid NOT NULL REFERENCES public.wire_sets(part_id) ON DELETE CASCADE,
  line_no int NOT NULL, usage text, wire_part_id uuid NOT NULL REFERENCES public.parts(id), quantity numeric NOT NULL CHECK (quantity > 0), UNIQUE (set_part_id, line_no));
CREATE INDEX IF NOT EXISTS wire_set_lines_wire_idx ON public.wire_set_lines (wire_part_id);
COMMENT ON TABLE public.wire_set_lines IS 'What is inside a wire set: usage name, wire and quantity per set. Information only: no stock, no planning.';

CREATE TABLE IF NOT EXISTS public.po_wire_details (
  purchase_order_item_id uuid NOT NULL REFERENCES public.purchase_order_items(id) ON DELETE CASCADE, set_part_id uuid NOT NULL REFERENCES public.parts(id),
  line_no int NOT NULL, usage text, wire_code text NOT NULL, quantity numeric NOT NULL, details jsonb NOT NULL, saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (purchase_order_item_id, line_no));
COMMENT ON TABLE public.po_wire_details IS 'Copy of the contents of a wire set, saved with the purchase order when it is approved. A later wire change does not touch it.';

CREATE TABLE IF NOT EXISTS public.part_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), part_id uuid NOT NULL REFERENCES public.parts(id), new_part_id uuid REFERENCES public.parts(id),
  kind text NOT NULL CHECK (kind IN ('REPLACED', 'LENGTH')), ecn_id uuid REFERENCES public.ecns(id), message text NOT NULL,
  stock_at numeric NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid());
CREATE INDEX IF NOT EXISTS part_notices_part_idx ON public.part_notices (part_id);
COMMENT ON TABLE public.part_notices IS 'The yellow bar: a wire was replaced or got longer. Kept for good; shown for 30 days and until the old stock is used up.';
CREATE TABLE IF NOT EXISTS public.part_notice_reads (notice_id uuid NOT NULL REFERENCES public.part_notices(id) ON DELETE CASCADE, user_id uuid NOT NULL DEFAULT auth.uid(), read_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (notice_id, user_id));
COMMENT ON TABLE public.part_notice_reads IS 'Who has read a wire change, so it leaves their tasks.';

CREATE TABLE IF NOT EXISTS public.ecn_set_swaps (ecn_id uuid NOT NULL REFERENCES public.ecns(id) ON DELETE CASCADE, set_part_id uuid NOT NULL REFERENCES public.wire_sets(part_id) ON DELETE CASCADE, PRIMARY KEY (ecn_id, set_part_id));
COMMENT ON TABLE public.ecn_set_swaps IS 'Wire sets in which an ECN swaps the wire.';

ALTER TABLE public.ecns ADD COLUMN IF NOT EXISTS wire_from_mm numeric, ADD COLUMN IF NOT EXISTS wire_to_mm numeric CHECK (wire_to_mm > 0);
ALTER TABLE public.ecns DROP CONSTRAINT IF EXISTS ecns_change_type_check;
ALTER TABLE public.ecns ADD CONSTRAINT ecns_change_type_check CHECK (change_type IN ('BOM_CHANGE', 'REPLACEMENT', 'CORRECTION', 'REVISION'));
ALTER TABLE public.part_vendors ADD COLUMN IF NOT EXISTS source text CHECK (source IN ('LOCAL', 'IMPORTED'));
COMMENT ON COLUMN public.part_vendors.source IS 'India or China for this vendor, so that a second source needs no second part code. Empty = as on the part.';

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['wire_connectors','wires','wire_text_issues','wire_decisions','wire_settings','wire_sets','wire_set_lines','po_wire_details','part_notices','part_notice_reads','ecn_set_swaps'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (%s)', t || '_read', t, CASE t WHEN 'part_notice_reads' THEN 'user_id = auth.uid()' ELSE 'public.has_role(NULL)' END);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- 2. Small helpers --------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wire_num(p numeric) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT rtrim(rtrim(to_char(p, 'FM999999990.99'), '0'), '.') $$;
-- One entry per pin position. "1-2", "1,2" and "1 2" are the same; an empty position is x.
CREATE OR REPLACE FUNCTION public.wire_seq(p text) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT array_agg(CASE WHEN m[1] ~ '^x+$' THEN 'x' ELSE ltrim(m[1], '0') END ORDER BY n) FROM regexp_matches(lower(coalesce(p, '')), '(x+|[0-9]+)', 'g') WITH ORDINALITY r(m, n) $$;
CREATE OR REPLACE FUNCTION public.wire_colours(p jsonb) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT array_agg(initcap(btrim(v)) ORDER BY n) FROM jsonb_array_elements_text(CASE jsonb_typeof(p) WHEN 'array' THEN p ELSE '[]' END) WITH ORDINALITY x(v, n) WHERE btrim(coalesce(v, '')) !~* '^x*$' $$;
CREATE OR REPLACE FUNCTION public.wire_filled(p text[]) RETURNS int LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT count(*)::int FROM unnest(p) v WHERE v <> 'x' $$;
/* How the wire is connected, whichever number a wire was given: wires are numbered again in the order of End-1.
   A bare end has no positions, so only the other end counts there. NULL = not known. */
CREATE OR REPLACE FUNCTION public.wire_path(p_a text[], p_bare_a boolean, p_b text[], p_bare_b boolean) RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE v_map text[] := '{}'; v text; v_out text := ''; v_at int;
BEGIN
  IF p_bare_a AND p_bare_b THEN RETURN coalesce(public.wire_filled(coalesce(p_a, p_b)) || ' bare', NULL); END IF;
  IF p_bare_a THEN p_a := p_b; p_b := NULL; p_bare_b := true; END IF;
  IF p_a IS NULL OR (NOT p_bare_b AND p_b IS NULL) THEN RETURN NULL; END IF;
  FOREACH v IN ARRAY p_a LOOP IF v = 'x' THEN v_out := v_out || 'x '; ELSE v_map := v_map || v; v_out := v_out || cardinality(v_map) || ' '; END IF; END LOOP;
  IF p_bare_b THEN RETURN v_out || '> bare'; END IF;
  v_out := v_out || '> ';
  FOREACH v IN ARRAY p_b LOOP v_at := array_position(v_map, v); v_out := v_out || CASE WHEN v = 'x' THEN 'x ' ELSE coalesce(v_at::text, '?') || ' ' END; END LOOP;
  RETURN v_out;
END $$;

-- "4pin 201", "4 PIN 201" and "4  Pin 201" are one connector.
CREATE OR REPLACE FUNCTION public.wire_connector_find(p text) RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT c.id FROM public.wire_connectors c WHERE regexp_replace(lower(c.name), '[^a-z0-9]', '', 'g') = regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]', '', 'g') $$;
CREATE OR REPLACE FUNCTION public.wire_connector_add(p_pins int, p_family text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_id uuid; v_family text := upper(regexp_replace(btrim(coalesce(p_family, '')), '\s+', ' ', 'g')); v_name text := p_pins || ' Pin ' || v_family;
BEGIN
  IF NOT public.can_edit_masters() THEN RAISE EXCEPTION 'Only R&D, Management or Admin can add a connector' USING ERRCODE = '42501'; END IF;
  IF p_pins IS NULL OR p_pins NOT BETWEEN 1 AND 60 OR v_family = '' THEN RAISE EXCEPTION 'Give the number of pins and the family, for example 5 and 2515'; END IF;
  SELECT public.wire_connector_find(v_name) INTO v_id;
  IF v_id IS NULL THEN INSERT INTO public.wire_connectors (name, pins, family) VALUES (v_name, p_pins, v_family) RETURNING id INTO v_id;
  ELSE UPDATE public.wire_connectors SET is_listed = true WHERE id = v_id; END IF;
  RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION public.wire_set_close_mm(p numeric) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN IF NOT public.can_edit_masters() THEN RAISE EXCEPTION 'Only R&D, Management or Admin can change this' USING ERRCODE = '42501'; END IF; UPDATE public.wire_settings SET close_mm = p WHERE close_mm IS NOT NULL; END $$;

-- What was typed in the Wire Maker, as one row. Fields that are not filled in yet stay empty.
CREATE OR REPLACE FUNCTION public.wire_read(p jsonb) RETURNS public.wires LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE w public.wires; v_bare1 boolean; v_bare2 boolean;
BEGIN
  w.end1_id := nullif(p->>'end1', '')::uuid; w.end2_id := nullif(p->>'end2', '')::uuid;
  w.seq1 := public.wire_seq(p->>'seq1'); w.seq2 := public.wire_seq(p->>'seq2');
  w.colours1 := public.wire_colours(p->'colours1'); w.colours2 := public.wire_colours(p->'colours2');
  SELECT is_bare INTO v_bare1 FROM public.wire_connectors WHERE id = w.end1_id; SELECT is_bare INTO v_bare2 FROM public.wire_connectors WHERE id = w.end2_id;
  w.tt1_mm := CASE WHEN v_bare1 THEN nullif(p->>'tt1', '')::numeric END; w.tt2_mm := CASE WHEN v_bare2 THEN nullif(p->>'tt2', '')::numeric END;
  w.length_mm := nullif(p->>'length', '')::numeric; w.length2_mm := nullif(nullif(p->>'length2', '')::numeric, w.length_mm);
  w.gauge := nullif(replace(btrim(p->>'gauge'), ' ', ''), ''); w.strands := (regexp_match(w.gauge, '^([0-9]+)'))[1]::int;
  w.od_mm := nullif(p->>'od', '')::numeric; w.wire_type := nullif(p->>'type', ''); w.branched := (nullif(p->>'branched', ''))::boolean;
  w.wire_count := nullif(greatest(public.wire_filled(w.seq1), public.wire_filled(w.seq2)), 0);
  w.revision := 1; w.unverified := '{}';
  RETURN w;
END $$;
-- What a new wire still needs. Empty = complete.
CREATE OR REPLACE FUNCTION public.wire_problems(w public.wires) RETURNS text[] LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE a public.wire_connectors; b public.wire_connectors; o text[] := '{}';
BEGIN
  SELECT * INTO a FROM public.wire_connectors WHERE id = w.end1_id; SELECT * INTO b FROM public.wire_connectors WHERE id = w.end2_id;
  IF a.id IS NULL THEN o := o || 'End-1 connector'::text; END IF;
  IF w.seq1 IS NULL THEN o := o || 'End-1 sequence'::text; ELSIF a.pins <> cardinality(w.seq1) THEN o := o || format('End-1 sequence: %s has %s positions, %s given. Write x for an empty one', a.name, a.pins, cardinality(w.seq1)); END IF;
  IF a.is_bare AND w.tt1_mm IS NULL THEN o := o || 'End-1 TT length'::text; END IF;
  IF cardinality(coalesce(w.colours1, '{}')) <> coalesce(public.wire_filled(w.seq1), 0) OR w.colours1 IS NULL THEN o := o || 'End-1 colour of every wire'::text; END IF;
  IF w.length_mm IS NULL THEN o := o || 'Length'::text; END IF;
  IF w.strands IS NULL THEN o := o || 'Gauge or strands'::text; END IF;
  IF w.od_mm IS NULL THEN o := o || 'Wire OD'::text; END IF;
  IF w.wire_type IS NULL THEN o := o || 'Wire type'::text; END IF;
  IF w.branched IS NULL THEN o := o || 'Branched, yes or no'::text; END IF;
  IF b.id IS NULL THEN o := o || 'End-2 connector'::text; END IF;
  IF w.seq2 IS NULL THEN o := o || 'End-2 sequence'::text; ELSIF b.pins <> cardinality(w.seq2) THEN o := o || format('End-2 sequence: %s has %s positions, %s given. Write x for an empty one', b.name, b.pins, cardinality(w.seq2)); END IF;
  IF b.is_bare AND w.tt2_mm IS NULL THEN o := o || 'End-2 TT length'::text; END IF;
  IF cardinality(coalesce(w.colours2, '{}')) <> coalesce(public.wire_filled(w.seq2), 0) OR w.colours2 IS NULL THEN o := o || 'End-2 colour of every wire'::text; END IF;
  IF w.seq1 IS NOT NULL AND w.seq2 IS NOT NULL AND NOT coalesce(w.branched, false)
     AND (ARRAY(SELECT v FROM unnest(w.seq1) v WHERE v <> 'x' ORDER BY 1) <> ARRAY(SELECT v FROM unnest(w.seq2) v WHERE v <> 'x' ORDER BY 1)
          OR (SELECT count(*) <> count(DISTINCT v) FROM unnest(w.seq1) v WHERE v <> 'x')) THEN o := o || 'The same wires at both ends (or mark it as branched)'::text; END IF;
  RETURN o;
END $$;
CREATE OR REPLACE FUNCTION public.wire_name(w public.wires) RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE WHEN a.is_bare THEN 'TT ' || coalesce(public.wire_num(w.tt1_mm) || 'mm', '') ELSE upper(a.name) || ' (' || array_to_string(w.seq1, ' ') || ')' END || ' - '
      || CASE WHEN b.is_bare THEN 'TT ' || coalesce(public.wire_num(w.tt2_mm) || 'mm', '') ELSE upper(b.name) || ' (' || array_to_string(w.seq2, ' ') || ')' END
      || CASE WHEN a.is_bare AND b.is_bare THEN ' ' || w.wire_count || ' WIRE' ELSE '' END || ' ' || public.wire_num(w.length_mm) || 'mm ' || CASE WHEN w.gauge ~ '/' THEN w.gauge ELSE w.strands || ' STRAND' END
    FROM public.wire_connectors a, public.wire_connectors b WHERE a.id = w.end1_id AND b.id = w.end2_id $$;

-- One wire with everything a person or a purchase order needs.
CREATE OR REPLACE FUNCTION public.wire_details(p_part uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_object('part_id', p.id, 'code', p.part_code, 'name', btrim(p.name), 'state', p.approval_status, 'end1', a.name, 'seq1', array_to_string(w.seq1, ' '), 'colours1', to_jsonb(w.colours1), 'tt1', w.tt1_mm,
           'end2', b.name, 'seq2', array_to_string(w.seq2, ' '), 'colours2', to_jsonb(w.colours2), 'tt2', w.tt2_mm, 'bare1', a.is_bare, 'bare2', b.is_bare,
           'length', w.length_mm, 'length2', w.length2_mm, 'wires', w.wire_count, 'gauge', coalesce(w.gauge, w.strands::text), 'od', w.od_mm, 'type', w.wire_type, 'branched', w.branched,
           'revision', w.revision, 'drawing', p.specification_sheet_url IS NOT NULL, 'drawing_pending', coalesce(w.drawing_pending, false), 'unverified', to_jsonb(coalesce(w.unverified, '{}')),
           'missing', to_jsonb(CASE WHEN w.part_id IS NULL THEN ARRAY['Every detail'] ELSE public.wire_problems(w) END), 'end1_id', w.end1_id, 'end2_id', w.end2_id)
    FROM public.parts p LEFT JOIN public.wires w ON w.part_id = p.id LEFT JOIN public.wire_connectors a ON a.id = w.end1_id LEFT JOIN public.wire_connectors b ON b.id = w.end2_id
   WHERE p.id = p_part $$;

-- 3. Matching ----------------------------------------------------------------------------------------------
/* Every wire with the wanted connectors, closest first. A person decides; nothing is chosen here.
   Compared both ways round. A detail that is missing, or copied from old text and not checked, is "not known":
   it is never a match and never hides the wire. p_wide also shows wires with only one connector the same. */
CREATE OR REPLACE FUNCTION public.wire_match(p_spec jsonb, p_wide boolean DEFAULT false)
RETURNS TABLE (part_id uuid, part_code text, name text, details jsonb, turned boolean, differences jsonb, length_diff numeric, very_close boolean,
               blocked boolean, needs_check boolean, identical boolean, used_in text, used_count int, stock numeric, lifecycle text, place int)
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
#variable_conflict use_column
DECLARE q public.wires := public.wire_read(p_spec); v_close numeric := (SELECT close_mm FROM public.wire_settings);
BEGIN
  IF q.end1_id IS NULL AND q.end2_id IS NULL THEN RETURN; END IF;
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
  ), r AS (
    SELECT DISTINCT ON (k.id) k.*,
           (k.k1 = 'different')::int + (k.k2 = 'different')::int AS far,
           (k.k1 = 'unknown')::int + (k.k2 = 'unknown')::int AS blind
      FROM k ORDER BY k.id, (k.k1 = 'different')::int + (k.k2 = 'different')::int, (k.k1 = 'unknown')::int + (k.k2 = 'unknown')::int, array_position(ARRAY['same','skip','unknown','different'], k.ks), (k.kc = 'different'), (k.kt1 = 'different')::int + (k.kt2 = 'different')::int, k.t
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

-- 4. The choices ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wire_check_new(w public.wires) RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE v text[] := public.wire_problems(w);
BEGIN
  IF NOT public.can_edit_masters() THEN RAISE EXCEPTION 'Only R&D, Management or Admin can make a wire' USING ERRCODE = '42501'; END IF;
  IF cardinality(v) > 0 THEN RAISE EXCEPTION 'Still needed: %', array_to_string(v, '; '); END IF;
END $$;
CREATE OR REPLACE FUNCTION public.wire_same_reason(p_spec jsonb, p_reason text) RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE v text;
BEGIN
  SELECT string_agg(m.part_code, ', ') INTO v FROM public.wire_match(p_spec) m WHERE m.identical AND m.lifecycle = 'ACTIVE';
  IF v IS NOT NULL AND length(btrim(coalesce(p_reason, ''))) < 5 THEN RAISE EXCEPTION '% is exactly the same wire. Write down why a new code is needed', v; END IF;
END $$;
-- B. A new part code. Somebody without approval rights gets it as "waiting for Management", as for every part.
CREATE OR REPLACE FUNCTION public.wire_make(p_spec jsonb, p_reason text DEFAULT NULL, p_shown jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE w public.wires := public.wire_read(p_spec); v_id uuid; v_code text; v_state text;
BEGIN
  PERFORM public.wire_check_new(w); PERFORM public.wire_same_reason(p_spec, p_reason);
  v_code := public.next_part_code('Y', NULL);
  INSERT INTO public.parts (part_code, name, category, uom, source_type) VALUES (v_code, public.wire_name(w), 'Y', 'PCS', 'PURCHASED') RETURNING id, approval_status::text INTO v_id, v_state;
  w.part_id := v_id; w.created_by := auth.uid(); w.created_at := now(); w.updated_at := now(); w.drawing_pending := false;
  INSERT INTO public.wires SELECT w.*;
  INSERT INTO public.wire_decisions (part_id, part_code, choice, wanted, shown, reason) VALUES (v_id, v_code, 'NEW', p_spec, p_shown, nullif(btrim(p_reason), ''));
  RETURN jsonb_build_object('id', v_id, 'part_code', v_code, 'approval_status', v_state);
END $$;
-- A. The existing code. The higher length stays; making a wire longer waits for Management like a BOM change.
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
  IF w.length_mm IS NULL OR q.length_mm > w.length_mm THEN
    v_choice := 'LONGER';
    INSERT INTO public.ecns (title, reason, change_type, old_part_id, new_part_id, wire_from_mm, wire_to_mm)
    VALUES (format('%s: %s mm%s', v_code, public.wire_num(q.length_mm), coalesce(', was ' || public.wire_num(w.length_mm) || ' mm', '')), 'Wire Maker: used for a longer wire. The higher length stays', 'REVISION', p_part, p_part, w.length_mm, q.length_mm) RETURNING id, ecn_no INTO v_ecn, v_no;
    PERFORM public.ecn_submit(v_ecn);
  END IF;
  INSERT INTO public.wire_decisions (part_id, part_code, choice, wanted, shown, checked, ecn_id) VALUES (p_part, v_code, v_choice, p_spec, p_shown, coalesce(p_checked, false), v_ecn);
  RETURN jsonb_build_object('id', p_part, 'part_code', v_code, 'ecn_id', v_ecn, 'ecn_no', v_no);
END $$;
-- C. A new code takes the place of an old one, through the ECN that exists. The new code is approved with it.
CREATE OR REPLACE FUNCTION public.wire_replace(p_old uuid, p_spec jsonb, p_reason text, p_items uuid[], p_production uuid[], p_sets uuid[], p_shown jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE w public.wires := public.wire_read(p_spec); v_new jsonb; v_ecn uuid; v_old text;
BEGIN
  PERFORM public.wire_check_new(w); PERFORM public.wire_same_reason(p_spec, p_reason);
  SELECT part_code INTO v_old FROM public.parts WHERE id = p_old AND category = 'Y' AND lifecycle = 'ACTIVE';
  IF v_old IS NULL THEN RAISE EXCEPTION 'Choose a wire that is still in use'; END IF;
  v_new := public.ecn_part_copy(p_old, public.wire_name(w));
  w.part_id := (v_new->>'id')::uuid; w.created_by := auth.uid(); w.created_at := now(); w.updated_at := now(); w.drawing_pending := false;
  INSERT INTO public.wires SELECT w.*;
  UPDATE public.part_vendors n SET source = o.source FROM public.part_vendors o WHERE n.part_id = w.part_id AND o.part_id = p_old AND o.vendor_id = n.vendor_id;
  v_ecn := public.ecn_raise_part_change('REPLACEMENT', v_old || ' → ' || (v_new->>'part_code'), p_reason, p_old, w.part_id, p_items, p_production, NULL, true, p_sets);
  PERFORM public.ecn_submit(v_ecn);
  INSERT INTO public.wire_decisions (part_id, part_code, choice, wanted, shown, reason, ecn_id) VALUES (w.part_id, v_new->>'part_code', 'REPLACE', p_spec, p_shown, nullif(btrim(p_reason), ''), v_ecn);
  RETURN v_new || jsonb_build_object('ecn_id', v_ecn, 'ecn_no', (SELECT ecn_no FROM public.ecns WHERE id = v_ecn));
END $$;

-- 5. Replacing: the ECN also knows wire sets, and a longer wire ("Revision") ----------------------------------------
CREATE OR REPLACE FUNCTION public.ecn_part_where_used(p_part uuid)
RETURNS TABLE(kind text, item_id uuid, part_code text, name text, source_type text, version text,
              usage text, busy_in text, brand_codes text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH latest AS (
    SELECT DISTINCT ON (iv.item_id) iv.id, iv.item_id, iv.version
      FROM public.item_versions iv WHERE iv.status = 'RELEASED' ORDER BY iv.item_id, iv.major DESC, iv.minor DESC
  ), v AS (
    SELECT 'VERSION'::text AS kind, lt.item_id, p.part_code, p.name, p.source_type::text, lt.version,
           string_agg(CASE WHEN l.bulk THEN 'bulk' ELSE trim(to_char(l.quantity, 'FM999999990.######'), '.') END
                      || CASE WHEN l.brands IS NULL THEN '' ELSE ' for ' || array_to_string(l.brands, ', ') END, ' · ') AS usage,
           (SELECT coalesce(e.ecn_no, 'its first-version draft') FROM public.item_versions d LEFT JOIN public.ecns e ON e.id = d.ecn_id
             WHERE d.item_id = lt.item_id AND d.status = 'DRAFT' LIMIT 1) AS busy_in,
           (SELECT string_agg(f.part_code, ', ' ORDER BY f.part_code) FROM public.parts f
             WHERE f.model_id = lt.item_id AND f.source_type = 'FINISHED_GOOD' AND f.is_active) AS brand_codes
      FROM latest lt JOIN public.version_lines l ON l.version_id = lt.id
      JOIN public.parts p ON p.id = lt.item_id
     WHERE l.part_id = p_part
     GROUP BY lt.item_id, p.part_code, p.name, p.source_type, lt.version
  )
  SELECT * FROM v
  UNION ALL
  SELECT 'PRODUCTION', b.parent_part_id, p.part_code, p.name, p.source_type::text, NULL::text,
         string_agg(CASE WHEN b.issue_mode = 'BULK' THEN 'bulk' ELSE trim(to_char(b.quantity, 'FM999999990.######'), '.') END, ' · '),
         NULL::text, NULL::text
    FROM public.bom b JOIN public.parts p ON p.id = b.parent_part_id
   WHERE b.child_part_id = p_part AND b.is_active AND p.branded_from IS NULL
     AND NOT EXISTS (SELECT 1 FROM v WHERE v.item_id = b.parent_part_id OR v.item_id = p.model_id)
   GROUP BY b.parent_part_id, p.part_code, p.name, p.source_type
  UNION ALL
  SELECT 'SET', l.set_part_id, p.part_code, p.name, p.source_type::text, NULL::text,
         string_agg(trim(to_char(l.quantity, 'FM999999990.######'), '.') || coalesce(' as ' || l.usage, ''), ' · '), NULL::text, NULL::text
    FROM public.wire_set_lines l JOIN public.parts p ON p.id = l.set_part_id
   WHERE l.wire_part_id = p_part
   GROUP BY l.set_part_id, p.part_code, p.name, p.source_type
   ORDER BY 1 DESC, 3;
$$;

DROP FUNCTION IF EXISTS public.ecn_raise_part_change(text, text, text, uuid, uuid, uuid[], uuid[], numeric, boolean);
CREATE OR REPLACE FUNCTION public.ecn_raise_part_change(
  p_type text, p_title text, p_reason text, p_old uuid, p_new uuid,
  p_items uuid[], p_production uuid[], p_qty numeric, p_new_created boolean, p_sets uuid[] DEFAULT '{}')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o record; n record; v_ecn uuid; v_item uuid; v_draft uuid; v_code text; v_type text := upper(btrim(p_type));
BEGIN
  IF NOT public.can_edit_plm() THEN RAISE EXCEPTION 'Only R&D or Management can raise an ECN' USING ERRCODE = '42501'; END IF;
  IF v_type NOT IN ('REPLACEMENT','CORRECTION') THEN RAISE EXCEPTION 'Type is REPLACEMENT or CORRECTION'; END IF;
  IF coalesce(btrim(p_title), '') = '' THEN RAISE EXCEPTION 'Say what changes'; END IF;
  IF p_old IS NULL OR p_new IS NULL OR p_old = p_new THEN RAISE EXCEPTION 'Pick the old part and a different new part'; END IF;
  SELECT * INTO o FROM public.parts WHERE id = p_old;
  SELECT * INTO n FROM public.parts WHERE id = p_new;
  IF n.source_type::text IN ('MODEL','FINISHED_GOOD') OR n.branded_from IS NOT NULL THEN
    RAISE EXCEPTION '% is a product or a brand version; pick the part itself', n.part_code;
  END IF;
  IF n.approval_status <> 'APPROVED' THEN RAISE EXCEPTION '% is not approved yet', n.part_code; END IF;
  IF n.lifecycle <> 'ACTIVE' OR NOT n.is_active THEN RAISE EXCEPTION '% is not an active part', n.part_code; END IF;
  IF o.uom IS DISTINCT FROM n.uom AND p_qty IS NULL THEN
    RAISE EXCEPTION '% is in % and % in %: give the new quantity', o.part_code, o.uom, n.part_code, n.uom;
  END IF;
  -- A wire that nothing uses may be closed as it is.
  IF cardinality(coalesce(p_items, '{}')) + cardinality(coalesce(p_production, '{}')) + cardinality(coalesce(p_sets, '{}')) = 0
     AND (o.category <> 'Y' OR EXISTS (SELECT 1 FROM public.ecn_part_where_used(p_old))) THEN
    RAISE EXCEPTION 'Tick at least one product or sub-assembly';
  END IF;

  INSERT INTO public.ecns (title, reason, change_type, old_part_id, new_part_id, new_quantity, new_part_created)
  VALUES (btrim(p_title), nullif(btrim(coalesce(p_reason, '')), ''), v_type, p_old, p_new, p_qty, coalesce(p_new_created, false))
  RETURNING id INTO v_ecn;

  FOREACH v_item IN ARRAY coalesce(p_items, '{}') LOOP
    SELECT part_code INTO v_code FROM public.parts WHERE id = v_item;
    IF NOT EXISTS (SELECT 1 FROM public.version_lines WHERE version_id = public.item_latest_released(v_item) AND part_id = p_old) THEN
      RAISE EXCEPTION '% does not use % in its released version', v_code, o.part_code;
    END IF;
    v_draft := public.ecn_item_draft(v_ecn, v_item, false);
    IF EXISTS (SELECT 1 FROM public.version_lines WHERE version_id = v_draft AND part_id = p_new) THEN
      RAISE EXCEPTION '% already has % on its BOM. Change that one by hand in a BOM change ECN.', v_code, n.part_code;
    END IF;
    UPDATE public.version_lines
       SET part_id = p_new, quantity = CASE WHEN bulk THEN NULL ELSE coalesce(p_qty, quantity) END,
           change_type = 'CHANGED', replaces_part_id = p_old
     WHERE version_id = v_draft AND part_id = p_old;
    IF (SELECT source_type::text FROM public.parts WHERE id = v_item) <> 'MODEL' THEN
      PERFORM public.ecn_bump_users(v_ecn, v_item, v_draft, 1);
    END IF;
  END LOOP;

  FOREACH v_item IN ARRAY coalesce(p_production, '{}') LOOP
    IF NOT EXISTS (SELECT 1 FROM public.bom WHERE parent_part_id = v_item AND child_part_id = p_old AND is_active) THEN
      RAISE EXCEPTION '% does not use % in its production BOM', (SELECT part_code FROM public.parts WHERE id = v_item), o.part_code;
    END IF;
    IF EXISTS (SELECT 1 FROM public.bom WHERE parent_part_id = v_item AND child_part_id = p_new AND is_active) THEN
      RAISE EXCEPTION '% already has % on its BOM', (SELECT part_code FROM public.parts WHERE id = v_item), n.part_code;
    END IF;
    INSERT INTO public.ecn_bom_swaps (ecn_id, parent_part_id) VALUES (v_ecn, v_item) ON CONFLICT DO NOTHING;
  END LOOP;
  FOREACH v_item IN ARRAY coalesce(p_sets, '{}') LOOP
    IF NOT EXISTS (SELECT 1 FROM public.wire_set_lines WHERE set_part_id = v_item AND wire_part_id = p_old) THEN
      RAISE EXCEPTION '% does not contain %', (SELECT part_code FROM public.parts WHERE id = v_item), o.part_code;
    END IF;
    INSERT INTO public.ecn_set_swaps (ecn_id, set_part_id) VALUES (v_ecn, v_item) ON CONFLICT DO NOTHING;
  END LOOP;
  RETURN v_ecn;
END $$;

REVOKE ALL ON FUNCTION public.ecn_raise_part_change(text, text, text, uuid, uuid, uuid[], uuid[], numeric, boolean, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ecn_raise_part_change(text, text, text, uuid, uuid, uuid[], uuid[], numeric, boolean, uuid[]) TO authenticated;
CREATE OR REPLACE FUNCTION public.ecn_apply(p_ecn uuid, p_brands uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e record; v_set uuid[]; v_brands uuid[]; v_res jsonb := '{}'::jsonb; v_swapped int := 0; r record; v_used boolean; v_stock numeric; v_open text;
BEGIN
  SELECT * INTO e FROM public.ecns WHERE id = p_ecn FOR UPDATE;
  IF e.status NOT IN ('DRAFT','SUBMITTED','APPROVED') THEN RAISE EXCEPTION 'Only an open ECN is released'; END IF;
  SELECT array_agg(id) INTO v_set FROM public.item_versions WHERE ecn_id = p_ecn AND status = 'DRAFT';
  v_brands := coalesce(p_brands, e.release_brands,
    (SELECT array_agg(f.id) FROM public.parts f JOIN public.item_versions iv ON iv.item_id = f.model_id AND iv.id = ANY (coalesce(v_set, '{}'))
      WHERE f.source_type = 'FINISHED_GOOD' AND f.is_active));

  PERFORM set_config('app.ecn_apply', 'on', true);
  IF cardinality(coalesce(v_set, '{}')) > 0 THEN v_res := public.versions_release(v_set, v_brands); END IF;

  -- production BOMs without a version
  PERFORM set_config('app.approving', 'on', true);
  FOR r IN SELECT s.parent_part_id FROM public.ecn_bom_swaps s WHERE s.ecn_id = p_ecn LOOP
    UPDATE public.bom b SET child_part_id = e.new_part_id,
           quantity = CASE WHEN b.issue_mode = 'BULK' THEN NULL ELSE coalesce(e.new_quantity, b.quantity) END,
           uom = (SELECT uom FROM public.parts WHERE id = e.new_part_id)
     WHERE b.parent_part_id = r.parent_part_id AND b.child_part_id = e.old_part_id AND b.is_active;
    v_swapped := v_swapped + 1;
  END LOOP;
  IF v_swapped > 0 THEN PERFORM public.sync_brand_variants(); END IF;

  -- wire sets
  UPDATE public.wire_set_lines l SET wire_part_id = e.new_part_id FROM public.ecn_set_swaps s
   WHERE s.ecn_id = p_ecn AND l.set_part_id = s.set_part_id AND l.wire_part_id = e.old_part_id;

  -- a longer wire under the same code
  IF e.change_type = 'REVISION' THEN
    SELECT coalesce(sum(quantity), 0) INTO v_stock FROM public.stock_balance WHERE part_id = e.old_part_id;
    UPDATE public.wires SET length_mm = greatest(length_mm, e.wire_to_mm), length2_mm = CASE WHEN length2_mm IS NULL THEN NULL ELSE greatest(length2_mm, e.wire_to_mm) END,
           revision = revision + 1, drawing_pending = true, unverified = array_remove(unverified, 'length'), updated_at = now(), updated_by = auth.uid()
     WHERE part_id = e.old_part_id;
    INSERT INTO public.part_notices (part_id, kind, ecn_id, message, stock_at)
    SELECT p.id, 'LENGTH', p_ecn, format('%s is now %s mm%s', p.part_code, public.wire_num(e.wire_to_mm), coalesce(', was ' || public.wire_num(e.wire_from_mm) || ' mm', '')), v_stock
      FROM public.parts p WHERE p.id = e.old_part_id;
  END IF;

  -- the old part
  IF e.change_type IN ('REPLACEMENT','CORRECTION') THEN
    SELECT EXISTS (SELECT 1 FROM public.bom WHERE child_part_id = e.old_part_id AND is_active)
        OR EXISTS (SELECT 1 FROM public.version_lines l WHERE l.part_id = e.old_part_id
                     AND l.version_id IN (SELECT public.item_latest_released(iv.item_id) FROM public.item_versions iv))
        OR EXISTS (SELECT 1 FROM public.wire_set_lines WHERE wire_part_id = e.old_part_id)
      INTO v_used;
    SELECT coalesce(sum(quantity), 0) INTO v_stock FROM public.stock_balance WHERE part_id = e.old_part_id;
    -- A wire closes only when nothing uses it any more. Another ECN moves the rest.
    IF v_used AND (SELECT category FROM public.parts WHERE id = e.old_part_id) = 'Y' THEN
      SELECT string_agg(DISTINCT x.part_code, ', ') INTO v_open FROM public.ecn_part_where_used(e.old_part_id) x;
    ELSE
      UPDATE public.parts SET replaced_by = e.new_part_id, replaced_by_ecn = p_ecn,
             lifecycle = CASE WHEN e.change_type = 'CORRECTION' OR (NOT v_used AND v_stock = 0) THEN 'OBSOLETE' ELSE 'PHASE_OUT' END
       WHERE id = e.old_part_id;
      IF (SELECT category FROM public.parts WHERE id = e.old_part_id) = 'Y' THEN
        INSERT INTO public.part_notices (part_id, new_part_id, kind, ecn_id, message, stock_at)
        SELECT o.id, n.id, 'REPLACED', p_ecn, format('%s is replaced by %s. Use up the old stock. Do not reorder %s', o.part_code, n.part_code, o.part_code), v_stock
          FROM public.parts o, public.parts n WHERE o.id = e.old_part_id AND n.id = e.new_part_id;
      END IF;
    END IF;
  END IF;
  PERFORM set_config('app.approving', 'off', true);
  PERFORM set_config('app.ecn_apply', 'off', true);

  UPDATE public.ecns SET status = 'RELEASED', released_by = auth.uid(), released_at = now(),
         approved_by = coalesce(approved_by, auth.uid()), approved_at = coalesce(approved_at, now()), release_brands = v_brands
   WHERE id = p_ecn;
  RETURN v_res || jsonb_build_object('production_swapped', v_swapped, 'still_used', v_open);
END $$;

REVOKE ALL ON FUNCTION public.ecn_apply(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.ecn_submit(p_ecn uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.can_edit_plm() THEN RAISE EXCEPTION 'Only R&D or Management can send an ECN' USING ERRCODE = '42501'; END IF;
  IF (SELECT status FROM public.ecns WHERE id = p_ecn) <> 'DRAFT' THEN RAISE EXCEPTION 'Only an ECN being prepared can be sent'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.item_versions WHERE ecn_id = p_ecn AND status = 'DRAFT')
     AND NOT EXISTS (SELECT 1 FROM public.ecn_bom_swaps WHERE ecn_id = p_ecn) AND NOT EXISTS (SELECT 1 FROM public.ecn_set_swaps WHERE ecn_id = p_ecn) AND NOT EXISTS (SELECT 1 FROM public.ecns WHERE id = p_ecn AND (change_type = 'REVISION' OR (change_type = 'REPLACEMENT' AND EXISTS (SELECT 1 FROM public.parts o WHERE o.id = old_part_id AND o.category = 'Y')))) THEN
    RAISE EXCEPTION 'This ECN changes nothing yet';
  END IF;
  UPDATE public.ecns SET status = 'SUBMITTED', submitted_by = auth.uid(), submitted_at = now() WHERE id = p_ecn;
END $$;

CREATE OR REPLACE FUNCTION public.part_usage(p_part_id uuid)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE r record; v_n bigint; v_out text[] := '{}';
BEGIN
  FOR r IN
    SELECT t.relname::text AS tbl, a.attname AS col
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
     WHERE c.contype = 'f' AND c.confrelid = 'public.parts'::regclass
       AND c.connamespace = 'public'::regnamespace
       -- the part's own rows, removed with it
       AND t.relname NOT IN ('part_vendors', 'part_specifications', 'bom_change_requests', 'wires', 'wire_sets', 'wire_text_issues', 'wire_decisions', 'part_notices')
       AND NOT (t.relname = 'wire_set_lines' AND a.attname = 'set_part_id')
       AND NOT (t.relname = 'bom' AND a.attname = 'parent_part_id')
  LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = $1', r.tbl, r.col) INTO v_n USING p_part_id;
    IF v_n > 0 THEN
      v_out := v_out || CASE
        WHEN r.tbl = 'bom' THEN 'the BOM of ' || (
          SELECT string_agg(p.part_code, ', ' ORDER BY p.part_code)
            FROM public.bom b JOIN public.parts p ON p.id = b.parent_part_id WHERE b.child_part_id = p_part_id)
        ELSE replace(r.tbl, '_', ' ') || ' (' || v_n || ')' END;
    END IF;
  END LOOP;
  RETURN v_out;
END $$;


-- A new specification sheet is the new drawing.
CREATE OR REPLACE FUNCTION public.wire_drawing_attached() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN UPDATE public.wires SET drawing_pending = false WHERE part_id = NEW.id AND drawing_pending; RETURN NEW; END $$;
DROP TRIGGER IF EXISTS trg_wire_drawing_attached ON public.parts;
CREATE TRIGGER trg_wire_drawing_attached AFTER UPDATE OF specification_sheet_url ON public.parts FOR EACH ROW
  WHEN (NEW.specification_sheet_url IS NOT NULL AND NEW.specification_sheet_url IS DISTINCT FROM OLD.specification_sheet_url) EXECUTE FUNCTION public.wire_drawing_attached();

-- 6. The yellow bar and the notice -----------------------------------------------------------------------------------
-- Old stock left = what was there on the day, less what went out since. Shown for 30 days at least.
CREATE OR REPLACE FUNCTION public.part_notices_open() RETURNS TABLE (id uuid, part_id uuid, part_code text, new_part_id uuid, new_code text, kind text, message text, from_date date, old_stock numeric, is_read boolean) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT x.* FROM (
    SELECT n.id, n.part_id, p.part_code, n.new_part_id, r.part_code, n.kind, n.message, (n.created_at AT TIME ZONE 'Asia/Kolkata')::date AS from_date,
           CASE n.kind WHEN 'REPLACED' THEN coalesce((SELECT sum(b.quantity) FROM public.stock_balance b WHERE b.part_id = n.part_id), 0)
             ELSE greatest(0, n.stock_at + coalesce((SELECT sum(l.qty_delta) FROM public.stock_ledger l WHERE l.part_id = n.part_id AND l.qty_delta < 0 AND l.created_at > n.created_at), 0)) END AS old_stock,
           EXISTS (SELECT 1 FROM public.part_notice_reads d WHERE d.notice_id = n.id AND d.user_id = auth.uid())
      FROM public.part_notices n JOIN public.parts p ON p.id = n.part_id LEFT JOIN public.parts r ON r.id = n.new_part_id) x
   WHERE x.old_stock > 0 OR x.from_date > (now() AT TIME ZONE 'Asia/Kolkata')::date - 30 $$;
-- For a part, a BOM (its parts), a wire set or the lines of a PO: every change that touches them.
CREATE OR REPLACE FUNCTION public.part_notices_for(p_parts uuid[]) RETURNS TABLE (id uuid, part_code text, new_code text, kind text, message text, from_date date, old_stock numeric) LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH a AS (SELECT unnest(p_parts) AS pid UNION SELECT l.wire_part_id FROM public.wire_set_lines l WHERE l.set_part_id = ANY (p_parts))
  SELECT n.id, n.part_code, n.new_code, n.kind, n.message, n.from_date, n.old_stock FROM public.part_notices_open() n WHERE n.part_id IN (SELECT pid FROM a) OR n.new_part_id IN (SELECT pid FROM a) ORDER BY n.from_date DESC, n.part_code $$;
CREATE OR REPLACE FUNCTION public.part_notices_read(p_ids uuid[]) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.part_notice_reads (notice_id, user_id) SELECT n.id, auth.uid() FROM public.part_notices n WHERE n.id = ANY (p_ids) AND auth.uid() IS NOT NULL ON CONFLICT DO NOTHING $$;
CREATE OR REPLACE FUNCTION public.my_tasks()
RETURNS TABLE (key text, area text, title text, waiting integer, oldest date, link text)
LANGUAGE sql STABLE SET search_path = public
AS $$
  SELECT * FROM public.my_tasks_core()
  UNION ALL
  SELECT 'flag-level', 'Quality', 'Flagged parts: choose the inspection level', count(*)::int, min(raised_at)::date, '/quality/capa?tab=raised'
    FROM public.iqc_flags WHERE status = 'OPEN' AND level IS NULL AND (public.has_role('quality') OR public.can_approve())
  HAVING count(*) > 0
  UNION ALL
  SELECT 'flag-capa', 'Quality', 'Vendor CAPAs awaited (inspection raised)', count(*)::int, min(raised_at)::date, '/quality/capa?tab=raised'
    FROM public.iqc_flags WHERE status = 'OPEN' AND capa_status IN ('AWAITED','REJECTED') AND (public.has_role('quality') OR public.can_approve())
  HAVING count(*) > 0
  UNION ALL
  SELECT 'flag-release', 'Approvals', 'CAPA accepted: decide on normal inspection', count(*)::int, min(updated_at)::date, '/quality/capa?tab=raised'
    FROM public.iqc_flags WHERE status = 'OPEN' AND capa_status = 'ACCEPTED' AND public.is_qa_head()
  HAVING count(*) > 0
  UNION ALL
  SELECT 'team-tasks', 'Given to you', 'Tasks given to you', count(*)::int, min(created_at)::date, '/my-tasks'
    FROM public.team_tasks WHERE status <> 'CLOSED' AND assignee_id = auth.uid() AND NOT waiting
  HAVING count(*) > 0
  UNION ALL
  -- The step before was closed: tell the next person.
  SELECT 'task-ready', 'Given to you', CASE WHEN count(*) = 1 THEN 'Your turn: ' || min(title) ELSE 'Steps that are your turn now' END,
         count(*)::int, min(ready_at)::date, '/my-tasks'
    FROM public.team_tasks WHERE status = 'OPEN' AND ready_at IS NOT NULL AND assignee_id = auth.uid()
  HAVING count(*) > 0
  UNION ALL
  -- The next person has no login: the owner of the task is told instead.
  SELECT 'task-tell', 'Given to you', CASE WHEN count(*) = 1 THEN 'Tell ' || min(s.assignee_name) || ', it is their turn: ' || min(s.title) ELSE 'Next steps of people without a login' END,
         count(*)::int, min(s.ready_at)::date, '/my-tasks'
    FROM public.team_tasks s JOIN public.team_tasks p ON p.id = s.parent_id
   WHERE s.status = 'OPEN' AND s.ready_at IS NOT NULL AND s.assignee_id IS NULL AND p.assignee_id = auth.uid()
  HAVING count(*) > 0
  UNION ALL
  SELECT 'task-finish', 'Given to you', CASE WHEN count(*) = 1 THEN 'All sub-tasks are done, close the task: ' || min(p.title) ELSE 'Tasks with every sub-task done: close them' END,
         count(*)::int, min(p.updated_at)::date, '/my-tasks'
    FROM public.team_tasks p
   WHERE p.status <> 'CLOSED' AND p.assignee_id = auth.uid()
     AND EXISTS (SELECT 1 FROM public.team_tasks s WHERE s.parent_id = p.id)
     AND NOT EXISTS (SELECT 1 FROM public.team_tasks s WHERE s.parent_id = p.id AND s.status <> 'CLOSED')
  HAVING count(*) > 0
  UNION ALL
  SELECT 'plan-order', 'Purchase', 'Parts to order for production plans', count(*)::int, min(l.needed_on), '/purchase?tab=material-shortages&for=plans'
    FROM public.plan_lines(NULL) l WHERE l.to_order > 0 AND NOT l.count_first AND public.has_role('purchase')
  HAVING count(*) > 0
  UNION ALL
  SELECT 'stock-confirm', 'Store', 'Old stock to count and confirm', count(*)::int, min(t.created_at)::date, '/store?tab=stock-reconciliation&show=old'
    FROM public.stock_to_confirm t WHERE t.confirmed_at IS NULL AND public.has_role('store')
  HAVING count(*) > 0
  UNION ALL
  SELECT 'wire-change', 'Wires', CASE WHEN count(*) = 1 THEN min(n.message) ELSE 'Wire changes to read' END, count(*)::int, min(n.from_date), '/my-tasks'
    FROM public.part_notices_open() n
   WHERE NOT n.is_read AND (public.has_role('purchase') OR public.has_role('store') OR public.has_role('production') OR public.has_role('rnd'))
  HAVING count(*) > 0
$$;


/* Old stock in place of the new code: only after somebody confirms that the old wire fits. The pieces move from the
   old code to the new one in the stock ledger, so kits and vouchers need no second rule. */
CREATE OR REPLACE FUNCTION public.wire_use_old_stock(p_old uuid, p_location uuid, p_quantity numeric, p_fits boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.parts; n public.parts; l public.stock_locations; v_free numeric; v_note text;
BEGIN
  IF NOT (public.has_role('store') OR public.can_approve()) THEN RAISE EXCEPTION 'Only the Store or Management can do this' USING ERRCODE = '42501'; END IF;
  SELECT * INTO o FROM public.parts WHERE id = p_old; SELECT * INTO n FROM public.parts WHERE id = o.replaced_by; SELECT * INTO l FROM public.stock_locations WHERE id = p_location;
  IF n.id IS NULL OR o.category <> 'Y' THEN RAISE EXCEPTION 'This wire is not replaced by another one'; END IF;
  IF NOT coalesce(p_fits, false) THEN RAISE EXCEPTION 'Confirm first that % fits in place of %. A shorter wire may not reach', o.part_code, n.part_code; END IF;
  IF l.location_type::text <> 'STORE' THEN RAISE EXCEPTION 'Only stock in the store can be used'; END IF;
  IF NOT coalesce(p_quantity > 0, false) THEN RAISE EXCEPTION 'Enter a quantity'; END IF;
  SELECT coalesce((SELECT quantity FROM public.stock_balance WHERE part_id = p_old AND location_id = p_location), 0) - coalesce((SELECT sum(quantity) FROM public.stock_holds WHERE part_id = p_old AND location_id = p_location), 0) INTO v_free;
  IF p_quantity > v_free THEN RAISE EXCEPTION 'Only % of % are free', public.wire_num(greatest(v_free, 0)), o.part_code; END IF;
  v_note := format('%s used as %s. Fit confirmed', o.part_code, n.part_code);
  PERFORM public.post_stock_movements(jsonb_build_array(
    jsonb_build_object('plant_id', l.plant_id, 'part_id', o.id, 'location_id', l.id, 'qty_delta', -p_quantity, 'movement_type', 'OLD_WIRE_USED', 'reason_code', 'OLD_WIRE_USED', 'reference_type', 'STOCK_ENTRY', 'reference_number', n.part_code, 'notes', v_note),
    jsonb_build_object('plant_id', l.plant_id, 'part_id', n.id, 'location_id', l.id, 'qty_delta', p_quantity, 'movement_type', 'OLD_WIRE_USED', 'reason_code', 'OLD_WIRE_USED', 'reference_type', 'STOCK_ENTRY', 'reference_number', o.part_code, 'notes', v_note)));
END $$;

-- 7. Wire sets ----------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.wire_set_save(p_set uuid, p_lines jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_bad text;
BEGIN
  IF NOT public.can_edit_masters() THEN RAISE EXCEPTION 'Only R&D, Management or Admin can change a wire set' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parts WHERE id = p_set AND category = 'C' AND is_active) THEN RAISE EXCEPTION 'A wire set is an active C code'; END IF;
  SELECT string_agg(coalesce(p.part_code, '?'), ', ') INTO v_bad FROM jsonb_array_elements(p_lines) x LEFT JOIN public.parts p ON p.id = (x->>'wire')::uuid WHERE p.id IS NULL OR p.category <> 'Y' OR NOT p.is_active
     OR ((p.lifecycle <> 'ACTIVE' OR p.approval_status <> 'APPROVED') AND NOT EXISTS (SELECT 1 FROM public.wire_set_lines l WHERE l.set_part_id = p_set AND l.wire_part_id = p.id));
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'Not an approved wire in use: %', v_bad; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_lines) x WHERE NOT coalesce((x->>'quantity')::numeric > 0, false)) THEN RAISE EXCEPTION 'Every wire needs a quantity per set'; END IF;
  INSERT INTO public.wire_sets (part_id, updated_by) VALUES (p_set, auth.uid()) ON CONFLICT (part_id) DO UPDATE SET updated_by = auth.uid(), updated_at = now();
  DELETE FROM public.wire_set_lines WHERE set_part_id = p_set;
  INSERT INTO public.wire_set_lines (set_part_id, line_no, usage, wire_part_id, quantity)
  SELECT p_set, n, nullif(btrim(x->>'usage'), ''), (x->>'wire')::uuid, (x->>'quantity')::numeric FROM jsonb_array_elements(p_lines) WITH ORDINALITY y(x, n);
END $$;
CREATE OR REPLACE FUNCTION public.wire_set_unmark(p_set uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.can_edit_masters() THEN RAISE EXCEPTION 'Only R&D, Management or Admin can change a wire set' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.wire_set_lines WHERE set_part_id = p_set) THEN RAISE EXCEPTION 'Take its wires out first'; END IF;
  DELETE FROM public.wire_sets WHERE part_id = p_set;
END $$;

-- 8. On the purchase order --------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.po_wires_copy(p_po uuid) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_n int;
BEGIN
  INSERT INTO public.po_wire_details (purchase_order_item_id, set_part_id, line_no, usage, wire_code, quantity, details)
  SELECT i.id, i.part_id, l.line_no, l.usage, p.part_code, l.quantity, public.wire_details(l.wire_part_id)
    FROM public.purchase_order_items i JOIN public.wire_set_lines l ON l.set_part_id = i.part_id JOIN public.parts p ON p.id = l.wire_part_id
   WHERE i.purchase_order_id = p_po AND NOT EXISTS (SELECT 1 FROM public.po_wire_details d WHERE d.purchase_order_item_id = i.id);
  GET DIAGNOSTICS v_n = ROW_COUNT; RETURN v_n;
END $$;
REVOKE ALL ON FUNCTION public.po_wires_copy(uuid) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.po_wires_on_approval() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$ BEGIN PERFORM public.po_wires_copy(NEW.id); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS trg_po_wires_on_approval ON public.purchase_orders;
CREATE TRIGGER trg_po_wires_on_approval AFTER UPDATE OF status ON public.purchase_orders FOR EACH ROW WHEN (NEW.status = 'APPROVED' AND OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.po_wires_on_approval();
-- A PO approved before its set had contents: added once, by a person. Price, quantity and approval stay.
CREATE OR REPLACE FUNCTION public.po_wires_add(p_po uuid) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o public.purchase_orders; v_n int;
BEGIN
  SELECT * INTO o FROM public.purchase_orders WHERE id = p_po;
  IF o.id IS NULL OR public.in_plant(o.plant_id) IS NOT TRUE OR NOT (public.has_role('purchase') OR public.can_approve()) THEN RAISE EXCEPTION 'Only Purchase or Management can add the wire details' USING ERRCODE = '42501'; END IF;
  IF o.status::text NOT IN ('APPROVED', 'PARTIALLY_RECEIVED') THEN RAISE EXCEPTION 'The details are saved when the PO is approved'; END IF;
  v_n := public.po_wires_copy(p_po);
  IF v_n = 0 THEN RAISE EXCEPTION 'Nothing to add: the details are on the PO already, or the wire set has no contents yet'; END IF;
  RETURN v_n;
END $$;
-- The wires under each wire set of a PO: the saved copy, and before approval what the set holds today.
CREATE OR REPLACE FUNCTION public.po_wire_lines(p_po uuid) RETURNS TABLE (item_id uuid, set_code text, set_name text, sets numeric, line_no int, usage text, wire_code text, quantity numeric, total numeric, details jsonb, saved_at timestamptz)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT i.id, p.part_code, btrim(p.name), i.quantity, d.line_no, d.usage, d.wire_code, d.quantity, d.quantity * i.quantity, d.details, d.saved_at
    FROM public.purchase_order_items i JOIN public.po_wire_details d ON d.purchase_order_item_id = i.id JOIN public.parts p ON p.id = i.part_id WHERE i.purchase_order_id = p_po
  UNION ALL
  SELECT i.id, p.part_code, btrim(p.name), i.quantity, l.line_no, l.usage, w.part_code, l.quantity, l.quantity * i.quantity, public.wire_details(l.wire_part_id), NULL
    FROM public.purchase_order_items i JOIN public.wire_set_lines l ON l.set_part_id = i.part_id JOIN public.parts p ON p.id = i.part_id JOIN public.parts w ON w.id = l.wire_part_id
   WHERE i.purchase_order_id = p_po AND NOT EXISTS (SELECT 1 FROM public.po_wire_details d WHERE d.purchase_order_item_id = i.id)
   ORDER BY 2, 5 $$;
-- Warnings only. Nothing is stopped.
CREATE OR REPLACE FUNCTION public.po_wire_warnings(p_parts uuid[]) RETURNS TABLE (kind text, message text) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT 'EMPTY', p.part_code || ' ' || btrim(p.name) || ' has no contents yet. The vendor cannot see which wires are inside' FROM public.parts p
   WHERE p.id = ANY (p_parts) AND p.category = 'C' AND NOT EXISTS (SELECT 1 FROM public.wire_set_lines l WHERE l.set_part_id = p.id)
     AND (EXISTS (SELECT 1 FROM public.wire_sets s WHERE s.part_id = p.id) OR p.name ~* '\m(wi+r?e|conn\.?) *set\M')
  UNION ALL
  SELECT 'MISSING', p.part_code || ': details missing, not checked or a drawing to update for ' || string_agg(DISTINCT w.part_code, ', ') FROM public.wire_set_lines l JOIN public.parts p ON p.id = l.set_part_id JOIN public.parts w ON w.id = l.wire_part_id LEFT JOIN public.wires x ON x.part_id = w.id
   WHERE l.set_part_id = ANY (p_parts) AND (x.part_id IS NULL OR cardinality(public.wire_problems(x)) > 0 OR cardinality(x.unverified) > 0 OR x.drawing_pending) GROUP BY p.part_code
  UNION ALL
  SELECT 'DOUBLE', w.part_code || ' is on this PO and also inside ' || p.part_code || '. It may be bought twice' FROM public.wire_set_lines l JOIN public.parts p ON p.id = l.set_part_id JOIN public.parts w ON w.id = l.wire_part_id
   WHERE l.set_part_id = ANY (p_parts) AND l.wire_part_id = ANY (p_parts) GROUP BY w.part_code, p.part_code $$;

-- What is still needed before a wire can be saved, for the form.
CREATE OR REPLACE FUNCTION public.wire_missing(p_spec jsonb) RETURNS TABLE (missing text[], new_name text) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT public.wire_problems(w), CASE WHEN cardinality(public.wire_problems(w)) = 0 THEN public.wire_name(w) END FROM (SELECT (public.wire_read(p_spec)).*) w $$;
CREATE OR REPLACE FUNCTION public.wire_list() RETURNS TABLE (details jsonb, old_text text, lifecycle text, replaced_by text, issues jsonb, used_count int) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT public.wire_details(p.id), p.specification, p.lifecycle, r.part_code,
         coalesce((SELECT jsonb_agg(jsonb_build_object('field', i.field, 'name', i.in_name, 'text', i.in_text) ORDER BY i.field) FROM public.wire_text_issues i WHERE i.part_id = p.id), '[]'),
         ((SELECT count(DISTINCT b.parent_part_id) FROM public.bom b WHERE b.child_part_id = p.id AND b.is_active) + (SELECT count(DISTINCT l.set_part_id) FROM public.wire_set_lines l WHERE l.wire_part_id = p.id))::int
    FROM public.parts p LEFT JOIN public.parts r ON r.id = p.replaced_by WHERE p.category = 'Y' AND p.is_active ORDER BY p.part_code $$;
-- C codes: the ones marked as wire sets, and the ones that look like one by their name.
CREATE OR REPLACE FUNCTION public.wire_set_list() RETURNS TABLE (id uuid, part_code text, name text, is_set boolean, looks_like boolean, lines jsonb, open_pos int) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT p.id, p.part_code, btrim(p.name), s.part_id IS NOT NULL, p.name ~* '\m(wi+r?e|conn\.?) *set\M',
         coalesce((SELECT jsonb_agg(jsonb_build_object('usage', l.usage, 'wire', l.wire_part_id, 'quantity', l.quantity, 'details', public.wire_details(l.wire_part_id)) ORDER BY l.line_no) FROM public.wire_set_lines l WHERE l.set_part_id = p.id), '[]'),
         (SELECT count(DISTINCT i.purchase_order_id) FROM public.purchase_order_items i JOIN public.purchase_orders o ON o.id = i.purchase_order_id WHERE i.part_id = p.id AND o.status::text IN ('PENDING_APPROVAL', 'APPROVED', 'PARTIALLY_RECEIVED'))::int
    FROM public.parts p LEFT JOIN public.wire_sets s ON s.part_id = p.id WHERE p.category = 'C' AND p.is_active ORDER BY p.part_code $$;

-- 9. Details from the old names and texts ---------------------------------------------------------------------------------------
/* Reads each wire that has no details yet. Everything read is marked "not checked". Name and text are not touched.
   Where the two disagree the field stays empty and the wire goes on the list for Sam. */
CREATE OR REPLACE FUNCTION public.wire_old_end(p text, OUT conn text, OUT tt numeric) LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE m text[];
BEGIN
  m := regexp_match(p, '([0-9]+)\s*pin\s*\(?\s*([0-9]{3,4})', 'i'); IF m IS NOT NULL THEN conn := m[1]::int || ' Pin ' || m[2]; RETURN; END IF;
  IF p ~* '\mtt\M' THEN conn := 'TT'; tt := (regexp_match(p, '\mtt\s*([0-9.]+)\s*mm', 'i'))[1]::numeric; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.wires_read_old_text() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE p record; w public.wires; v_new public.wires; n1 text; n2 text; nt1 numeric; nt2 numeric; s1 text; s2 text; st1 numeric; st2 numeric; r1 text; r2 text; v_a text; v_b text; v_rest text;
        nl numeric; sl numeric; ng text; sg text; v_u text[]; v_count int := 0; c text; x text; m text[];
BEGIN
  IF NOT (public.can_approve() OR auth.uid() IS NULL) THEN RAISE EXCEPTION 'Only Management or Admin can do this' USING ERRCODE = '42501'; END IF;
  FOR p IN SELECT q.id, btrim(q.name) AS name, coalesce(q.specification, '') AS spec FROM public.parts q WHERE q.category = 'Y' AND NOT EXISTS (SELECT 1 FROM public.wires z WHERE z.part_id = q.id) LOOP
    w := v_new; v_u := '{}'; n1 := NULL; n2 := NULL; nt1 := NULL; nt2 := NULL; s1 := NULL; s2 := NULL; st1 := NULL; st2 := NULL;
    -- the name: "4 PIN 201 - 4 PIN 201 400mm 7/38", "2 PIN 2515-TT 100mm 14/36"
    m := regexp_match(p.name, '^(.+?)\s*-\s*(.+)$');
    IF m IS NOT NULL THEN SELECT * INTO n1, nt1 FROM public.wire_old_end(m[1]); SELECT * INTO n2, nt2 FROM public.wire_old_end(m[2]);
      -- "TT 70 mm" after the dash is the length of the wire; a TT length needs a second figure
      IF nt2 IS NOT NULL AND (SELECT count(*) FROM regexp_matches(m[2], '[0-9.]+\s*mm', 'gi')) < 2 THEN nt2 := NULL; END IF;
      IF n1 IS NULL OR n2 IS NULL THEN n1 := NULL; n2 := NULL; nt1 := NULL; nt2 := NULL; END IF; END IF;
    nl := (SELECT z.v FROM (SELECT y.a[1]::numeric AS v, y.o FROM regexp_matches(p.name, '([0-9]+(?:\.[0-9]+)?)\s*mm', 'gi') WITH ORDINALITY y(a, o)) z ORDER BY z.o DESC LIMIT 1);
    ng := (regexp_match(p.name, '\m([0-9]+/[0-9]{2})\M'))[1];
    -- the text: "Length (mm): 600; End 1: 2 Pin 201; No. of wires: 2; End 2: TT; Branched: No"
    r1 := btrim((regexp_match(p.spec, 'End 1:\s*([^;]+)', 'i'))[1]); r2 := btrim((regexp_match(p.spec, 'End 2:\s*([^;]+)', 'i'))[1]);
    SELECT * INTO s1, st1 FROM public.wire_old_end(coalesce(r1, '')); SELECT * INTO s2, st2 FROM public.wire_old_end(coalesce(r2, ''));
    sl := (regexp_match(p.spec, 'Length \(mm\):\s*([0-9]+(?:\.[0-9]+)?)', 'i'))[1]::numeric; sg := (regexp_match(p.spec, '\m([0-9]+/3[0-9])\M'))[1];
    -- the name may start at the other end
    IF n1 IS NOT NULL AND s1 IS NOT NULL AND s2 IS NOT NULL AND n1 = s2 AND n2 = s1 AND n1 <> n2 THEN c := n1; n1 := n2; n2 := c; v_a := nt1::text; nt1 := nt2; nt2 := v_a::numeric; END IF;
    IF n1 IS NOT NULL AND r1 IS NOT NULL AND n1 IS DISTINCT FROM s1 THEN INSERT INTO public.wire_text_issues VALUES (p.id, 'End-1', n1, r1) ON CONFLICT DO NOTHING; n1 := NULL; s1 := NULL; nt1 := NULL; st1 := NULL;
    ELSIF r1 IS NOT NULL AND s1 IS NULL THEN INSERT INTO public.wire_text_issues VALUES (p.id, 'End-1', NULL, r1) ON CONFLICT DO NOTHING; END IF;
    IF n2 IS NOT NULL AND r2 IS NOT NULL AND n2 IS DISTINCT FROM s2 THEN INSERT INTO public.wire_text_issues VALUES (p.id, 'End-2', n2, r2) ON CONFLICT DO NOTHING; n2 := NULL; s2 := NULL; nt2 := NULL; st2 := NULL;
    ELSIF r2 IS NOT NULL AND s2 IS NULL THEN INSERT INTO public.wire_text_issues VALUES (p.id, 'End-2', NULL, r2) ON CONFLICT DO NOTHING; END IF;
    IF nl <> sl THEN INSERT INTO public.wire_text_issues VALUES (p.id, 'Length', public.wire_num(nl) || ' mm', public.wire_num(sl) || ' mm') ON CONFLICT DO NOTHING; nl := NULL; sl := NULL; END IF;
    IF ng <> sg THEN INSERT INTO public.wire_text_issues VALUES (p.id, 'Gauge', ng, sg) ON CONFLICT DO NOTHING; ng := NULL; sg := NULL; END IF;
    FOREACH x IN ARRAY ARRAY[coalesce(s1, n1), coalesce(s2, n2)] LOOP
      IF x IS NOT NULL AND public.wire_connector_find(x) IS NULL THEN INSERT INTO public.wire_connectors (name, pins, family, is_listed) VALUES (x, split_part(x, ' ', 1)::int, split_part(x, ' ', 3), false); END IF; END LOOP;
    w.part_id := p.id; w.end1_id := public.wire_connector_find(coalesce(s1, n1)); w.end2_id := public.wire_connector_find(coalesce(s2, n2)); w.tt1_mm := nullif(coalesce(st1, nt1), 0); w.tt2_mm := nullif(coalesce(st2, nt2), 0);
    w.length_mm := nullif(coalesce(sl, nl), 0); w.gauge := coalesce(ng, sg); w.strands := split_part(w.gauge, '/', 1)::int;
    w.wire_count := nullif((regexp_match(p.spec, 'No\. of wires:\s*([0-9]+)', 'i'))[1]::int, 0);
    v_b := (regexp_match(p.spec, 'Branched:\s*(yes|no)', 'i'))[1]; w.branched := CASE lower(v_b) WHEN 'yes' THEN true WHEN 'no' THEN false END;
    w.unverified := array_remove(ARRAY[CASE WHEN w.end1_id IS NOT NULL THEN 'end1' END, CASE WHEN w.end2_id IS NOT NULL THEN 'end2' END, CASE WHEN w.length_mm IS NOT NULL THEN 'length' END,
      CASE WHEN w.gauge IS NOT NULL THEN 'gauge' END, CASE WHEN w.wire_count IS NOT NULL THEN 'wire_count' END, CASE WHEN w.branched IS NOT NULL THEN 'branched' END], NULL);
    w.revision := 1; w.drawing_pending := false; w.created_at := now(); w.updated_at := now();
    INSERT INTO public.wires SELECT w.*; v_count := v_count + 1;
  END LOOP;
  RETURN jsonb_build_object('read', v_count, 'to_check', (SELECT count(DISTINCT part_id) FROM public.wire_text_issues));
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['wire_num(numeric)','wire_seq(text)','wire_colours(jsonb)','wire_filled(text[])','wire_path(text[],boolean,text[],boolean)','wire_connector_find(text)','wire_connector_add(integer,text)','wire_set_close_mm(numeric)','wire_read(jsonb)','wire_problems(public.wires)','wire_name(public.wires)','wire_details(uuid)',
    'wire_match(jsonb,boolean)','wire_check_new(public.wires)','wire_same_reason(jsonb,text)','wire_make(jsonb,text,jsonb)','wire_use(uuid,jsonb,boolean,jsonb)','wire_replace(uuid,jsonb,text,uuid[],uuid[],uuid[],jsonb)','part_notices_open()','part_notices_for(uuid[])','part_notices_read(uuid[])',
    'wire_use_old_stock(uuid,uuid,numeric,boolean)','wire_set_save(uuid,jsonb)','wire_set_unmark(uuid)','po_wires_add(uuid)','po_wire_lines(uuid)','po_wire_warnings(uuid[])','wires_read_old_text()','wire_old_end(text)','wire_missing(jsonb)','wire_list()','wire_set_list()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f); EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;
SELECT public.wires_read_old_text();
NOTIFY pgrst, 'reload schema';
