-- ICs used in each product (Ankit, 19 Dec 2026).
-- An IC is kept once in a library (number, manufacturer, category, datasheet uploaded by R&D) and
-- listed on the model (JA-006): every brand code of the model uses the same ICs, and a change to
-- the model's ICs applies to all of them. A product can use several ICs; an IC line can have
-- alternates ("use this if the main one is not available").

CREATE TABLE IF NOT EXISTS public.ic_categories (
  name text PRIMARY KEY CHECK (btrim(name) <> ''),
  sort int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.ic_categories(name, sort) VALUES
  ('Bluetooth (BT)', 10), ('DSP', 20), ('Audio amplifier', 30), ('MCU', 40),
  ('Power / charging', 50), ('Audio codec / ADC-DAC', 60), ('Other', 999)
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ic_number text NOT NULL CHECK (btrim(ic_number) <> ''),
  manufacturer text,
  category text NOT NULL REFERENCES public.ic_categories(name) ON UPDATE CASCADE,
  description text,
  datasheet_path text,
  datasheet_name text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ics_number_maker_uq ON public.ics (upper(btrim(ic_number)), upper(coalesce(btrim(manufacturer), '')));

CREATE TABLE IF NOT EXISTS public.model_ics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  model_id uuid NOT NULL REFERENCES public.parts(id) ON DELETE CASCADE,
  ic_id uuid NOT NULL REFERENCES public.ics(id),
  alternate_of uuid REFERENCES public.model_ics(id) ON DELETE CASCADE,
  function text,
  quantity int CHECK (quantity IS NULL OR quantity > 0),
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (model_id, ic_id)
);
CREATE INDEX IF NOT EXISTS model_ics_model_idx ON public.model_ics(model_id);
CREATE INDEX IF NOT EXISTS model_ics_ic_idx ON public.model_ics(ic_id);
COMMENT ON TABLE public.model_ics IS 'ICs used in a model (JA-006), shared by all its brand codes. alternate_of set = alternate for that main IC line.';

-- A line belongs to a model, an alternate sits under a main line of the same model, one level only.
CREATE OR REPLACE FUNCTION public.model_ics_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_src text; v_main record;
BEGIN
  SELECT source_type INTO v_src FROM public.parts WHERE id = NEW.model_id;
  IF v_src IS DISTINCT FROM 'MODEL' THEN RAISE EXCEPTION 'ICs are kept on the model (for example JA-006), not on a brand code'; END IF;
  IF NEW.alternate_of IS NOT NULL THEN
    SELECT model_id, alternate_of INTO v_main FROM public.model_ics WHERE id = NEW.alternate_of;
    IF v_main.model_id IS DISTINCT FROM NEW.model_id THEN RAISE EXCEPTION 'An alternate must be for an IC of the same model'; END IF;
    IF v_main.alternate_of IS NOT NULL THEN RAISE EXCEPTION 'Add the alternate to the main IC, not to another alternate'; END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_model_ics_guard ON public.model_ics;
CREATE TRIGGER trg_model_ics_guard BEFORE INSERT OR UPDATE ON public.model_ics FOR EACH ROW EXECUTE FUNCTION public.model_ics_guard();
DROP TRIGGER IF EXISTS trg_touch_updated_at ON public.ics;
CREATE TRIGGER trg_touch_updated_at BEFORE UPDATE ON public.ics FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Everyone signed in reads; R&D, Management and Admin write.
ALTER TABLE public.ic_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.model_ics ENABLE ROW LEVEL SECURITY;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['ic_categories','ics','model_ics'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_write', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.has_role())', t || '_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (public.can_edit_plm()) WITH CHECK (public.can_edit_plm())', t || '_write', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
  END LOOP;
END $$;

-- Datasheets: private bucket, read by anyone signed in, uploaded by R&D.
INSERT INTO storage.buckets (id, name, public) VALUES ('ic-datasheets', 'ic-datasheets', false) ON CONFLICT (id) DO NOTHING;
DROP POLICY IF EXISTS ic_datasheets_read ON storage.objects;
DROP POLICY IF EXISTS ic_datasheets_insert ON storage.objects;
DROP POLICY IF EXISTS ic_datasheets_delete ON storage.objects;
CREATE POLICY ic_datasheets_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'ic-datasheets' AND public.has_role());
CREATE POLICY ic_datasheets_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'ic-datasheets' AND public.can_edit_plm());
CREATE POLICY ic_datasheets_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'ic-datasheets' AND public.can_edit_plm());
