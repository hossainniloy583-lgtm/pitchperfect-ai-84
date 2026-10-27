REVOKE ALL ON public.verifier_ai_cache FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.verifier_ai_cache TO service_role;
REVOKE ALL ON public.proof_items, public.proof_attachments, public.verifier_rules, public.verifier_rulebooks, public.verifier_suggestions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.proof_items, public.proof_attachments, public.verifier_rules, public.verifier_rulebooks, public.verifier_suggestions TO authenticated;
GRANT ALL ON public.proof_items, public.proof_attachments, public.verifier_rules, public.verifier_rulebooks, public.verifier_suggestions TO service_role;