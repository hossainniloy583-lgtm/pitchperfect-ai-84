CREATE TABLE public.prospect_bulk_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE,
  space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE,
  request_key text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('analyze','assign','tag','stage','move','delete')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','completed','failed','cancelled')),
  prospect_ids uuid[] NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  total integer NOT NULL CHECK (total BETWEEN 1 AND 500),
  processed integer NOT NULL DEFAULT 0 CHECK (processed >= 0),
  succeeded integer NOT NULL DEFAULT 0 CHECK (succeeded >= 0),
  failed integer NOT NULL DEFAULT 0 CHECK (failed >= 0),
  cancel_requested boolean NOT NULL DEFAULT false,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  claim_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE(user_id,request_key),
  CHECK ((org_id IS NULL) = (space_id IS NULL)),
  CHECK (cardinality(prospect_ids) = total)
);
REVOKE ALL ON public.prospect_bulk_jobs FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.prospect_bulk_jobs TO authenticated;
GRANT ALL ON public.prospect_bulk_jobs TO service_role;
ALTER TABLE public.prospect_bulk_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY prospect_bulk_jobs_personal_read ON public.prospect_bulk_jobs FOR SELECT TO authenticated USING (org_id IS NULL AND user_id=auth.uid());
CREATE POLICY prospect_bulk_jobs_client_read ON public.prospect_bulk_jobs FOR SELECT TO authenticated USING (org_id IS NOT NULL AND public.rover_scope_readable(org_id,space_id));
CREATE INDEX prospect_bulk_jobs_owner_created ON public.prospect_bulk_jobs(user_id,created_at DESC);
CREATE INDEX prospect_bulk_jobs_claim ON public.prospect_bulk_jobs(status,claim_expires_at,created_at);

CREATE OR REPLACE FUNCTION public.prospect_bulk_move_client(_actor uuid,_id uuid,_org uuid,_space uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.prospects; r text;
BEGIN
  IF _actor IS NULL OR _org IS NULL OR _space IS NULL THEN RAISE EXCEPTION 'Target client required' USING ERRCODE='22023'; END IF;
  SELECT role INTO r FROM public.members WHERE org_id=_org AND user_id=_actor;
  IF r IS NULL OR r NOT IN ('owner','admin','manager') OR NOT public.work_person_access(_org,_space,_actor,false) THEN RAISE EXCEPTION 'Client manager access required' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.spaces WHERE id=_space AND org_id=_org AND archived_at IS NULL AND (kind='client' OR is_house)) THEN RAISE EXCEPTION 'Active client required' USING ERRCODE='22023'; END IF;
  SELECT * INTO p FROM public.prospects WHERE id=_id AND user_id=_actor AND org_id IS NULL FOR UPDATE;
  IF p.id IS NULL THEN
    IF EXISTS(SELECT 1 FROM public.prospects WHERE id=_id AND user_id=_actor AND org_id=_org AND space_id=_space) THEN RETURN; END IF;
    RAISE EXCEPTION 'Personal prospect not found' USING ERRCODE='42501';
  END IF;
  IF EXISTS(SELECT 1 FROM public.agent_missions WHERE prospect_id=_id AND status IN ('running','planning')) THEN RAISE EXCEPTION 'Stop the running Team mission first' USING ERRCODE='55000'; END IF;
  PERFORM public.rover_move_set_scope(ARRAY[_id],_org,_space,NULL);
  INSERT INTO public.prospect_activities(user_id,prospect_id,kind,detail,org_id,space_id) VALUES(_actor,_id,'scope_moved','Moved from personal to a client account',_org,_space);
  INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(_org,_space,_actor,'1 prospect moved in');
END $$;
REVOKE ALL ON FUNCTION public.prospect_bulk_move_client(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prospect_bulk_move_client(uuid,uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.prospect_bulk_move_personal(_actor uuid,_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.prospects; r text;
BEGIN
  SELECT * INTO p FROM public.prospects WHERE id=_id FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'Prospect not found' USING ERRCODE='42501'; END IF;
  IF p.org_id IS NULL AND p.user_id=_actor THEN RETURN; END IF;
  SELECT role INTO r FROM public.members WHERE org_id=p.org_id AND user_id=_actor;
  IF p.org_id IS NULL OR r IS NULL OR r NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Only owners and admins can move prospects back' USING ERRCODE='42501'; END IF;
  IF EXISTS(SELECT 1 FROM public.agent_missions WHERE prospect_id=_id AND status IN ('running','planning')) THEN RAISE EXCEPTION 'Stop the running Team mission first' USING ERRCODE='55000'; END IF;
  PERFORM public.rover_move_set_scope(ARRAY[_id],NULL,NULL,p.user_id);
  INSERT INTO public.prospect_activities(user_id,prospect_id,kind,detail) VALUES(p.user_id,_id,'scope_moved','Moved from a client account back to personal');
  INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(p.org_id,p.space_id,_actor,'1 prospect moved back to its creator');
END $$;
REVOKE ALL ON FUNCTION public.prospect_bulk_move_personal(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.prospect_bulk_move_personal(uuid,uuid) TO service_role;