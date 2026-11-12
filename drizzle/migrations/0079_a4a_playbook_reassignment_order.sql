CREATE OR REPLACE FUNCTION public.agency_playbook_command(_action text,_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  u uuid:=auth.uid(); o uuid:=(_data->>'orgId')::uuid; s uuid:=NULLIF(_data->>'spaceId','')::uuid;
  pid uuid:=NULLIF(_data->>'playbookId','')::uuid; rid uuid:=NULLIF(_data->>'id','')::uuid;
  p public.agent_playbooks; new_id uuid;
BEGIN
  IF u IS NULL OR public.workspace_role(o) NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Only owners, admins and managers can manage client playbooks'; END IF;
  IF s IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.spaces WHERE id=s AND org_id=o AND kind='client' AND archived_at IS NULL) THEN RAISE EXCEPTION 'Choose an active client in this agency'; END IF;
  IF _action='assign' THEN
    IF s IS NULL THEN RAISE EXCEPTION 'Choose a client'; END IF;
    UPDATE public.agent_playbooks SET assigned_space_id=NULL,updated_at=now() WHERE org_id=o AND assigned_space_id=s;
    IF pid IS NOT NULL THEN
      UPDATE public.agent_playbooks SET assigned_space_id=s,updated_at=now() WHERE id=pid AND org_id=o AND NOT archived;
      IF NOT FOUND THEN RAISE EXCEPTION 'Playbook not found'; END IF;
    END IF;
    INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'Client playbook assignment changed');
    RETURN jsonb_build_object('ok',true);
  ELSIF _action='save' THEN
    IF jsonb_array_length(COALESCE(_data->'steps','[]'::jsonb)) NOT BETWEEN 1 AND 8 THEN RAISE EXCEPTION 'Add between 1 and 8 steps'; END IF;
    IF length(btrim(COALESCE(_data->>'name',''))) NOT BETWEEN 1 AND 60 OR length(COALESCE(_data->>'description',''))>300 OR length(COALESCE(_data->>'icp',''))>4000 OR length(COALESCE(_data->>'offerAngle',''))>2000 OR length(COALESCE(_data->>'tone',''))>500 THEN RAISE EXCEPTION 'Playbook field is too long'; END IF;
    IF s IS NOT NULL THEN UPDATE public.agent_playbooks SET assigned_space_id=NULL,updated_at=now() WHERE org_id=o AND assigned_space_id=s AND (rid IS NULL OR id<>rid); END IF;
    IF rid IS NOT NULL THEN
      SELECT * INTO p FROM public.agent_playbooks WHERE id=rid AND org_id=o FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Playbook not found'; END IF;
      INSERT INTO public.playbook_versions(user_id,playbook_id,version,name,description,steps,applies_to,icp,offer_angle,tone,banned_claims,channel_mix)
      VALUES(p.user_id,p.id,p.version,p.name,p.description,p.steps,p.applies_to,p.icp,p.offer_angle,p.tone,p.banned_claims,p.channel_mix) ON CONFLICT(playbook_id,version) DO NOTHING;
      UPDATE public.agent_playbooks SET assigned_space_id=s,name=btrim(_data->>'name'),description=COALESCE(_data->>'description',''),steps=_data->'steps',icp=COALESCE(_data->>'icp',''),offer_angle=COALESCE(_data->>'offerAngle',''),tone=COALESCE(_data->>'tone',''),banned_claims=COALESCE(ARRAY(SELECT jsonb_array_elements_text(_data->'bannedClaims')),'{}'),channel_mix=COALESCE(ARRAY(SELECT jsonb_array_elements_text(_data->'channelMix')),'{}'),version=version+1,updated_at=now() WHERE id=p.id;
      new_id:=p.id;
    ELSE
      INSERT INTO public.agent_playbooks(user_id,org_id,assigned_space_id,name,description,steps,icp,offer_angle,tone,banned_claims,channel_mix)
      VALUES(u,o,s,btrim(_data->>'name'),COALESCE(_data->>'description',''),_data->'steps',COALESCE(_data->>'icp',''),COALESCE(_data->>'offerAngle',''),COALESCE(_data->>'tone',''),COALESCE(ARRAY(SELECT jsonb_array_elements_text(_data->'bannedClaims')),'{}'),COALESCE(ARRAY(SELECT jsonb_array_elements_text(_data->'channelMix')),'{}')) RETURNING id INTO new_id;
    END IF;
    INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) SELECT o,s,u,'Client playbook saved' WHERE s IS NOT NULL;
    RETURN jsonb_build_object('id',new_id);
  ELSE RAISE EXCEPTION 'Unknown playbook action';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.agency_playbook_command(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.agency_playbook_command(text,jsonb) TO authenticated,service_role;