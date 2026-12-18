-- Delete a customer complaint (Admin / Management only, decided by Ankit 17 Dec 2026).
-- A reason is required. The complaint's analysed parts go with it. The audit log keeps the
-- deleted rows (audit_state_transition) plus one line with who deleted it and why.
-- The receipt the unit came in on stays; a raised-inspection flag already raised from it stays
-- (the vendor fault was found) and is released by the QA head as usual.

CREATE OR REPLACE FUNCTION public.complaint_delete(p_id uuid, p_reason text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_no text; v_status text;
BEGIN
  IF NOT public.can_approve() THEN
    RAISE EXCEPTION 'Only Admin or Management can delete a complaint' USING ERRCODE = '42501';
  END IF;
  IF nullif(btrim(coalesce(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Say why the complaint is being deleted';
  END IF;
  SELECT complaint_number, status INTO v_no, v_status FROM public.customer_complaints WHERE id = p_id FOR UPDATE;
  IF v_no IS NULL THEN RAISE EXCEPTION 'That complaint no longer exists'; END IF;

  INSERT INTO public.audit_logs(table_name, record_id, action, from_status, new_values, actor_id)
  VALUES ('customer_complaints', p_id, 'DELETE_REASON', v_status,
          jsonb_build_object('complaint_number', v_no, 'reason', btrim(p_reason)), auth.uid());

  DELETE FROM public.customer_complaint_parts WHERE complaint_id = p_id;
  DELETE FROM public.customer_complaints WHERE id = p_id;
  RETURN v_no;
END $function$;

REVOKE ALL ON FUNCTION public.complaint_delete(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complaint_delete(uuid, text) TO authenticated;
