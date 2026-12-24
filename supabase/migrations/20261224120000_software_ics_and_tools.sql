-- Software and the IC it goes into (Sam, 24 Dec 2026).
--   An IC of the component library belongs to a chipset family (MV Silicon, AB). Each family has its ways of loading
--   software: a PC tool (MV Assistant, Downloader) with its files and steps, or a way without a PC, such as a pen drive.
--   A product can have several ICs; each has its own software versions. Only the tools of the IC's own family are
--   offered for it, so an AB tool is never used on an MV Silicon chip.

-- 1. Families, ways of loading, and the files of the PC tools --------------------------------------
CREATE TABLE IF NOT EXISTS public.chipsets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (btrim(name) <> ''),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS chipsets_name_uq ON public.chipsets (upper(regexp_replace(name, '\s', '', 'g')));
COMMENT ON TABLE public.chipsets IS 'Chipset families (MV Silicon, AB). ICs of one family are loaded with the same tools.';

CREATE TABLE IF NOT EXISTS public.chipset_tools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chipset_id uuid NOT NULL REFERENCES public.chipsets(id) ON DELETE CASCADE,
  tool_name text,
  tool_version text,
  way text,
  steps text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chipset_tools_named CHECK (btrim(coalesce(tool_name, '') || coalesce(way, '')) <> '')
);
CREATE UNIQUE INDEX IF NOT EXISTS chipset_tools_uq ON public.chipset_tools (chipset_id, upper(btrim(coalesce(tool_name, ''))), upper(btrim(coalesce(way, ''))));
COMMENT ON TABLE public.chipset_tools IS 'How software gets into the ICs of a family: the PC tool and its version, or a way without one (pen drive), with the steps.';

CREATE TABLE IF NOT EXISTS public.chipset_tool_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tool_id uuid NOT NULL REFERENCES public.chipset_tools(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  file_size bigint NOT NULL,
  sha256 text NOT NULL,
  paths text[] NOT NULL CHECK (cardinality(paths) > 0),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chipset_tool_files_tool_idx ON public.chipset_tool_files (tool_id);
COMMENT ON TABLE public.chipset_tool_files IS 'Files of a PC tool (EXE, driver, settings). Big files are kept in parts, in the order of paths; the download joins them.';

ALTER TABLE public.ics ADD COLUMN IF NOT EXISTS chipset_id uuid REFERENCES public.chipsets(id);
COMMENT ON COLUMN public.ics.chipset_id IS 'Chipset family. Set = software is loaded into this IC.';

-- The ways used for one IC of one product. No row = every way of its family may be used.
CREATE TABLE IF NOT EXISTS public.model_ic_tools (
  model_ic_id uuid NOT NULL REFERENCES public.model_ics(id) ON DELETE CASCADE,
  tool_id uuid NOT NULL REFERENCES public.chipset_tools(id) ON DELETE CASCADE,
  PRIMARY KEY (model_ic_id, tool_id)
);
COMMENT ON TABLE public.model_ic_tools IS 'The ways of loading chosen for an IC of a product. No row: every way of the IC''s chipset family.';

CREATE OR REPLACE FUNCTION public.model_ic_tools_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF (SELECT i.chipset_id FROM public.model_ics m JOIN public.ics i ON i.id = m.ic_id WHERE m.id = NEW.model_ic_id)
     IS DISTINCT FROM (SELECT t.chipset_id FROM public.chipset_tools t WHERE t.id = NEW.tool_id) THEN
    RAISE EXCEPTION 'This tool is for another chipset';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_model_ic_tools_guard ON public.model_ic_tools;
CREATE TRIGGER trg_model_ic_tools_guard BEFORE INSERT OR UPDATE ON public.model_ic_tools FOR EACH ROW EXECUTE FUNCTION public.model_ic_tools_guard();
-- An IC moved to another family loses the ways of the old one. A way stays with its family.
CREATE OR REPLACE FUNCTION public.ics_chipset_changed() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  DELETE FROM public.model_ic_tools x USING public.model_ics m, public.chipset_tools t
   WHERE x.model_ic_id = m.id AND m.ic_id = NEW.id AND t.id = x.tool_id AND t.chipset_id IS DISTINCT FROM NEW.chipset_id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_ics_chipset_changed ON public.ics;
CREATE TRIGGER trg_ics_chipset_changed AFTER UPDATE OF chipset_id ON public.ics FOR EACH ROW WHEN (OLD.chipset_id IS DISTINCT FROM NEW.chipset_id) EXECUTE FUNCTION public.ics_chipset_changed();
CREATE OR REPLACE FUNCTION public.chipset_tools_touch() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF NEW.chipset_id IS DISTINCT FROM OLD.chipset_id THEN RAISE EXCEPTION 'A tool stays with its chipset; add it again for the other one'; END IF;
  NEW.updated_at := now(); RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_chipset_tools_touch ON public.chipset_tools;
CREATE TRIGGER trg_chipset_tools_touch BEFORE UPDATE ON public.chipset_tools FOR EACH ROW EXECUTE FUNCTION public.chipset_tools_touch();

-- Everyone signed in reads and downloads; R&D, Management and Admin write.
ALTER TABLE public.chipsets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chipset_tools ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chipset_tool_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.model_ic_tools ENABLE ROW LEVEL SECURITY;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['chipsets','chipset_tools','chipset_tool_files','model_ic_tools'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_write', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.has_role())', t || '_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.can_edit_plm()) WITH CHECK (public.can_edit_plm())', t || '_write', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;
INSERT INTO storage.buckets (id, name, public) VALUES ('software-tools', 'software-tools', false) ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS software_tools_read ON storage.objects;
DROP POLICY IF EXISTS software_tools_insert ON storage.objects;
DROP POLICY IF EXISTS software_tools_delete ON storage.objects;
CREATE POLICY software_tools_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'software-tools' AND public.has_role());
CREATE POLICY software_tools_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'software-tools' AND public.can_edit_plm());
CREATE POLICY software_tools_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'software-tools' AND public.can_edit_plm());

-- 2. Software versions are for an IC ---------------------------------------------------------------
ALTER TABLE public.software_releases ADD COLUMN IF NOT EXISTS ic_id uuid REFERENCES public.ics(id);
COMMENT ON COLUMN public.software_releases.ic_id IS 'The IC this software goes into. Empty on versions from before 24 Dec 2026 until R&D chooses it.';
DROP INDEX IF EXISTS public.software_releases_brand_version_uq;
DROP INDEX IF EXISTS public.software_releases_base_version_uq;
CREATE UNIQUE INDEX software_releases_brand_version_uq ON public.software_releases (part_id, coalesce(ic_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(version))) WHERE kind = 'BRAND';
CREATE UNIQUE INDEX software_releases_base_version_uq ON public.software_releases (model_id, coalesce(ic_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(version))) WHERE kind = 'BASE';

CREATE OR REPLACE FUNCTION public.software_release_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_admin boolean := EXISTS (SELECT 1 FROM public.user_accounts WHERE id = auth.uid() AND role = 'admin' AND is_active);
        v_model uuid; v_ics uuid[];
BEGIN
  NEW.version := regexp_replace(btrim(NEW.version), '^[vVbB]\s*(?=[0-9])', '');
  IF TG_OP = 'INSERT' THEN
    IF NEW.kind = 'BRAND' THEN
      SELECT model_id INTO v_model FROM public.parts WHERE id = NEW.part_id AND source_type = 'FINISHED_GOOD';
      IF v_model IS NULL THEN RAISE EXCEPTION 'Brand software is uploaded on a brand code (JA-006-PH)'; END IF;
      NEW.model_id := v_model;
    ELSIF NOT EXISTS (SELECT 1 FROM public.parts WHERE id = NEW.model_id AND source_type = 'MODEL') THEN
      RAISE EXCEPTION 'Base software is uploaded on the model (JA-006)';
    END IF;
    NEW.status := 'TESTING';
    NEW.rd_checked_by := NULL; NEW.rd_checked_at := NULL; NEW.approved_by := NULL; NEW.approved_at := NULL; NEW.activated_at := NULL;
    NEW.created_by := COALESCE(auth.uid(), NEW.created_by);
  ELSE
    NEW.updated_at := now(); NEW.updated_by := COALESCE(auth.uid(), NEW.updated_by);
    IF NEW.kind IS DISTINCT FROM OLD.kind OR NEW.part_id IS DISTINCT FROM OLD.part_id OR NEW.model_id IS DISTINCT FROM OLD.model_id THEN
      RAISE EXCEPTION 'A version stays with its brand code or model; upload it again for another one';
    END IF;
    IF NEW.activated_at IS DISTINCT FROM OLD.activated_at AND current_setting('app.software', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'Use Put back in production to re-activate an older version';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      IF NEW.status = 'RD_CHECKED' THEN
        IF NOT (public.in_department(ARRAY['R&D']) OR v_admin) THEN RAISE EXCEPTION 'The R&D check is done by R&D' USING ERRCODE = '42501'; END IF;
        NEW.rd_checked_by := auth.uid(); NEW.rd_checked_at := now();
      ELSIF NEW.status = 'APPROVED' AND OLD.status <> 'WITHDRAWN' THEN
        IF NOT public.can_approve() THEN RAISE EXCEPTION 'Only Management or Admin approve software' USING ERRCODE = '42501'; END IF;
        NEW.approved_by := auth.uid(); NEW.approved_at := now();
        IF NEW.kind = 'BRAND' THEN NEW.activated_at := now(); END IF;
      ELSIF NEW.status = 'REJECTED' THEN
        IF NOT (public.can_edit_plm()) THEN RAISE EXCEPTION 'Rejected by R&D or Management' USING ERRCODE = '42501'; END IF;
        IF NULLIF(btrim(NEW.decision_note), '') IS NULL THEN RAISE EXCEPTION 'Write why v% is rejected', NEW.version; END IF;
      ELSIF NEW.status = 'TESTING' THEN
        NEW.rd_checked_by := NULL; NEW.rd_checked_at := NULL; NEW.approved_by := NULL; NEW.approved_at := NULL;
        IF current_setting('app.software', true) IS DISTINCT FROM 'on' THEN NEW.activated_at := OLD.activated_at; END IF;
      ELSIF NEW.status = 'WITHDRAWN' AND current_setting('app.software', true) IS DISTINCT FROM 'on' THEN
        RAISE EXCEPTION 'A version is withdrawn by putting an older one back in production';
      END IF;
    END IF;
  END IF;
  -- Software is made for one IC of the product. With one such IC it is that one; with several it must be said.
  IF TG_OP = 'INSERT' AND NEW.ic_id IS NULL THEN
    SELECT array_agg(i.id) INTO v_ics FROM public.model_ics m JOIN public.ics i ON i.id = m.ic_id WHERE m.model_id = NEW.model_id AND i.chipset_id IS NOT NULL;
    IF cardinality(v_ics) = 1 THEN NEW.ic_id := v_ics[1];
    ELSIF cardinality(v_ics) > 1 THEN RAISE EXCEPTION 'Choose the IC this software is for'; END IF;
  END IF;
  IF NEW.ic_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.model_ics m WHERE m.model_id = NEW.model_id AND m.ic_id = NEW.ic_id) THEN
    IF TG_OP = 'INSERT' THEN RAISE EXCEPTION 'Add this IC to the product first';
    ELSIF NEW.ic_id IS DISTINCT FROM OLD.ic_id THEN RAISE EXCEPTION 'Add this IC to the product first'; END IF;
  END IF;
  -- The base a brand version is built on is a base of the same model.
  IF NEW.base_release_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.software_releases b WHERE b.id = NEW.base_release_id AND b.kind = 'BASE' AND b.model_id = NEW.model_id) THEN
    RAISE EXCEPTION 'Choose a base software of this model';
  END IF;
  IF NEW.bom_version_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.item_versions v WHERE v.id = NEW.bom_version_id AND v.item_id = NEW.model_id) THEN
    RAISE EXCEPTION 'Choose a BOM version of this model';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.software_release_reactivate(p_release uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE r public.software_releases;
BEGIN
  IF NOT public.can_approve() THEN RAISE EXCEPTION 'Only Management or Admin re-activate software' USING ERRCODE = '42501'; END IF;
  IF NULLIF(btrim(p_reason), '') IS NULL THEN RAISE EXCEPTION 'Write why the older version goes back'; END IF;
  SELECT * INTO r FROM public.software_releases WHERE id = p_release FOR UPDATE;
  IF NOT FOUND OR r.kind <> 'BRAND' OR r.status NOT IN ('APPROVED', 'WITHDRAWN') OR r.approved_at IS NULL THEN
    RAISE EXCEPTION 'Only a brand version that was approved can be put back in production';
  END IF;
  PERFORM set_config('app.software', 'on', true);
  UPDATE public.software_releases SET status = 'WITHDRAWN',
         decision_note = 'Withdrawn ' || to_char(public.ist_today(), 'DD-MM-YYYY') || ': v' || r.version || ' put back. ' || btrim(p_reason)
   WHERE part_id = r.part_id AND ic_id IS NOT DISTINCT FROM r.ic_id AND id <> r.id AND status = 'APPROVED' AND activated_at > COALESCE(r.activated_at, '-infinity');
  UPDATE public.software_releases SET status = 'APPROVED', activated_at = now(),
         decision_note = 'Put back ' || to_char(public.ist_today(), 'DD-MM-YYYY') || ': ' || btrim(p_reason)
   WHERE id = r.id;
  PERFORM set_config('app.software', 'off', true);
END $$;


-- The version in production: the one activated last, for each IC of a brand code.
DROP VIEW IF EXISTS public.software_release_history;
CREATE VIEW public.software_release_history AS
SELECT r.*, p.part_code, p.brand, p.model_version AS brand_bom_version,
       bv.version AS bom_version, br.version AS base_version, i.ic_number, ch.name AS chipset,
       cu.full_name AS created_by_name, ru.full_name AS rd_checked_by_name, au.full_name AS approved_by_name,
       (r.kind = 'BRAND' AND r.status = 'APPROVED'
        AND r.activated_at = max(r.activated_at) FILTER (WHERE r.status = 'APPROVED') OVER (PARTITION BY r.part_id, r.ic_id)) AS in_production
  FROM public.software_releases r
  LEFT JOIN public.parts p ON p.id = r.part_id
  LEFT JOIN public.item_versions bv ON bv.id = r.bom_version_id
  LEFT JOIN public.software_releases br ON br.id = r.base_release_id
  LEFT JOIN public.ics i ON i.id = r.ic_id
  LEFT JOIN public.chipsets ch ON ch.id = i.chipset_id
  LEFT JOIN public.user_accounts cu ON cu.id = r.created_by
  LEFT JOIN public.user_accounts ru ON ru.id = r.rd_checked_by
  LEFT JOIN public.user_accounts au ON au.id = r.approved_by
 WHERE public.can_edit_plm();
REVOKE ALL ON public.software_release_history FROM PUBLIC, anon;
GRANT SELECT ON public.software_release_history TO authenticated;

CREATE OR REPLACE VIEW public.software_in_production AS
SELECT DISTINCT ON (r.part_id, r.ic_id) r.part_id, r.version, r.activated_at, r.approved_at, r.sha256, r.file_size,
       bv.version AS bom_version, r.file_path, r.file_name, r.ic_id, r.model_id
  FROM public.software_releases r
  LEFT JOIN public.item_versions bv ON bv.id = r.bom_version_id
 WHERE r.kind = 'BRAND' AND r.status = 'APPROVED' AND public.has_role()
 ORDER BY r.part_id, r.ic_id, r.activated_at DESC;
GRANT SELECT ON public.software_in_production TO authenticated;

CREATE OR REPLACE FUNCTION public.software_file_in_production(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM (
      SELECT DISTINCT ON (r.part_id, r.ic_id) r.file_path
      FROM software_releases r
      WHERE r.kind = 'BRAND' AND r.status = 'APPROVED'
      ORDER BY r.part_id, r.ic_id, r.activated_at DESC
    ) p WHERE p.file_path = p_name);
$$;

CREATE OR REPLACE VIEW public.software_release_notes AS
SELECT r.id, r.part_id, r.version, r.approved_at, r.activated_at, r.details, r.decision_note, r.status,
       bv.version AS bom_version, au.full_name AS approved_by_name,
       (r.status = 'APPROVED' AND r.activated_at = max(r.activated_at) FILTER (WHERE r.status = 'APPROVED') OVER (PARTITION BY r.part_id, r.ic_id)) AS in_production,
       i.ic_number
  FROM public.software_releases r
  LEFT JOIN public.item_versions bv ON bv.id = r.bom_version_id
  LEFT JOIN public.user_accounts au ON au.id = r.approved_by
  LEFT JOIN public.ics i ON i.id = r.ic_id
 WHERE r.kind = 'BRAND' AND r.approved_at IS NOT NULL AND public.has_role();

-- R&D's firmware field: the brand versions in production, with the IC when a brand has several.
CREATE OR REPLACE FUNCTION public.software_release_to_plm() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_prod uuid; v_list text;
BEGIN
  SELECT plm_product_id INTO v_prod FROM public.parts WHERE id = COALESCE(NEW.model_id, OLD.model_id);
  IF v_prod IS NULL THEN RETURN NULL; END IF;
  SELECT string_agg(x.brand || ' v' || x.version || CASE WHEN x.n > 1 AND x.ic_number IS NOT NULL THEN ' (' || x.ic_number || ')' ELSE '' END, ', ' ORDER BY x.brand, x.ic_number) INTO v_list
    FROM (SELECT s.brand, s.version, s.ic_number, count(*) OVER (PARTITION BY s.part_id) AS n
            FROM (SELECT DISTINCT ON (r.part_id, r.ic_id) r.part_id, p.brand, r.version, i.ic_number
                    FROM public.parts m JOIN public.parts p ON p.model_id = m.id
                    JOIN public.software_releases r ON r.part_id = p.id AND r.kind = 'BRAND' AND r.status = 'APPROVED'
                    LEFT JOIN public.ics i ON i.id = r.ic_id
                   WHERE m.plm_product_id = v_prod ORDER BY r.part_id, r.ic_id, r.activated_at DESC) s) x;
  UPDATE public.plm_products SET firmware_version = v_list WHERE id = v_prod AND firmware_version IS DISTINCT FROM v_list;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_software_release_to_plm ON public.software_releases;
CREATE TRIGGER trg_software_release_to_plm AFTER INSERT OR UPDATE OF status, activated_at, ic_id OR DELETE ON public.software_releases
  FOR EACH ROW EXECUTE FUNCTION public.software_release_to_plm();

-- "This software is for that IC": puts the IC on the product if it is not there and links every version without an IC.
CREATE OR REPLACE FUNCTION public.software_set_ic(p_model uuid, p_ic uuid) RETURNS integer
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE n integer;
BEGIN
  IF NOT public.can_edit_plm() THEN RAISE EXCEPTION 'R&D, Management or Admin choose the IC' USING ERRCODE = '42501'; END IF;
  IF (SELECT chipset_id FROM public.ics WHERE id = p_ic) IS NULL THEN RAISE EXCEPTION 'Choose the chipset family of this IC first'; END IF;
  INSERT INTO public.model_ics (model_id, ic_id, quantity) VALUES (p_model, p_ic, 1) ON CONFLICT (model_id, ic_id) DO NOTHING;
  UPDATE public.software_releases SET ic_id = p_ic WHERE model_id = p_model AND ic_id IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.software_set_ic(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.software_set_ic(uuid, uuid) TO authenticated, service_role;

-- 3. What is known today -----------------------------------------------------------------------------
INSERT INTO public.chipsets (name) VALUES ('MV Silicon'), ('AB') ON CONFLICT DO NOTHING;
INSERT INTO public.chipset_tools (chipset_id, tool_name)
SELECT c.id, x.tool FROM (VALUES ('MV Silicon', 'MV Assistant'), ('AB', 'Downloader')) x(family, tool) JOIN public.chipsets c ON c.name = x.family
ON CONFLICT DO NOTHING;
UPDATE public.ics SET chipset_id = (SELECT id FROM public.chipsets WHERE name = 'MV Silicon')
 WHERE chipset_id IS NULL AND manufacturer ~* '^mv\s*silicon$';
-- A product with one such IC: its software is for that one.
UPDATE public.software_releases r SET ic_id = x.ic_id
  FROM (SELECT m.model_id, (array_agg(i.id))[1] AS ic_id FROM public.model_ics m JOIN public.ics i ON i.id = m.ic_id
         WHERE i.chipset_id IS NOT NULL GROUP BY m.model_id HAVING count(*) = 1) x
 WHERE r.model_id = x.model_id AND r.ic_id IS NULL;
NOTIFY pgrst, 'reload schema';
