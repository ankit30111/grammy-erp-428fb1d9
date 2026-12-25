-- A plan may be made before its product has a parts list. The screens have to say so, not "nothing to order".
-- Read as a column of parts: select("part_code, has_parts_list").
CREATE OR REPLACE FUNCTION public.has_parts_list(p public.parts)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.bom b WHERE b.parent_part_id = p.id AND b.is_active)
$$;
COMMENT ON FUNCTION public.has_parts_list(public.parts) IS 'Whether the part has a bill of materials with at least one active line.';
REVOKE ALL ON FUNCTION public.has_parts_list(public.parts) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_parts_list(public.parts) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
