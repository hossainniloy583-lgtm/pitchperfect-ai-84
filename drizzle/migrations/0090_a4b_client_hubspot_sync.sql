CREATE TABLE public.hubspot_connections(
 org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
 space_id uuid PRIMARY KEY REFERENCES public.spaces(id) ON DELETE CASCADE,
 portal_id text,
 portal_label text,
 status text NOT NULL DEFAULT 'disconnected' CHECK(status IN ('connected','disconnected','error')),
 sync_enabled boolean NOT NULL DEFAULT false,
 connected_by uuid,
 lease_expires_at timestamptz,
 last_scheduled_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.hubspot_connections FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.hubspot_connections TO authenticated; GRANT ALL ON public.hubspot_connections TO service_role;
ALTER TABLE public.hubspot_connections ENABLE ROW LEVEL SECURITY;
CREATE POLICY hubspot_connections_read ON public.hubspot_connections FOR SELECT TO authenticated USING(public.rover_scope_readable(org_id,space_id));
CREATE TABLE public.hubspot_credentials(
 org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
 space_id uuid PRIMARY KEY REFERENCES public.spaces(id) ON DELETE CASCADE,
 access_token text NOT NULL,
 refresh_token text NOT NULL,
 expires_at timestamptz NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.hubspot_credentials FROM PUBLIC,anon,authenticated; GRANT ALL ON public.hubspot_credentials TO service_role;
ALTER TABLE public.hubspot_credentials ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.hubspot_oauth_states(
 state_hash text PRIMARY KEY,
 org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
 space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
 user_id uuid NOT NULL,
 expires_at timestamptz NOT NULL,
 used_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.hubspot_oauth_states FROM PUBLIC,anon,authenticated; GRANT ALL ON public.hubspot_oauth_states TO service_role;
ALTER TABLE public.hubspot_oauth_states ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.hubspot_sync_mappings(
 org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
 space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
 outcome text NOT NULL,
 hubspot_stage text NOT NULL,
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(space_id,outcome)
);
REVOKE ALL ON public.hubspot_sync_mappings FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.hubspot_sync_mappings TO authenticated; GRANT ALL ON public.hubspot_sync_mappings TO service_role;
ALTER TABLE public.hubspot_sync_mappings ENABLE ROW LEVEL SECURITY;
CREATE POLICY hubspot_sync_mappings_read ON public.hubspot_sync_mappings FOR SELECT TO authenticated USING(public.rover_scope_readable(org_id,space_id));
CREATE TABLE public.hubspot_external_ids(
 org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
 space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
 entity_kind text NOT NULL CHECK(entity_kind IN ('company','contact','deal')),
 local_id uuid NOT NULL,
 external_id text NOT NULL,
 payload_hash text NOT NULL,
 synced_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(space_id,entity_kind,local_id),
 UNIQUE(space_id,entity_kind,external_id)
);
REVOKE ALL ON public.hubspot_external_ids FROM PUBLIC,anon,authenticated; GRANT ALL ON public.hubspot_external_ids TO service_role;
ALTER TABLE public.hubspot_external_ids ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.hubspot_sync_logs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
 space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
 trigger_kind text NOT NULL CHECK(trigger_kind IN ('manual','scheduled')),
 status text NOT NULL DEFAULT 'running' CHECK(status IN ('running','success','with_errors','error')),
 company_count integer NOT NULL DEFAULT 0,
 contact_count integer NOT NULL DEFAULT 0,
 deal_count integer NOT NULL DEFAULT 0,
 error_count integer NOT NULL DEFAULT 0,
 errors text[] NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz
);
REVOKE ALL ON public.hubspot_sync_logs FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.hubspot_sync_logs TO authenticated; GRANT ALL ON public.hubspot_sync_logs TO service_role;
ALTER TABLE public.hubspot_sync_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY hubspot_sync_logs_read ON public.hubspot_sync_logs FOR SELECT TO authenticated USING(public.rover_scope_readable(org_id,space_id));
CREATE INDEX hubspot_sync_logs_scope_idx ON public.hubspot_sync_logs(org_id,space_id,created_at DESC);

CREATE FUNCTION public.hubspot_client_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
 u uuid:=auth.uid(); o uuid:=(_data->>'orgId')::uuid; s uuid:=(_data->>'spaceId')::uuid;
 c public.hubspot_connections; run uuid;
BEGIN
 IF _action='start_scheduled' THEN
   IF u IS NOT NULL THEN RAISE EXCEPTION 'Scheduled sync is service-only'; END IF;
 ELSE
   IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
   IF public.rover_scope_role(o,s) IS NULL OR public.workspace_role(o) NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Manager or admin required'; END IF;
 END IF;
 IF _action='settings' THEN
   UPDATE public.hubspot_connections SET sync_enabled=coalesce((_data->>'enabled')::boolean,false),updated_at=now() WHERE org_id=o AND space_id=s AND status='connected';
   IF NOT FOUND THEN RAISE EXCEPTION 'Connect HubSpot first'; END IF;
   INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'HubSpot sync setting changed'); RETURN jsonb_build_object('ok',true);
 ELSIF _action='mapping' THEN
   IF length(btrim(coalesce(_data->>'outcome',''))) NOT BETWEEN 1 AND 60 OR length(btrim(coalesce(_data->>'stage',''))) NOT BETWEEN 1 AND 128 THEN RAISE EXCEPTION 'Invalid stage mapping'; END IF;
   INSERT INTO public.hubspot_sync_mappings(org_id,space_id,outcome,hubspot_stage,updated_by) VALUES(o,s,btrim(_data->>'outcome'),btrim(_data->>'stage'),u)
   ON CONFLICT(space_id,outcome) DO UPDATE SET hubspot_stage=excluded.hubspot_stage,updated_by=u,updated_at=now();
   INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'HubSpot deal stage mapping changed'); RETURN jsonb_build_object('ok',true);
 ELSIF _action='disconnect' THEN
   UPDATE public.hubspot_connections SET status='disconnected',sync_enabled=false,lease_expires_at=NULL,updated_at=now() WHERE org_id=o AND space_id=s;
   INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'HubSpot disconnected'); RETURN jsonb_build_object('ok',true);
 ELSIF _action IN ('start','start_scheduled') THEN
   SELECT * INTO c FROM public.hubspot_connections WHERE space_id=s AND (_action='start_scheduled' OR org_id=o) FOR UPDATE;
   IF c.space_id IS NULL OR c.status<>'connected' OR NOT c.sync_enabled THEN RAISE EXCEPTION 'HubSpot sync is not enabled'; END IF;
   IF c.lease_expires_at>now() THEN RAISE EXCEPTION 'HubSpot sync is already running'; END IF;
   IF _action='start_scheduled' AND c.last_scheduled_at>=date_trunc('day',now()) THEN RETURN NULL; END IF;
   INSERT INTO public.hubspot_sync_logs(org_id,space_id,trigger_kind) VALUES(c.org_id,s,CASE WHEN _action='start' THEN 'manual' ELSE 'scheduled' END) RETURNING id INTO run;
   UPDATE public.hubspot_connections SET lease_expires_at=now()+interval '10 minutes',last_scheduled_at=CASE WHEN _action='start_scheduled' THEN now() ELSE last_scheduled_at END,updated_at=now() WHERE space_id=s;
   RETURN jsonb_build_object('id',run,'orgId',c.org_id,'spaceId',s);
 END IF;
 RAISE EXCEPTION 'Unknown HubSpot action';
END $$;
REVOKE ALL ON FUNCTION public.hubspot_client_command(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.hubspot_client_command(text,jsonb) TO authenticated,service_role;