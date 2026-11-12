ALTER POLICY snapshot_item_read ON public.client_share_items USING (public.rover_scope_readable(org_id,space_id) OR (public.portal_space_readable(org_id,space_id) AND EXISTS(SELECT 1 FROM public.client_share_requests r WHERE r.id=client_share_items.request_id AND r.org_id=client_share_items.org_id AND r.space_id=client_share_items.space_id AND r.shared_at IS NOT NULL)));
CREATE TABLE public.client_reports(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,created_by uuid NOT NULL,period_kind text NOT NULL CHECK(period_kind IN ('week','month')),period_start date NOT NULL,period_end date NOT NULL,snapshot jsonb NOT NULL,shared_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),notice_task_id uuid REFERENCES public.tasks(id) ON DELETE SET NULL,schedule_key text UNIQUE);
REVOKE ALL ON public.client_reports FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.client_reports TO authenticated; GRANT ALL ON public.client_reports TO service_role; ALTER TABLE public.client_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_report_read ON public.client_reports FOR SELECT TO authenticated USING(public.rover_scope_readable(org_id,space_id) OR (shared_at IS NOT NULL AND public.portal_space_readable(org_id,space_id)));
CREATE INDEX client_reports_scope_idx ON public.client_reports(org_id,space_id,created_at DESC);
CREATE TABLE public.client_report_schedules(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,space_id uuid NOT NULL UNIQUE REFERENCES public.spaces(id) ON DELETE CASCADE,created_by uuid NOT NULL,cadence text NOT NULL CHECK(cadence IN ('off','week','month')),timezone text NOT NULL DEFAULT 'UTC',next_due_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON public.client_report_schedules FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.client_report_schedules TO authenticated; GRANT ALL ON public.client_report_schedules TO service_role; ALTER TABLE public.client_report_schedules ENABLE ROW LEVEL SECURITY;
CREATE POLICY report_schedule_read ON public.client_report_schedules FOR SELECT TO authenticated USING(public.rover_scope_readable(org_id,space_id));
CREATE INDEX report_schedule_due_idx ON public.client_report_schedules(next_due_at) WHERE cadence<>'off';
CREATE TABLE public.report_links(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),report_id uuid NOT NULL REFERENCES public.client_reports(id) ON DELETE CASCADE,org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,token_hash text NOT NULL UNIQUE CHECK(length(token_hash)=64),expires_at timestamptz NOT NULL,revoked_at timestamptz,views bigint NOT NULL DEFAULT 0,created_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON public.report_links FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.report_links TO authenticated; GRANT ALL ON public.report_links TO service_role; ALTER TABLE public.report_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY report_link_staff_read ON public.report_links FOR SELECT TO authenticated USING(public.rover_scope_readable(org_id,space_id));
CREATE INDEX report_link_report_idx ON public.report_links(report_id);
CREATE FUNCTION public.client_report_build(_org uuid,_space uuid,_actor uuid,_kind text,_start date,_end date,_highlights text,_meetings boolean,_key text DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE rid uuid; snap jsonb; s public.spaces; researched bigint; contacted bigint; replies bigint; meetings bigint; pipeline numeric; meeting_list jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.members m WHERE m.org_id=_org AND m.user_id=_actor AND m.role IN ('owner','admin','manager','member') AND (m.role IN ('owner','admin') OR EXISTS(SELECT 1 FROM public.space_members sm WHERE sm.org_id=_org AND sm.space_id=_space AND sm.user_id=_actor))) THEN RAISE EXCEPTION 'Client staff required'; END IF;
 SELECT * INTO s FROM public.spaces WHERE id=_space AND org_id=_org AND kind='client' AND archived_at IS NULL; IF s.id IS NULL THEN RAISE EXCEPTION 'Active client required'; END IF;
 IF _kind NOT IN ('week','month') OR _end<=_start OR _end-_start>32 OR length(_highlights)>4000 THEN RAISE EXCEPTION 'Invalid report period'; END IF;
 SELECT count(*) INTO researched FROM public.analyses WHERE org_id=_org AND space_id=_space AND created_at>=_start AND created_at<_end;
 SELECT count(*) FILTER(WHERE kind='sent'),count(*) FILTER(WHERE kind IN ('reply','replied')),count(*) FILTER(WHERE kind='meeting') INTO contacted,replies,meetings FROM public.prospect_activities WHERE org_id=_org AND space_id=_space AND created_at>=_start AND created_at<_end;
 SELECT coalesce(sum(value),0) INTO pipeline FROM public.deals WHERE org_id=_org AND space_id=_space AND outcome='open';
 meeting_list:='[]'::jsonb; IF _meetings THEN SELECT coalesce(jsonb_agg(jsonb_build_object('company',p.business_name,'date',a.created_at::date) ORDER BY a.created_at),'[]'::jsonb) INTO meeting_list FROM public.prospect_activities a JOIN public.prospects p ON p.id=a.prospect_id AND p.org_id=a.org_id AND p.space_id=a.space_id WHERE a.org_id=_org AND a.space_id=_space AND a.kind='meeting' AND a.created_at>=_start AND a.created_at<_end; END IF;
 snap:=jsonb_build_object('clientName',s.name,'researched',researched,'contacted',contacted,'replies',replies,'meetings',meetings,'pipelineValue',pipeline,'target',s.target_meetings_per_month,'targetProgress',CASE WHEN s.target_meetings_per_month>0 THEN round(meetings*100.0/s.target_meetings_per_month,1) ELSE NULL END,'highlights',coalesce(_highlights,''),'meetingList',meeting_list);
 INSERT INTO public.client_reports(org_id,space_id,created_by,period_kind,period_start,period_end,snapshot,schedule_key) VALUES(_org,_space,_actor,_kind,_start,_end,snap,_key) ON CONFLICT(schedule_key) DO NOTHING RETURNING id INTO rid; RETURN rid;
END $$;
REVOKE ALL ON FUNCTION public.client_report_build(uuid,uuid,uuid,text,date,date,text,boolean,text) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.client_report_build(uuid,uuid,uuid,text,date,date,text,boolean,text) TO service_role;
CREATE FUNCTION public.client_report_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); o uuid; s uuid; rid uuid; r public.client_reports; tid uuid; lid uuid; sid uuid; recipient record; cadence text;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF NOT coalesce((public.consume_rate_limit(u::text,'report_write',30,60)->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Report rate limit exceeded'; END IF;
 IF _action IN ('create','schedule') THEN o:=(_data->>'orgId')::uuid; s:=(_data->>'spaceId')::uuid; ELSE SELECT * INTO r FROM public.client_reports WHERE id=(_data->>'reportId')::uuid FOR UPDATE; o:=r.org_id; s:=r.space_id; END IF;
 IF public.rover_scope_role(o,s) IS NULL OR NOT EXISTS(SELECT 1 FROM public.spaces WHERE id=s AND org_id=o AND kind='client' AND archived_at IS NULL) THEN RAISE EXCEPTION 'Active client staff required'; END IF;
 IF _action='create' THEN rid:=public.client_report_build(o,s,u,_data->>'periodKind',(_data->>'start')::date,(_data->>'end')::date,coalesce(_data->>'highlights',''),coalesce((_data->>'includeMeetings')::boolean,false)); RETURN jsonb_build_object('id',rid);
 ELSIF _action='schedule' THEN
 IF public.workspace_role(o) NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Manager or admin required'; END IF; cadence:=_data->>'cadence'; IF cadence NOT IN ('off','week','month') OR NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=_data->>'timezone') THEN RAISE EXCEPTION 'Invalid schedule'; END IF;
 INSERT INTO public.client_report_schedules(org_id,space_id,created_by,cadence,timezone,next_due_at) VALUES(o,s,u,cadence,_data->>'timezone',((date_trunc(CASE WHEN cadence='week' THEN 'week' ELSE 'month' END,now() AT TIME ZONE (_data->>'timezone'))+CASE WHEN cadence='week' THEN interval '1 week' ELSE interval '1 month' END+interval '8 hours') AT TIME ZONE (_data->>'timezone'))) ON CONFLICT(space_id) DO UPDATE SET cadence=excluded.cadence,timezone=excluded.timezone,created_by=excluded.created_by,next_due_at=excluded.next_due_at; RETURN '{}'::jsonb;
 ELSIF _action='share' THEN
 IF r.shared_at IS NOT NULL THEN RETURN jsonb_build_object('id',r.id); END IF;
 SELECT id INTO lid FROM public.task_lists WHERE space_id=s AND archived_at IS NULL ORDER BY created_at LIMIT 1; SELECT id INTO sid FROM public.task_statuses WHERE space_id=s AND category='todo' LIMIT 1;
 INSERT INTO public.tasks(org_id,space_id,list_id,status_id,title,created_by,client_visible) VALUES(o,s,lid,sid,'Client report available',u,true) RETURNING id INTO tid;
 UPDATE public.client_reports SET shared_at=now(),notice_task_id=tid WHERE id=r.id;
 FOR recipient IN SELECT m.user_id FROM public.members m JOIN public.space_members sm ON sm.org_id=m.org_id AND sm.user_id=m.user_id WHERE m.org_id=o AND sm.space_id=s AND m.role='guest' LOOP PERFORM public.inbox_notify(o,recipient.user_id,'task_status','task',tid,u,s,'client-report:'||r.id::text); END LOOP;
 INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'Client report shared'); RETURN jsonb_build_object('id',r.id);
 ELSE RAISE EXCEPTION 'Unknown report action'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.client_report_command(text,jsonb) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.client_report_command(text,jsonb) TO authenticated,service_role;
CREATE FUNCTION public.read_report_link(_hash text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE l public.report_links; r public.client_reports;
BEGIN
 SELECT * INTO l FROM public.report_links WHERE token_hash=_hash AND revoked_at IS NULL AND expires_at>now() FOR UPDATE; IF l.id IS NULL THEN RETURN NULL; END IF;
 IF NOT coalesce((public.consume_rate_limit(l.id::text,'public_report',60,60)->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Report view limit reached. Try again later.'; END IF;
 SELECT * INTO r FROM public.client_reports WHERE id=l.report_id AND shared_at IS NOT NULL AND org_id=l.org_id AND space_id=l.space_id; IF r.id IS NULL THEN RETURN NULL; END IF;
 UPDATE public.report_links SET views=views+1 WHERE id=l.id;
 RETURN jsonb_build_object('orgId',r.org_id,'spaceId',r.space_id,'start',r.period_start,'end',r.period_end,'periodKind',r.period_kind,'snapshot',jsonb_build_object('clientName',r.snapshot->>'clientName','researched',r.snapshot->'researched','contacted',r.snapshot->'contacted','replies',r.snapshot->'replies','meetings',r.snapshot->'meetings','pipelineValue',r.snapshot->'pipelineValue','target',r.snapshot->'target','targetProgress',r.snapshot->'targetProgress','highlights','','meetingList','[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.read_report_link(text) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.read_report_link(text) TO service_role;