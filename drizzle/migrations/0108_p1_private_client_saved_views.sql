ALTER TABLE public.prospect_saved_views ADD COLUMN shared boolean NOT NULL DEFAULT false;
UPDATE public.prospect_saved_views SET shared = true WHERE org_id IS NOT NULL;
DROP POLICY prospect_saved_views_client_read ON public.prospect_saved_views;
CREATE POLICY prospect_saved_views_client_read ON public.prospect_saved_views FOR SELECT TO authenticated USING (org_id IS NOT NULL AND public.rover_scope_readable(org_id,space_id) AND (shared OR user_id = auth.uid()));
DROP INDEX public.prospect_saved_views_client_name_uq;
CREATE UNIQUE INDEX prospect_saved_views_client_shared_name_uq ON public.prospect_saved_views (org_id,space_id,lower(name)) WHERE org_id IS NOT NULL AND shared;
CREATE UNIQUE INDEX prospect_saved_views_client_private_name_uq ON public.prospect_saved_views (org_id,space_id,user_id,lower(name)) WHERE org_id IS NOT NULL AND NOT shared;
