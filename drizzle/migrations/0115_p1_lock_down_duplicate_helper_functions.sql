REVOKE ALL ON FUNCTION public.prospect_domain_key(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prospect_name_city_key(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prospect_domain_key(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.prospect_name_city_key(text,text) TO service_role;