CREATE TABLE public.prospect_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  prospect_id uuid NOT NULL REFERENCES public.prospects(id) ON DELETE CASCADE,
  kind text NOT NULL,
  channel text,
  detail text,
  due_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.prospect_activities TO authenticated;
GRANT ALL ON public.prospect_activities TO service_role;
ALTER TABLE public.prospect_activities ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own prospect activities" ON public.prospect_activities FOR ALL TO authenticated USING (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.prospects p WHERE p.id = prospect_id AND p.user_id = auth.uid())) WITH CHECK (auth.uid() = user_id AND EXISTS (SELECT 1 FROM public.prospects p WHERE p.id = prospect_id AND p.user_id = auth.uid()));
CREATE INDEX prospect_activities_owner_due_idx ON public.prospect_activities(user_id, due_at) WHERE due_at IS NOT NULL;
CREATE INDEX prospect_activities_prospect_created_idx ON public.prospect_activities(prospect_id, created_at DESC);