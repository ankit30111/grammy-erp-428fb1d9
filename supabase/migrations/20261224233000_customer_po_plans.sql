-- A customer's PO linked to the production plan that builds it, and a plan closed at the quantity really made.
-- Nothing existing is removed: plans and POs keep working without any link.

-- 1. Links --------------------------------------------------------------------------------------
-- By PO and product, not by PO line: saving a PO writes its lines again.
CREATE TABLE IF NOT EXISTS public.customer_po_plans (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_po_id     uuid NOT NULL REFERENCES public.customer_pos(id) ON DELETE CASCADE,
  part_id            uuid NOT NULL REFERENCES public.parts(id),
  production_plan_id uuid NOT NULL REFERENCES public.production_plans(id) ON DELETE CASCADE,
  quantity           numeric NOT NULL CHECK (quantity > 0),
  created_by         uuid DEFAULT auth.uid(),
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_po_id, part_id, production_plan_id)
);
CREATE INDEX IF NOT EXISTS customer_po_plans_plan_idx ON public.customer_po_plans (production_plan_id);
COMMENT ON TABLE public.customer_po_plans IS 'Which production plan builds a product of a customer''s PO, and how many pieces of it.';
ALTER TABLE public.customer_po_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS customer_po_plans_read ON public.customer_po_plans;
CREATE POLICY customer_po_plans_read ON public.customer_po_plans FOR SELECT TO authenticated USING (public.has_role(NULL));
-- customer_po_save() takes a link away with its product.
DROP POLICY IF EXISTS customer_po_plans_remove ON public.customer_po_plans;
CREATE POLICY customer_po_plans_remove ON public.customer_po_plans FOR DELETE TO authenticated USING (public.has_role('planning') OR public.has_role('sales'));
REVOKE ALL ON public.customer_po_plans FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.customer_po_plans TO authenticated;
GRANT ALL ON public.customer_po_plans TO service_role;

-- 2. What a closed plan and a closed PO remember --------------------------------------------------
ALTER TABLE public.production_plans ADD COLUMN IF NOT EXISTS closed_quantity numeric CHECK (closed_quantity >= 0);
ALTER TABLE public.production_plans ADD COLUMN IF NOT EXISTS closed_at timestamptz;
COMMENT ON COLUMN public.production_plans.closed_quantity IS 'How many were really made when the plan was closed. May be more or less than planned.';
ALTER TABLE public.customer_pos ADD COLUMN IF NOT EXISTS closed_plan_id uuid REFERENCES public.production_plans(id) ON DELETE SET NULL;
COMMENT ON COLUMN public.customer_pos.closed_plan_id IS 'The plan this PO was closed with. Opening the plan again opens the PO too.';
ALTER TABLE public.customer_pos DROP CONSTRAINT IF EXISTS customer_pos_status_check;
ALTER TABLE public.customer_pos ADD CONSTRAINT customer_pos_status_check CHECK (status IN ('OPEN', 'CLOSED', 'CANCELLED'));

-- 3. Link, unlink ---------------------------------------------------------------------------------
-- p_quantity 0 takes the link away. Without a quantity: what no other plan builds yet.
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
REVOKE ALL ON FUNCTION public.customer_po_plan_set(uuid, uuid, uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_po_plan_set(uuid, uuid, uuid, numeric) TO authenticated, service_role;

-- 4. Close a plan at what was made, with the POs that are finished with it; open it again ---------
CREATE OR REPLACE FUNCTION public.plan_close(p_plan uuid, p_quantity numeric, p_pos uuid[] DEFAULT '{}')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_plan public.production_plans%ROWTYPE;
BEGIN
  IF NOT (public.has_role('planning') OR public.has_role('purchase')) THEN RAISE EXCEPTION 'Only Planning or Purchase can close a plan' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_plan FROM public.production_plans WHERE id = p_plan FOR UPDATE;
  IF v_plan.id IS NULL OR public.in_plant(v_plan.plant_id) IS NOT TRUE THEN RAISE EXCEPTION 'Plan not found'; END IF;
  IF v_plan.status <> 'OPEN' THEN RAISE EXCEPTION '% is already closed', v_plan.plan_number; END IF;
  IF p_quantity IS NULL OR p_quantity < 0 THEN RAISE EXCEPTION 'Enter how many were made'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(coalesce(p_pos, '{}')) x(id) WHERE NOT EXISTS (SELECT 1 FROM public.customer_po_plans k WHERE k.customer_po_id = x.id AND k.production_plan_id = p_plan)) THEN
    RAISE EXCEPTION 'Only a PO linked to this plan can be closed with it';
  END IF;
  UPDATE public.production_plans SET status = 'CLOSED', closed_quantity = p_quantity, closed_at = now() WHERE id = p_plan;
  UPDATE public.customer_pos SET status = 'CLOSED', closed_plan_id = p_plan WHERE id = ANY (p_pos) AND status = 'OPEN';
END $$;
CREATE OR REPLACE FUNCTION public.plan_reopen(p_plan uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_plan public.production_plans%ROWTYPE;
BEGIN
  IF NOT (public.has_role('planning') OR public.has_role('purchase')) THEN RAISE EXCEPTION 'Only Planning or Purchase can open a plan again' USING ERRCODE = '42501'; END IF;
  SELECT * INTO v_plan FROM public.production_plans WHERE id = p_plan FOR UPDATE;
  IF v_plan.id IS NULL OR public.in_plant(v_plan.plant_id) IS NOT TRUE THEN RAISE EXCEPTION 'Plan not found'; END IF;
  UPDATE public.production_plans SET status = 'OPEN', closed_quantity = NULL, closed_at = NULL WHERE id = p_plan;
  UPDATE public.customer_pos SET status = 'OPEN', closed_plan_id = NULL WHERE closed_plan_id = p_plan AND status = 'CLOSED';
END $$;
REVOKE ALL ON FUNCTION public.plan_close(uuid, numeric, uuid[]), public.plan_reopen(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.plan_close(uuid, numeric, uuid[]), public.plan_reopen(uuid) TO authenticated, service_role;

-- 5. Two rules that exist, each with one small change ----------------------------------------------
CREATE OR REPLACE FUNCTION public.customer_po_save(p_id uuid, p_customer uuid, p_number text, p_date date, p_notes text, p_lines jsonb, p_file text DEFAULT NULL, p_gstin text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE v_id uuid := p_id; v_n int;
BEGIN
  IF NOT (public.has_role('planning') OR public.has_role('sales')) THEN
    RAISE EXCEPTION 'Only Planning or Sales can log a customer PO' USING ERRCODE = '42501';
  END IF;
  IF p_customer IS NULL THEN RAISE EXCEPTION 'Choose the customer'; END IF;
  IF nullif(btrim(coalesce(p_number, '')), '') IS NULL THEN RAISE EXCEPTION 'Enter the PO number'; END IF;
  IF EXISTS (SELECT 1 FROM public.customer_pos c WHERE c.customer_id = p_customer AND upper(c.po_number) = upper(btrim(p_number)) AND c.id IS DISTINCT FROM p_id) THEN
    RAISE EXCEPTION 'PO % of this customer is already logged', btrim(p_number);
  END IF;
  SELECT count(*) INTO v_n FROM jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x WHERE coalesce((x->>'quantity')::numeric, 0) > 0;
  IF v_n = 0 THEN RAISE EXCEPTION 'Add at least one product with a quantity'; END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.customer_pos (customer_id, po_number, po_date, notes, file_path, sender_gstin)
    VALUES (p_customer, btrim(p_number), coalesce(p_date, public.ist_today()), nullif(btrim(coalesce(p_notes, '')), ''), nullif(p_file, ''), nullif(p_gstin, '')) RETURNING id INTO v_id;
  ELSE
    UPDATE public.customer_pos SET customer_id = p_customer, po_number = btrim(p_number), po_date = coalesce(p_date, po_date), notes = nullif(btrim(coalesce(p_notes, '')), ''),
           file_path = coalesce(nullif(p_file, ''), file_path), sender_gstin = coalesce(nullif(p_gstin, ''), sender_gstin) WHERE id = v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'That PO no longer exists'; END IF;
    DELETE FROM public.customer_po_lines WHERE customer_po_id = v_id;
  END IF;
  INSERT INTO public.customer_po_lines (customer_po_id, part_id, quantity, due_on, customer_item)
  SELECT v_id, (x->>'part_id')::uuid, (x->>'quantity')::numeric, (x->>'due_on')::date, nullif(left(btrim(coalesce(x->>'customer_item', '')), 300), '')
    FROM jsonb_array_elements(p_lines) x WHERE coalesce((x->>'quantity')::numeric, 0) > 0;
  -- A product taken off the PO is no longer planned for it.
  DELETE FROM public.customer_po_plans k WHERE k.customer_po_id = v_id AND NOT EXISTS (SELECT 1 FROM public.customer_po_lines l WHERE l.customer_po_id = v_id AND l.part_id = k.part_id);
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.schedule_plan(
  p_plan uuid, p_quantity numeric, p_date date, p_line_id uuid DEFAULT NULL, p_subassemblies jsonb DEFAULT '[]'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE pl public.production_plans%ROWTYPE; v_sched uuid; v_order public.production_orders%ROWTYPE; v_subs jsonb;
BEGIN
  SELECT * INTO pl FROM public.production_plans WHERE id = p_plan FOR UPDATE;
  IF pl.id IS NULL THEN RAISE EXCEPTION 'Plan not found'; END IF;
  IF pl.status <> 'OPEN' THEN RAISE EXCEPTION '% is closed', pl.plan_number; END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 THEN RAISE EXCEPTION 'Quantity must be more than zero'; END IF;
  -- A plan is a target, not a limit: more or fewer pieces than planned may be built.
  INSERT INTO public.production_schedules (plant_id, production_plan_id, part_id, production_line_id, scheduled_date, quantity, status, notes, created_by)
  VALUES (pl.plant_id, pl.id, pl.part_id, p_line_id, p_date, p_quantity, 'PLANNED', pl.plan_number, auth.uid())
  RETURNING id INTO v_sched;
  INSERT INTO public.production_orders (plant_id, production_schedule_id, production_plan_id, part_id, quantity, planned_date, voucher_number, status, created_by)
  VALUES (pl.plant_id, v_sched, pl.id, pl.part_id, p_quantity, p_date, '', 'PLANNED', auth.uid())
  RETURNING * INTO v_order;
  v_subs := public.issue_child_vouchers(pl.plant_id, pl.part_id, v_order.id, p_date, p_subassemblies);
  -- The packs built for this voucher belong to the same plan.
  UPDATE public.production_orders SET production_plan_id = pl.id WHERE id IN (SELECT (x->>'order_id')::uuid FROM jsonb_array_elements(v_subs) x);
  UPDATE public.production_schedules SET production_plan_id = pl.id WHERE id IN (SELECT (x->>'schedule_id')::uuid FROM jsonb_array_elements(v_subs) x);
  RETURN jsonb_build_object('schedule_id', v_sched, 'order_id', v_order.id, 'voucher_number', v_order.voucher_number, 'subassemblies', v_subs);
END $$;

-- 6. For questions ---------------------------------------------------------------------------------
CREATE OR REPLACE VIEW ask.plans WITH (security_invoker = true) AS
  SELECT l.plan_number, p.part_code AS product_code, btrim(p.name) AS product, l.quantity, l.needed_on, l.container_number, l.received_on AS container_received_on, initcap(l.status) AS status,
         l.closed_quantity AS made_when_closed,
         (SELECT string_agg(DISTINCT o.po_number, ', ') FROM public.customer_po_plans k JOIN public.customer_pos o ON o.id = k.customer_po_id WHERE k.production_plan_id = l.id) AS customer_pos
    FROM public.production_plans l JOIN public.parts p ON p.id = l.part_id;
NOTIFY pgrst, 'reload schema';
