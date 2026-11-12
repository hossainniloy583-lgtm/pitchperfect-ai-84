CREATE TABLE public.client_service_targets(
 org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
 space_id uuid PRIMARY KEY REFERENCES public.spaces(id) ON DELETE CASCADE,
 reply_within_hours integer NOT NULL DEFAULT 24 CHECK(reply_within_hours BETWEEN 1 AND 720),
 report_cadence text NOT NULL DEFAULT 'month' CHECK(report_cadence IN ('week','month')),
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.client_service_targets FROM PUBLIC,anon,authenticated; GRANT SELECT ON public.client_service_targets TO authenticated; GRANT ALL ON public.client_service_targets TO service_role;
ALTER TABLE public.client_service_targets ENABLE ROW LEVEL SECURITY;
CREATE POLICY client_service_targets_read ON public.client_service_targets FOR SELECT TO authenticated USING(public.rover_scope_readable(org_id,space_id));
CREATE FUNCTION public.client_sla_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); o uuid:=(_data->>'orgId')::uuid; s uuid:=(_data->>'spaceId')::uuid;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _action<>'save' OR public.rover_scope_role(o,s) IS NULL OR public.workspace_role(o) NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Manager or admin required'; END IF;
 IF (_data->>'replyWithinHours')::integer NOT BETWEEN 1 AND 720 OR _data->>'reportCadence' NOT IN ('week','month') THEN RAISE EXCEPTION 'Invalid service target'; END IF;
 INSERT INTO public.client_service_targets(org_id,space_id,reply_within_hours,report_cadence,updated_by) VALUES(o,s,(_data->>'replyWithinHours')::integer,_data->>'reportCadence',u)
 ON CONFLICT(space_id) DO UPDATE SET reply_within_hours=excluded.reply_within_hours,report_cadence=excluded.report_cadence,updated_by=u,updated_at=now();
 INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'Client service targets changed'); RETURN jsonb_build_object('ok',true);
END $$;
REVOKE ALL ON FUNCTION public.client_sla_command(text,jsonb) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.client_sla_command(text,jsonb) TO authenticated,service_role;
CREATE FUNCTION public.agency_sla_cards(_org uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); r record; t public.client_service_targets; result jsonb:='[]'::jsonb; meetings integer; expected integer; overdue integer; last_report timestamptz; report_due boolean; reasons text[]; hours integer; cadence text;
BEGIN
 IF u IS NULL OR public.workspace_role(_org) IS NULL OR public.workspace_role(_org)='guest' THEN RETURN '[]'::jsonb; END IF;
 FOR r IN SELECT sp.id,sp.name,sp.target_meetings_per_month FROM public.spaces sp WHERE sp.org_id=_org AND sp.kind='client' AND sp.archived_at IS NULL AND public.rover_scope_readable(_org,sp.id) LOOP
  SELECT * INTO t FROM public.client_service_targets WHERE org_id=_org AND space_id=r.id; hours:=coalesce(t.reply_within_hours,24); cadence:=coalesce(t.report_cadence,'month');
  SELECT count(*) INTO meetings FROM public.prospect_activities WHERE org_id=_org AND space_id=r.id AND kind='meeting' AND created_at>=date_trunc('month',now());
  expected:=floor(coalesce(r.target_meetings_per_month,0)*extract(day from now())/extract(day from (date_trunc('month',now())+interval '1 month'-interval '1 day')))::integer;
  SELECT count(*) INTO overdue FROM public.prospect_activities a WHERE a.org_id=_org AND a.space_id=r.id AND a.kind IN ('reply','replied') AND a.created_at<now()-(hours||' hours')::interval AND NOT EXISTS(SELECT 1 FROM public.prospect_activities later WHERE later.org_id=_org AND later.space_id=r.id AND later.prospect_id=a.prospect_id AND later.kind='sent' AND later.created_at>a.created_at);
  SELECT max(shared_at) INTO last_report FROM public.client_reports WHERE org_id=_org AND space_id=r.id;
  report_due:=last_report IS NULL OR last_report<now()-(CASE WHEN cadence='week' THEN 7 ELSE 30 END||' days')::interval;
  reasons:='{}'::text[];
  IF coalesce(r.target_meetings_per_month,0)>0 AND meetings<expected THEN reasons:=reasons||format('%s/%s meetings this month; %s expected by now',meetings,r.target_meetings_per_month,expected); END IF;
  IF overdue>0 THEN reasons:=reasons||format('%s repl%s overdue (%s h target)',overdue,CASE WHEN overdue=1 THEN 'y' ELSE 'ies' END,hours); END IF;
  IF report_due THEN reasons:=reasons||format('%s report overdue',initcap(cadence)); END IF;
  result:=result||jsonb_build_object('spaceId',r.id,'clientName',r.name,'meetings',meetings,'meetingTarget',r.target_meetings_per_month,'expectedMeetings',expected,'overdueReplies',overdue,'replyWithinHours',hours,'reportCadence',cadence,'reportDue',report_due,'lastReportAt',last_report,'atRisk',cardinality(reasons)>0,'reasons',reasons);
 END LOOP; RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.agency_sla_cards(uuid) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION public.agency_sla_cards(uuid) TO authenticated,service_role;