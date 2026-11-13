-- P1 performance: these read-only functions already authenticate the caller and check either exact personal ownership
-- or rover_scope_readable once. SECURITY DEFINER avoids repeating the same org/space RLS helper for every row.
ALTER FUNCTION public.prospect_list_page(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz,text,text,uuid,integer) SECURITY DEFINER;
ALTER FUNCTION public.prospect_filter_counts(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz) SECURITY DEFINER;
REVOKE ALL ON FUNCTION public.prospect_list_page(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz,text,text,uuid,integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.prospect_filter_counts(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prospect_list_page(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz,text,text,uuid,integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.prospect_filter_counts(uuid,uuid,text,text,text,text,boolean,integer,integer,boolean,timestamptz,timestamptz) TO authenticated, service_role;
