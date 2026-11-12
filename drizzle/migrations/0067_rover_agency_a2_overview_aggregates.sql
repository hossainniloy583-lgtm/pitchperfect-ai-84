CREATE OR REPLACE FUNCTION public.agency_overview(_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE
  _role text; _owner uuid; _period record; _client record; _staff record;
  _clients jsonb:='[]'::jsonb; _workload jsonb:='[]'::jsonb; _credits jsonb;
  _researched integer; _researched_last integer; _contacted integer; _contacted_last integer;
  _replies integer; _replies_last integer; _meetings integer; _meetings_last integer;
  _pipeline numeric; _last_activity timestamptz; _old_approvals integer;
  _pool jsonb; _tasks integer; _approvals integer; _drafts integer;
BEGIN
  SELECT role INTO _role FROM public.members WHERE org_id=_org AND user_id=auth.uid();
  IF _role IS NULL OR _role='guest' THEN RETURN jsonb_build_object('role',null,'clients','[]'::jsonb,'workload','[]'::jsonb); END IF;
  SELECT created_by INTO _owner FROM public.orgs WHERE id=_org;
  SELECT date_trunc('month',now()) AS month_start,(date_trunc('month',now())-interval '1 month') AS last_start,
    extract(day FROM now())::integer AS day,extract(day FROM (date_trunc('month',now())+interval '1 month'-interval '1 day'))::integer AS days INTO _period;
  SELECT jsonb_build_object('ownerId',_owner,'analyses',coalesce(up.analyses_used,0),'reveals',coalesce(up.lead_reveals_used,0),'outreach',coalesce(up.outreach_used,0)) INTO _pool
    FROM public.usage_periods up WHERE up.user_id=_owner AND up.billing_period=to_char(now(),'YYYY-MM');
  _pool:=coalesce(_pool,jsonb_build_object('ownerId',_owner,'analyses',0,'reveals',0,'outreach',0));

  FOR _client IN SELECT s.* FROM public.spaces s WHERE s.org_id=_org AND s.kind='client' AND s.archived_at IS NULL AND public.rover_scope_readable(s.org_id,s.id) LOOP
    SELECT count(*) FILTER(WHERE a.created_at>=_period.month_start),count(*) FILTER(WHERE a.created_at>=_period.last_start AND a.created_at<_period.month_start)
      INTO _researched,_researched_last FROM public.analyses a WHERE a.org_id=_org AND a.space_id=_client.id;
    SELECT
      count(*) FILTER(WHERE a.kind='sent' AND a.created_at>=_period.month_start),count(*) FILTER(WHERE a.kind='sent' AND a.created_at>=_period.last_start AND a.created_at<_period.month_start),
      count(*) FILTER(WHERE a.kind IN ('reply','replied') AND a.created_at>=_period.month_start),count(*) FILTER(WHERE a.kind IN ('reply','replied') AND a.created_at>=_period.last_start AND a.created_at<_period.month_start),
      count(*) FILTER(WHERE a.kind='meeting' AND a.created_at>=_period.month_start),count(*) FILTER(WHERE a.kind='meeting' AND a.created_at>=_period.last_start AND a.created_at<_period.month_start),
      max(a.created_at) INTO _contacted,_contacted_last,_replies,_replies_last,_meetings,_meetings_last,_last_activity
      FROM public.prospect_activities a WHERE a.org_id=_org AND a.space_id=_client.id;
    SELECT coalesce(sum(d.value),0),greatest(max(d.updated_at),_last_activity) INTO _pipeline,_last_activity FROM public.deals d WHERE d.org_id=_org AND d.space_id=_client.id AND d.outcome='open';
    SELECT greatest(max(p.updated_at),_last_activity) INTO _last_activity FROM public.prospects p WHERE p.org_id=_org AND p.space_id=_client.id;
    SELECT count(*) INTO _old_approvals FROM public.agent_action_approvals aa JOIN public.agent_missions m ON m.id=aa.mission_id
      WHERE m.org_id=_org AND m.space_id=_client.id AND aa.status='pending' AND aa.created_at<now()-interval '48 hours';
    SELECT coalesce(jsonb_agg(jsonb_build_object('kind',x.kind,'used',coalesce(l.used,0),'limit',ca.monthly_limit) ORDER BY x.kind),'[]'::jsonb) INTO _credits
      FROM (VALUES('analysis'),('lead_reveal'),('outreach')) AS x(kind)
      LEFT JOIN public.client_allowances ca ON ca.org_id=_org AND ca.space_id=_client.id AND ca.kind=x.kind
      LEFT JOIN LATERAL(SELECT sum(ul.quantity)::integer AS used FROM public.usage_ledger ul WHERE ul.org_id=_org AND ul.space_id=_client.id AND ul.kind=x.kind AND ul.billing_period=to_char(now(),'YYYY-MM') AND ul.status='succeeded') l ON true;
    _clients:=_clients||jsonb_build_object('orgId',_org,'spaceId',_client.id,'name',_client.name,'target',_client.target_meetings_per_month,
      'researched',_researched,'researchedLast',_researched_last,'contacted',_contacted,'contactedLast',_contacted_last,
      'replies',_replies,'repliesLast',_replies_last,'meetings',_meetings,'meetingsLast',_meetings_last,
      'pipelineValue',_pipeline,'credits',_credits,'lastActivity',_last_activity,'oldApprovals',_old_approvals);
  END LOOP;

  FOR _staff IN
    WITH accessible AS(SELECT s.id FROM public.spaces s WHERE s.org_id=_org AND s.kind='client' AND s.archived_at IS NULL AND public.rover_scope_readable(s.org_id,s.id)),
    people AS(
      SELECT sm.user_id FROM public.space_members sm JOIN accessible a ON a.id=sm.space_id
      UNION SELECT ta.user_id FROM public.task_assignees ta JOIN public.tasks t ON t.id=ta.task_id JOIN accessible a ON a.id=t.space_id
      UNION SELECT aa.user_id FROM public.agent_action_approvals aa JOIN public.agent_missions m ON m.id=aa.mission_id JOIN accessible a ON a.id=m.space_id
      UNION SELECT ar.user_id FROM public.agent_artifacts ar JOIN accessible a ON a.id=ar.space_id)
    SELECT p.user_id,coalesce(wp.display_name,'Staff '||left(p.user_id::text,8)) AS name,m.role FROM people p
      JOIN public.members m ON m.org_id=_org AND m.user_id=p.user_id AND m.role<>'guest'
      LEFT JOIN public.workspace_profiles wp ON wp.user_id=p.user_id
  LOOP
    SELECT count(*) INTO _tasks FROM public.task_assignees ta JOIN public.tasks t ON t.id=ta.task_id JOIN public.spaces s ON s.id=t.space_id
      WHERE ta.user_id=_staff.user_id AND t.org_id=_org AND s.kind='client' AND public.rover_scope_readable(t.org_id,t.space_id) AND t.completed_at IS NULL AND t.archived_at IS NULL;
    SELECT count(*) INTO _approvals FROM public.agent_action_approvals aa JOIN public.agent_missions m ON m.id=aa.mission_id
      WHERE aa.user_id=_staff.user_id AND m.org_id=_org AND aa.status='pending' AND public.rover_scope_readable(m.org_id,m.space_id);
    SELECT count(*) INTO _drafts FROM public.agent_artifacts ar WHERE ar.user_id=_staff.user_id AND ar.org_id=_org AND ar.status='pending' AND public.rover_scope_readable(ar.org_id,ar.space_id);
    _workload:=_workload||jsonb_build_object('userId',_staff.user_id,'name',_staff.name,'role',_staff.role,'openTasks',_tasks,'pendingApprovals',_approvals,'drafts',_drafts);
  END LOOP;
  RETURN jsonb_build_object('role',_role,'period',to_char(now(),'YYYY-MM'),'day',_period.day,'daysInMonth',_period.days,'pool',_pool,'clients',_clients,'workload',_workload);
END $$;
REVOKE ALL ON FUNCTION public.agency_overview(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.agency_overview(uuid) TO authenticated,service_role;
