REVOKE ALL ON public.verifications FROM anon, authenticated;
REVOKE ALL ON public.verification_findings FROM anon, authenticated;
GRANT SELECT ON public.verifications TO authenticated;
GRANT SELECT ON public.verification_findings TO authenticated;