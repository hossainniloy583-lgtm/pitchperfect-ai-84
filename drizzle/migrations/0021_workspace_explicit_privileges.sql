REVOKE ALL ON public.orgs,public.members,public.spaces,public.space_members,public.invites,public.space_tasks,public.space_docs,public.space_activity FROM anon,authenticated;
GRANT SELECT ON public.orgs,public.members,public.spaces,public.space_members,public.space_activity TO authenticated;
GRANT SELECT,INSERT,UPDATE ON public.space_tasks,public.space_docs TO authenticated;
GRANT SELECT(id,org_id,email,role,space_ids,expires_at,created_by,created_at,accepted_at,revoked_at) ON public.invites TO authenticated;
GRANT ALL ON public.orgs,public.members,public.spaces,public.space_members,public.invites,public.space_tasks,public.space_docs,public.space_activity TO service_role;