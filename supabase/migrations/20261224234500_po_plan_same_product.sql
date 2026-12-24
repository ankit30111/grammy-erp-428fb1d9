-- A customer's PO goes only to a plan of the same product.
CREATE OR REPLACE FUNCTION public.customer_po_plan_set(p_po uuid, p_part uuid, p_plan uuid, p_quantity numeric DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_plan public.production_plans%ROWTYPE; v_status text; v_ordered numeric; v_quantity numeric := p_quantity;
BEGIN
  IF NOT (public.has_role('planning') OR public.has_role('sales') OR public.has_role('purchase')) THEN
    RAISE EXCEPTION 'Only Planning, Sales or Purchase can link a customer PO to a plan' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_plan FROM public.production_plans WHERE id = p_plan;
  IF v_plan.id IS NULL OR public.in_plant(v_plan.plant_id) IS NOT TRUE THEN RAISE EXCEPTION 'Plan not found'; END IF;
  IF v_plan.status <> 'OPEN' THEN RAISE EXCEPTION '% is closed. Open it again to change its POs', v_plan.plan_number; END IF;
  IF p_quantity = 0 THEN
    DELETE FROM public.customer_po_plans WHERE customer_po_id = p_po AND part_id = p_part AND production_plan_id = p_plan;
    RETURN;
  END IF;
  IF p_part IS DISTINCT FROM v_plan.part_id THEN
    RAISE EXCEPTION '% builds %, so only a PO for that product can be linked to it', v_plan.plan_number, (SELECT part_code FROM public.parts WHERE id = v_plan.part_id);
  END IF;
  SELECT status INTO v_status FROM public.customer_pos WHERE id = p_po FOR UPDATE;
  IF v_status IS NULL THEN RAISE EXCEPTION 'That PO no longer exists'; END IF;
  IF v_status <> 'OPEN' THEN RAISE EXCEPTION 'This PO is %', lower(v_status); END IF;
  SELECT sum(quantity) INTO v_ordered FROM public.customer_po_lines WHERE customer_po_id = p_po AND part_id = p_part;
  IF v_ordered IS NULL THEN RAISE EXCEPTION 'This product is not on the PO'; END IF;
  IF v_quantity IS NULL THEN
    SELECT v_ordered - coalesce(sum(quantity), 0) INTO v_quantity FROM public.customer_po_plans
     WHERE customer_po_id = p_po AND part_id = p_part AND production_plan_id <> p_plan;
    IF v_quantity <= 0 THEN RAISE EXCEPTION 'All pieces of this product are already in a plan'; END IF;
  END IF;
  IF v_quantity < 0 THEN RAISE EXCEPTION 'Enter a quantity'; END IF;
  INSERT INTO public.customer_po_plans (customer_po_id, part_id, production_plan_id, quantity) VALUES (p_po, p_part, p_plan, v_quantity)
  ON CONFLICT (customer_po_id, part_id, production_plan_id) DO UPDATE SET quantity = EXCLUDED.quantity;
END $$;

-- The product of a plan cannot change under the POs linked to it.
CREATE OR REPLACE FUNCTION public.plan_keeps_its_product()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.customer_po_plans k WHERE k.production_plan_id = NEW.id AND k.part_id <> NEW.part_id) THEN
    RAISE EXCEPTION 'A customer PO is linked to %. Take it off the plan before changing the product', NEW.plan_number;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.plan_keeps_its_product() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_plan_keeps_its_product ON public.production_plans;
CREATE TRIGGER trg_plan_keeps_its_product BEFORE UPDATE OF part_id ON public.production_plans
  FOR EACH ROW WHEN (OLD.part_id IS DISTINCT FROM NEW.part_id) EXECUTE FUNCTION public.plan_keeps_its_product();
NOTIFY pgrst, 'reload schema';
