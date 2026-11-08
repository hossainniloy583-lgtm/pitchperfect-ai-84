-- Defense in depth for tables created before explicit grants were the rule.
-- No RLS policy is changed. For every public table that still carries the
-- default anon grant (or TRUNCATE/REFERENCES/TRIGGER for authenticated):
--   * anon and PUBLIC lose everything,
--   * authenticated loses TRUNCATE/REFERENCES/TRIGGER and any of
--     SELECT/INSERT/UPDATE/DELETE that no permissive policy allows,
--   * service_role keeps ALL.
-- Tables already locked down (explicit grants, column grants) are skipped so
-- their column-level privileges stay untouched.
DO $$
DECLARE
  t record;
  _cmd text;
  _allowed boolean;
BEGIN
  FOR t IN
    SELECT c.oid, c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND (
        has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_table_privilege('authenticated', c.oid, 'TRUNCATE,REFERENCES,TRIGGER')
      )
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon', t.relname);
    EXECUTE format('REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE public.%I FROM authenticated', t.relname);
    FOREACH _cmd IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
      SELECT EXISTS (
        SELECT 1
        FROM pg_policies p
        WHERE p.schemaname = 'public'
          AND p.tablename = t.relname
          AND p.permissive = 'PERMISSIVE'
          AND p.cmd IN (_cmd, 'ALL')
          AND p.roles && ARRAY['authenticated', 'public']::name[]
          AND coalesce(btrim(p.qual), '') <> 'false'
          AND coalesce(btrim(p.with_check), '') <> 'false'
      ) INTO _allowed;
      IF NOT _allowed THEN
        EXECUTE format('REVOKE %s ON TABLE public.%I FROM authenticated', _cmd, t.relname);
      END IF;
    END LOOP;
  END LOOP;

  FOR t IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t.relname);
  END LOOP;
END $$;

-- The public contact form posts with the publishable key (return=minimal, no read-back).
GRANT INSERT ON TABLE public.contact_messages TO anon;

-- Trigger functions are never called directly; firing a trigger does not check EXECUTE.
DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prorettype = 'trigger'::regtype
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;

-- has_role: no anonymous caller; signed-in access stays as it was.
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

-- chat_moderator is only called from inside other SECURITY DEFINER functions.
REVOKE EXECUTE ON FUNCTION public.chat_moderator(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.chat_moderator(uuid) TO service_role;

-- New objects created by migrations no longer start with anon access or
-- client TRUNCATE/REFERENCES/TRIGGER; each migration grants what it needs.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;