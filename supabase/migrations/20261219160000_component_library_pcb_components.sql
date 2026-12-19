-- Component library and PCB component lists (Ankit, 19 Dec 2026).
-- PCBs (E-, EE- codes) are bought from subcontractors; for quality, each PCB records the
-- components on it - type, part number, value/rating, make, quantity, positions, datasheet,
-- approved alternate makes. Components are kept once in a shared library (the IC library,
-- widened to every component type) so each shows the PCBs and products it is used in.
-- The model-level "ICs used" list stays as it is (Ankit: keep both).

-- 1. Component types: the IC categories plus passive / discrete types.
ALTER TABLE public.ic_categories ADD COLUMN IF NOT EXISTS is_ic boolean NOT NULL DEFAULT false;
UPDATE public.ic_categories SET is_ic = true
 WHERE name IN ('Bluetooth (BT)', 'DSP', 'Audio amplifier', 'MCU', 'Power / charging', 'Audio codec / ADC-DAC');
UPDATE public.ic_categories SET name = 'Other IC', is_ic = true, sort = 90 WHERE name = 'Other';
INSERT INTO public.ic_categories(name, sort, is_ic) VALUES
  ('Capacitor - electrolytic', 110, false), ('Capacitor - ceramic / film', 120, false), ('Resistor', 130, false),
  ('Inductor / coil', 140, false), ('Diode / LED', 150, false), ('Transistor / MOSFET', 160, false),
  ('Crystal / oscillator', 170, false), ('Connector', 180, false), ('Fuse / protection', 190, false),
  ('Switch / relay', 200, false), ('Other component', 999, false)
ON CONFLICT (name) DO NOTHING;
COMMENT ON TABLE public.ic_categories IS 'Component types. is_ic marks the types offered for a model''s "ICs used" list.';

-- 2. The library row gets a value / rating (1000uF 25V, 10k 1% 0603…).
ALTER TABLE public.ics ADD COLUMN IF NOT EXISTS value_rating text;
COMMENT ON TABLE public.ics IS 'Component library: ICs and other components, entered once (part number, make, type, value, datasheet).';
COMMENT ON COLUMN public.ics.ic_number IS 'Manufacturer part number';
COMMENT ON COLUMN public.ics.manufacturer IS 'Make / brand';
DROP INDEX IF EXISTS public.ics_number_maker_uq;
CREATE UNIQUE INDEX IF NOT EXISTS ics_number_maker_uq ON public.ics (upper(btrim(ic_number)), upper(coalesce(btrim(manufacturer), '')), upper(coalesce(btrim(value_rating), '')));

-- 3. Components on each PCB.
CREATE TABLE IF NOT EXISTS public.pcb_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pcb_part_id uuid NOT NULL REFERENCES public.parts(id) ON DELETE CASCADE,
  component_id uuid NOT NULL REFERENCES public.ics(id),
  alternate_of uuid REFERENCES public.pcb_components(id) ON DELETE CASCADE,
  quantity int CHECK (quantity IS NULL OR quantity > 0),
  positions text,
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (pcb_part_id, component_id)
);
CREATE INDEX IF NOT EXISTS pcb_components_pcb_idx ON public.pcb_components(pcb_part_id);
CREATE INDEX IF NOT EXISTS pcb_components_component_idx ON public.pcb_components(component_id);
COMMENT ON TABLE public.pcb_components IS 'Components on a bought PCB (E-, EE- codes). positions = reference designators (C1, C5…). alternate_of set = approved alternate make for that line.';

CREATE OR REPLACE FUNCTION public.pcb_components_guard() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE v_cat text; v_main record;
BEGIN
  SELECT category INTO v_cat FROM public.parts WHERE id = NEW.pcb_part_id;
  IF v_cat IS NULL OR v_cat NOT IN ('E', 'EE') THEN
    RAISE EXCEPTION 'Component lists are kept on PCBs (E- and EE- codes)';
  END IF;
  IF NEW.alternate_of IS NOT NULL THEN
    SELECT pcb_part_id, alternate_of INTO v_main FROM public.pcb_components WHERE id = NEW.alternate_of;
    IF v_main.pcb_part_id IS DISTINCT FROM NEW.pcb_part_id THEN RAISE EXCEPTION 'An alternate must be for a component of the same PCB'; END IF;
    IF v_main.alternate_of IS NOT NULL THEN RAISE EXCEPTION 'Add the alternate to the main component, not to another alternate'; END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_pcb_components_guard ON public.pcb_components;
CREATE TRIGGER trg_pcb_components_guard BEFORE INSERT OR UPDATE ON public.pcb_components FOR EACH ROW EXECUTE FUNCTION public.pcb_components_guard();

ALTER TABLE public.pcb_components ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS pcb_components_read ON public.pcb_components;
DROP POLICY IF EXISTS pcb_components_write ON public.pcb_components;
CREATE POLICY pcb_components_read ON public.pcb_components FOR SELECT TO authenticated USING (public.has_role());
CREATE POLICY pcb_components_write ON public.pcb_components FOR ALL TO authenticated USING (public.can_edit_plm()) WITH CHECK (public.can_edit_plm());
REVOKE ALL ON public.pcb_components FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pcb_components TO authenticated;
