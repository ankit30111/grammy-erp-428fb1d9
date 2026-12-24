-- Production plans are numbered like the purchase orders: GA/PL-2612-01 = company, plan, year and month, number.
-- The count starts at 01 every month, for each company on its own, and is kept in document_counters.
CREATE OR REPLACE FUNCTION public.number_production_plan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_company text; v_month text := to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYMM'); n integer;
BEGIN
  SELECT CASE WHEN p.code = 'GE' THEN 'GE' ELSE 'GA' END INTO v_company FROM public.plants p WHERE p.id = NEW.plant_id;
  INSERT INTO public.document_counters (doc_family, period_key, last_value) VALUES (coalesce(v_company, 'GA') || '/PL', v_month, 1)
  ON CONFLICT (doc_family, period_key) DO UPDATE SET last_value = public.document_counters.last_value + 1 RETURNING last_value INTO n;
  NEW.plan_number := coalesce(v_company, 'GA') || '/PL-' || v_month || '-' || lpad(n::text, 2, '0');
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.number_production_plan() FROM PUBLIC, anon, authenticated;
ALTER TABLE public.production_plans ALTER COLUMN plan_number DROP DEFAULT;
DROP TRIGGER IF EXISTS trg_number_production_plan ON public.production_plans;
CREATE TRIGGER trg_number_production_plan BEFORE INSERT ON public.production_plans FOR EACH ROW EXECUTE FUNCTION public.number_production_plan();
DROP SEQUENCE IF EXISTS public.production_plan_seq;
COMMENT ON COLUMN public.production_plans.plan_number IS 'GA/PL-2612-01: company, plan, year and month, number. Given by the database.';

-- The plans made until now (PLAN-001 and so on), in their order.
DO $$
DECLARE r record; v_new text; n integer;
BEGIN
  FOR r IN SELECT p.id, p.plan_number AS old, CASE WHEN pl.code = 'GE' THEN 'GE' ELSE 'GA' END AS company, to_char(p.created_at AT TIME ZONE 'Asia/Kolkata', 'YYMM') AS month
             FROM public.production_plans p JOIN public.plants pl ON pl.id = p.plant_id WHERE p.plan_number LIKE 'PLAN-%' ORDER BY p.plan_number LOOP
    INSERT INTO public.document_counters (doc_family, period_key, last_value) VALUES (r.company || '/PL', r.month, 1)
    ON CONFLICT (doc_family, period_key) DO UPDATE SET last_value = public.document_counters.last_value + 1 RETURNING last_value INTO n;
    v_new := r.company || '/PL-' || r.month || '-' || lpad(n::text, 2, '0');
    UPDATE public.production_plans SET plan_number = v_new WHERE id = r.id;
    UPDATE public.production_schedules SET notes = v_new WHERE production_plan_id = r.id AND notes = r.old;
  END LOOP;
END $$;
