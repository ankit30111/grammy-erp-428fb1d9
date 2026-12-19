-- Complaint receipts can be corrected and deleted (Ankit, 19 Dec 2026).
-- Edit (Quality): customer, bill / DC reference, receipt date, purchase date, notes. The receipt's
-- complaints follow (customer, received date, purchase date). Products and quantities are not
-- edited here: each unit is its own complaint - delete the receipt and receive it again instead.
-- Delete (Admin / Management, reason required): the receipt, its complaints and their parts; the
-- audit log keeps the deleted rows plus who deleted it and why.

CREATE OR REPLACE FUNCTION public.complaint_receipt_update(p_id uuid, p_customer_id uuid, p_reference text,
  p_receipt_date date, p_purchase_date date, p_notes text)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_no text;
BEGIN
  IF NOT public.has_role('quality') THEN RAISE EXCEPTION 'Only Quality can change a complaint receipt' USING ERRCODE = '42501'; END IF;
  IF p_customer_id IS NULL THEN RAISE EXCEPTION 'Choose the customer'; END IF;
  IF p_receipt_date IS NULL THEN RAISE EXCEPTION 'Give the receipt date'; END IF;
  IF p_receipt_date > public.ist_today() THEN RAISE EXCEPTION 'The receipt date cannot be in the future'; END IF;
  IF p_purchase_date IS NOT NULL AND p_purchase_date > p_receipt_date THEN RAISE EXCEPTION 'The purchase date cannot be after the receipt date'; END IF;
  UPDATE public.complaint_receipts
     SET customer_id = p_customer_id, customer_reference = nullif(btrim(coalesce(p_reference, '')), ''),
         receipt_date = p_receipt_date, purchase_date = p_purchase_date, notes = nullif(btrim(coalesce(p_notes, '')), '')
   WHERE id = p_id
  RETURNING receipt_number INTO v_no;
  IF v_no IS NULL THEN RAISE EXCEPTION 'That receipt no longer exists'; END IF;
  UPDATE public.customer_complaints
     SET customer_id = p_customer_id, received_date = p_receipt_date, purchase_date = p_purchase_date
   WHERE receipt_id = p_id;
  RETURN v_no;
END $function$;

CREATE OR REPLACE FUNCTION public.complaint_receipt_delete(p_id uuid, p_reason text)
 RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_no text; v_n int;
BEGIN
  IF NOT public.can_approve() THEN RAISE EXCEPTION 'Only Admin or Management can delete a receipt' USING ERRCODE = '42501'; END IF;
  IF nullif(btrim(coalesce(p_reason, '')), '') IS NULL THEN RAISE EXCEPTION 'Say why the receipt is being deleted'; END IF;
  SELECT receipt_number INTO v_no FROM public.complaint_receipts WHERE id = p_id FOR UPDATE;
  IF v_no IS NULL THEN RAISE EXCEPTION 'That receipt no longer exists'; END IF;
  SELECT count(*) INTO v_n FROM public.customer_complaints WHERE receipt_id = p_id;
  INSERT INTO public.audit_logs(table_name, record_id, action, new_values, actor_id)
  VALUES ('complaint_receipts', p_id, 'DELETE_REASON',
          jsonb_build_object('receipt_number', v_no, 'complaints', v_n, 'reason', btrim(p_reason)), auth.uid());
  DELETE FROM public.customer_complaint_parts WHERE complaint_id IN (SELECT id FROM public.customer_complaints WHERE receipt_id = p_id);
  DELETE FROM public.customer_complaints WHERE receipt_id = p_id;
  DELETE FROM public.complaint_receipt_items WHERE receipt_id = p_id;
  DELETE FROM public.complaint_receipts WHERE id = p_id;
  RETURN v_no;
END $function$;

REVOKE ALL ON FUNCTION public.complaint_receipt_update(uuid, uuid, text, date, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complaint_receipt_delete(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complaint_receipt_update(uuid, uuid, text, date, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complaint_receipt_delete(uuid, text) TO authenticated;
