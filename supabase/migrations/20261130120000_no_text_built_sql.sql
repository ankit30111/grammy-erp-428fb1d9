-- Functions that run with the owner's rights no longer build SQL as text where a fixed statement
-- does the same job. Behaviour is unchanged.
--   review_master            one fixed UPDATE per kind (parts / vendors / customers)
--   require_approved_master  one fixed SELECT per master table
--   audit_state_transition   reads the status column from the row itself, no statement at all
--   system_map               search path pinned to nothing (everything is named in full)
-- part_usage keeps its loop on purpose: it must follow every table that points to a part, including
-- tables added later, before delete_part / plm_product_delete may remove one. Its table and column
-- names come only from the database catalogue and the part id is passed as a value.

CREATE OR REPLACE FUNCTION public.review_master(p_kind text, p_id uuid, p_approve boolean, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_kind text := upper(p_kind);
        v_status text;
        v_reason text;
        v_n int;
BEGIN
  IF NOT public.can_approve() THEN
    RAISE EXCEPTION 'Only Management or Admin can approve' USING ERRCODE = '42501';
  END IF;
  IF v_kind NOT IN ('PART', 'VENDOR', 'CUSTOMER') OR v_kind IS NULL THEN RAISE EXCEPTION 'Unknown kind %', p_kind; END IF;
  IF NOT p_approve AND nullif(btrim(coalesce(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Say why it is rejected, so the person who raised it can fix it';
  END IF;
  v_status := CASE WHEN p_approve THEN 'APPROVED' ELSE 'REJECTED' END;
  v_reason := CASE WHEN p_approve THEN NULL ELSE btrim(p_reason) END;
  PERFORM set_config('app.approving', 'on', true);
  IF v_kind = 'PART' THEN
    UPDATE public.parts SET approval_status = v_status, reviewed_by = auth.uid(), reviewed_at = now(), rejection_reason = v_reason
     WHERE id = p_id AND approval_status = 'PENDING';
  ELSIF v_kind = 'VENDOR' THEN
    UPDATE public.vendors SET approval_status = v_status, reviewed_by = auth.uid(), reviewed_at = now(), rejection_reason = v_reason
     WHERE id = p_id AND approval_status = 'PENDING';
  ELSE
    UPDATE public.customers SET approval_status = v_status, reviewed_by = auth.uid(), reviewed_at = now(), rejection_reason = v_reason
     WHERE id = p_id AND approval_status = 'PENDING';
  END IF;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('app.approving', 'off', true);
  IF v_n = 0 THEN RAISE EXCEPTION 'That request is no longer waiting for approval'; END IF;
END $function$;

CREATE OR REPLACE FUNCTION public.require_approved_master()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id uuid := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
  v_status text; v_label text;
BEGIN
  IF v_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND (to_jsonb(OLD) ->> TG_ARGV[0])::uuid IS NOT DISTINCT FROM v_id THEN RETURN NEW; END IF;
  IF TG_ARGV[1] = 'parts' THEN
    SELECT approval_status, part_code INTO v_status, v_label FROM public.parts WHERE id = v_id;
  ELSIF TG_ARGV[1] = 'vendors' THEN
    SELECT approval_status, name INTO v_status, v_label FROM public.vendors WHERE id = v_id;
  ELSIF TG_ARGV[1] = 'customers' THEN
    SELECT approval_status, name INTO v_status, v_label FROM public.customers WHERE id = v_id;
  ELSE
    RAISE EXCEPTION 'require_approved_master: unknown master table %', TG_ARGV[1];
  END IF;
  IF v_status IS DISTINCT FROM 'APPROVED' THEN
    RAISE EXCEPTION '% is % approval and cannot be used yet',
      v_label, CASE v_status WHEN 'REJECTED' THEN 'rejected in' ELSE 'waiting for' END
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.audit_state_transition()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE col text := TG_ARGV[0]; old_s text; new_s text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    new_s := to_jsonb(NEW) ->> col;
    INSERT INTO public.audit_logs(table_name, record_id, action, to_status, new_values, actor_id)
    VALUES (TG_TABLE_NAME, NEW.id, 'INSERT', new_s, to_jsonb(NEW), auth.uid());
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    old_s := to_jsonb(OLD) ->> col;
    new_s := to_jsonb(NEW) ->> col;
    IF old_s IS DISTINCT FROM new_s THEN
      INSERT INTO public.audit_logs(table_name, record_id, action, from_status, to_status, old_values, new_values, actor_id)
      VALUES (TG_TABLE_NAME, NEW.id, 'STATUS_CHANGE', old_s, new_s, to_jsonb(OLD), to_jsonb(NEW), auth.uid());
    END IF;
    RETURN NEW;
  ELSE
    old_s := to_jsonb(OLD) ->> col;
    INSERT INTO public.audit_logs(table_name, record_id, action, from_status, old_values, actor_id)
    VALUES (TG_TABLE_NAME, OLD.id, 'DELETE', old_s, to_jsonb(OLD), auth.uid());
    RETURN OLD;
  END IF;
END; $function$;

ALTER FUNCTION public.system_map() SET search_path TO '';

COMMENT ON FUNCTION public.part_usage(uuid) IS
  'Where a part is still used, before it may be deleted. Follows every table that points to parts, read from the catalogue, so tables added later are covered too. Table and column names come only from the catalogue; the part id is passed as a value.';
