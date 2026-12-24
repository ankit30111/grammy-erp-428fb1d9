-- Critical components (CCL) and where a part comes from, shown by colour (Samarth, 24 Dec 2026).
--   CCL belongs to the part, not to a line of one BOM: marked once, it shows in every BOM, at IQC and on the
--   IQC sheet. bom.is_critical (never used by hand) stays as it is and is no longer shown.

-- 1. The mark ----------------------------------------------------------------------------------
-- Samarth's rule: any PCB, wire, amplifier board or power supply. It is kept as words on the category, and read
-- from there by the database (parts_first_marks) and by the form for a new part, so it is written only once.
ALTER TABLE public.part_categories ADD COLUMN IF NOT EXISTS ccl_words text[];
COMMENT ON COLUMN public.part_categories.ccl_words IS 'Which new parts of this category start as critical components (CCL): {*} = all of them, else those with one of these words in the name. Empty = none.';
UPDATE public.part_categories SET ccl_words = CASE prefix WHEN 'C' THEN '{WIRE,CABLE,CORD}' WHEN 'SA' THEN '{ADAPTER,ADAPTOR,POWER SUPPLY}' ELSE '{*}' END::text[]
 WHERE prefix IN ('E', 'EE', 'Y', 'C', 'SA') AND ccl_words IS NULL;
CREATE OR REPLACE FUNCTION public.starts_as_ccl(p_category text, p_name text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.part_categories c, unnest(c.ccl_words) w
                  WHERE c.prefix = p_category AND (w = '*' OR p_name ~* ('\m' || w || 's?\M')))
$$;
REVOKE ALL ON FUNCTION public.starts_as_ccl(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.starts_as_ccl(text, text) TO authenticated, service_role;
ALTER TABLE public.parts ADD COLUMN IF NOT EXISTS is_ccl boolean NOT NULL DEFAULT false;
ALTER TABLE public.parts ALTER COLUMN is_ccl DROP DEFAULT;  -- left out = as its category says (parts_first_marks)
ALTER TABLE public.parts ALTER COLUMN sourcing_type DROP DEFAULT;  -- a new part said India before anybody chose
COMMENT ON COLUMN public.parts.is_ccl IS 'On the Critical Component List: wires, PCBs, amplifier boards, power supplies.';
COMMENT ON COLUMN public.parts.sourcing_type IS 'LOCAL = from India, IMPORTED = from China, empty = nobody has chosen yet.';

-- A new part starts as its category says; a brand version is what its base part is.
CREATE OR REPLACE FUNCTION public.parts_first_marks() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE b record;
BEGIN
  IF NEW.source_type::text IN ('FINISHED_GOOD', 'MODEL') THEN NEW.is_ccl := false;
  ELSIF NEW.branded_from IS NOT NULL THEN
    SELECT p.is_ccl, p.sourcing_type INTO b FROM public.parts p WHERE p.id = NEW.branded_from;
    NEW.is_ccl := coalesce(b.is_ccl, false); NEW.sourcing_type := coalesce(b.sourcing_type, NEW.sourcing_type);
  ELSIF NEW.is_ccl IS NULL THEN
    NEW.is_ccl := public.starts_as_ccl(NEW.category, NEW.name);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_parts_zy_first_marks ON public.parts;
CREATE TRIGGER trg_parts_zy_first_marks BEFORE INSERT ON public.parts FOR EACH ROW EXECUTE FUNCTION public.parts_first_marks();

-- Brand versions follow their base part, and the part that replaces a critical one (ECN) is critical too.
CREATE OR REPLACE FUNCTION public.parts_marks_follow() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.branded_from IS NULL AND (NEW.is_ccl IS DISTINCT FROM OLD.is_ccl OR NEW.sourcing_type IS DISTINCT FROM OLD.sourcing_type) THEN
    UPDATE public.parts c SET is_ccl = NEW.is_ccl, sourcing_type = NEW.sourcing_type
     WHERE c.branded_from = NEW.id AND (c.is_ccl IS DISTINCT FROM NEW.is_ccl OR c.sourcing_type IS DISTINCT FROM NEW.sourcing_type);
  END IF;
  IF NEW.is_ccl AND NEW.replaced_by IS NOT NULL AND NEW.replaced_by IS DISTINCT FROM OLD.replaced_by THEN
    UPDATE public.parts n SET is_ccl = true WHERE n.id = NEW.replaced_by AND NOT n.is_ccl;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_parts_marks_follow ON public.parts;
CREATE TRIGGER trg_parts_marks_follow AFTER UPDATE OF is_ccl, sourcing_type, replaced_by ON public.parts FOR EACH ROW EXECUTE FUNCTION public.parts_marks_follow();
REVOKE ALL ON FUNCTION public.parts_first_marks(), public.parts_marks_follow() FROM PUBLIC, anon, authenticated;

-- 2. Mark one part or many ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.parts_set_ccl(p_parts uuid[], p_ccl boolean)
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE n integer;
BEGIN
  IF NOT public.can_edit_masters() THEN
    RAISE EXCEPTION 'Only Management or R&D can mark critical components' USING ERRCODE = '42501';
  END IF;
  -- a brand version is marked on its base part, so that all its brands agree
  UPDATE public.parts p SET is_ccl = p_ccl
   WHERE p.id IN (SELECT coalesce(x.branded_from, x.id) FROM public.parts x WHERE x.id = ANY (p_parts))
     AND p.source_type::text NOT IN ('FINISHED_GOOD', 'MODEL') AND p.is_ccl IS DISTINCT FROM p_ccl;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.parts_set_ccl(uuid[], boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.parts_set_ccl(uuid[], boolean) TO authenticated, service_role;
COMMENT ON FUNCTION public.parts_set_ccl(uuid[], boolean) IS 'Marks the chosen parts as critical components (CCL), or takes the mark off.';

-- The source: as before, now also on the base of a brand version, and NONE takes it off again (undo).
CREATE OR REPLACE FUNCTION public.parts_set_supply(p_parts uuid[], p_source text DEFAULT NULL, p_vendor uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v uuid; n int := 0;
BEGIN
  IF NOT public.can_edit_masters() THEN
    RAISE EXCEPTION 'Only Management or R&D can change where a part comes from' USING ERRCODE = '42501';
  END IF;
  IF p_source IS NOT NULL AND p_source NOT IN ('LOCAL', 'IMPORTED', 'NONE') THEN RAISE EXCEPTION 'Choose India or China'; END IF;
  IF p_source IS NOT NULL THEN
    UPDATE public.parts p SET sourcing_type = nullif(p_source, 'NONE')
     WHERE p.id IN (SELECT coalesce(x.branded_from, x.id) FROM public.parts x WHERE x.id = ANY (p_parts))
       AND p.source_type = 'PURCHASED' AND p.sourcing_type IS DISTINCT FROM nullif(p_source, 'NONE');
  END IF;
  FOREACH v IN ARRAY coalesce(p_parts, '{}') LOOP
    IF p_vendor IS NOT NULL THEN
      UPDATE public.part_vendors SET is_primary = false WHERE part_id = v AND vendor_id <> p_vendor AND is_primary;
      UPDATE public.part_vendors SET is_primary = true WHERE part_id = v AND vendor_id = p_vendor;
      IF NOT FOUND THEN INSERT INTO public.part_vendors (part_id, vendor_id, is_primary) VALUES (v, p_vendor, true); END IF;
    END IF;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

-- 3. The marks of all parts in one small answer --------------------------------------------------
-- {"E-021": "ci", "Y-004": "cl"}: c = CCL, l = India, i = China. The screens colour every part code with it.
CREATE OR REPLACE FUNCTION public.part_marks() RETURNS jsonb
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(jsonb_object_agg(x.part_code, x.m), '{}'::jsonb) FROM (
    SELECT p.part_code, CASE WHEN p.is_ccl THEN 'c' ELSE '' END ||
           CASE WHEN p.source_type <> 'PURCHASED' THEN '' WHEN p.sourcing_type = 'LOCAL' THEN 'l' WHEN p.sourcing_type = 'IMPORTED' THEN 'i' ELSE '' END AS m
      FROM public.parts p WHERE p.is_active AND p.source_type::text NOT IN ('FINISHED_GOOD', 'MODEL')
  ) x WHERE x.m <> ''
$$;
REVOKE ALL ON FUNCTION public.part_marks() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.part_marks() TO authenticated, service_role;
COMMENT ON FUNCTION public.part_marks() IS 'Part codes with their marks: c = critical component, l = from India, i = from China.';

-- 4. What there is today -------------------------------------------------------------------------
UPDATE public.parts p SET is_ccl = true
 WHERE NOT p.is_ccl AND p.branded_from IS NULL AND p.source_type::text NOT IN ('FINISHED_GOOD', 'MODEL')
   AND (public.starts_as_ccl(p.category, p.name) OR (p.category = 'C' AND p.name ~* '^\s*wi+r?e\s+set\M'));  -- also "Wiire set" and "Wie set"
UPDATE public.parts c SET is_ccl = b.is_ccl, sourcing_type = coalesce(b.sourcing_type, c.sourcing_type)
  FROM public.parts b WHERE b.id = c.branded_from AND (c.is_ccl IS DISTINCT FROM b.is_ccl OR (b.sourcing_type IS NOT NULL AND c.sourcing_type IS DISTINCT FROM b.sourcing_type));
