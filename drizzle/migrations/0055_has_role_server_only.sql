-- has_role is not referenced by any RLS or storage policy, any other database function, or caller-scoped app code
-- (checked pg_policies, pg_proc sources and pg_depend). Signed-in users could use it to probe another user's role,
-- so it is recreated server-only: owned by postgres, EXECUTE for service_role only.
DROP FUNCTION public.has_role(uuid, public.app_role);

-- Create it without the schema default that hands EXECUTE to signed-in users, then restore that default for other functions.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM authenticated;

CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO authenticated;

ALTER FUNCTION public.has_role(uuid, public.app_role) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO service_role;
COMMENT ON FUNCTION public.has_role(uuid, public.app_role) IS 'Server-only role check (service_role). Not for RLS policies or browser calls.';