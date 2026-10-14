CREATE TABLE public.offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  workspace_id uuid REFERENCES public.client_workspaces(id) ON DELETE CASCADE,
  lineage_id uuid NOT NULL DEFAULT gen_random_uuid(),
  version integer NOT NULL DEFAULT 1,
  is_current boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','confirmed','archived')),
  title text NOT NULL,
  fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  schema_version integer NOT NULL DEFAULT 1,
  template_id text,
  source_service_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (lineage_id, version)
);
CREATE INDEX offers_user_scope_idx ON public.offers (user_id, workspace_id) WHERE is_current;
GRANT SELECT ON public.offers TO authenticated;
GRANT ALL ON public.offers TO service_role;
ALTER TABLE public.offers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read own offers" ON public.offers FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE TRIGGER offers_updated BEFORE UPDATE ON public.offers FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
INSERT INTO public.offers (user_id, status, title, fields, source_service_id)
SELECT s.user_id, 'confirmed', s.service_name,
  jsonb_strip_nulls(jsonb_build_object('description', s.description, 'target_icp', s.ideal_customer, 'outcomes', s.problems_solved, 'price_range', s.typical_pricing, 'proof_url', s.proof)),
  s.id
FROM public.user_services s WHERE coalesce(trim(s.service_name), '') <> '';