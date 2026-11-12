ALTER TABLE public.org_settings
  ADD COLUMN require_staff_2fa boolean NOT NULL DEFAULT false,
  ADD COLUMN require_guest_2fa boolean NOT NULL DEFAULT false;

CREATE FUNCTION public.org_mfa_required(_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT coalesce((
    SELECT CASE WHEN m.role='guest' THEN s.require_guest_2fa ELSE s.require_staff_2fa END
    FROM public.members m
    LEFT JOIN public.org_settings s ON s.org_id=m.org_id
    WHERE m.org_id=_org AND m.user_id=auth.uid()
  ),false)
$$;
REVOKE ALL ON FUNCTION public.org_mfa_required(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.org_mfa_required(uuid) TO authenticated,service_role;

CREATE FUNCTION public.org_mfa_satisfied(_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT auth.uid() IS NULL OR NOT public.org_mfa_required(_org)
    OR coalesce(auth.jwt()->>'aal','aal1')='aal2'
$$;
REVOKE ALL ON FUNCTION public.org_mfa_satisfied(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.org_mfa_satisfied(uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.workspace_role(_org uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT CASE WHEN public.org_mfa_satisfied(_org) THEN (
    SELECT role FROM public.members WHERE org_id=_org AND user_id=auth.uid()
  ) END
$$;

CREATE OR REPLACE FUNCTION public.workspace_access(_org uuid,_space uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT public.org_mfa_satisfied(_org) AND EXISTS(
   SELECT 1 FROM public.members m JOIN public.spaces s ON s.org_id=m.org_id
   WHERE m.org_id=_org AND m.user_id=auth.uid() AND s.id=_space
     AND (m.role IN ('owner','admin') OR EXISTS(
       SELECT 1 FROM public.space_members sm WHERE sm.org_id=_org AND sm.space_id=_space AND sm.user_id=auth.uid()
     ))
 )
$$;

CREATE OR REPLACE FUNCTION public.work_person_access(_org uuid,_space uuid,_user uuid,_allow_guest boolean DEFAULT true)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT public.org_mfa_satisfied(_org) AND EXISTS(
    SELECT 1 FROM public.members m JOIN public.spaces s ON s.org_id=m.org_id
    WHERE m.org_id=_org AND s.id=_space AND m.user_id=_user
      AND (_allow_guest OR m.role<>'guest')
      AND (m.role IN ('owner','admin') OR EXISTS(
        SELECT 1 FROM public.space_members sm WHERE sm.org_id=_org AND sm.space_id=_space AND sm.user_id=_user
      ))
      AND (m.role<>'guest' OR public.chat_guest_space(_org,_space,_user))
  )
$$;

CREATE FUNCTION public.org_security_command(_action text,_data jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  u uuid:=auth.uid();
  o uuid:=(_data->>'orgId')::uuid;
  r text;
  s public.org_settings;
BEGIN
  IF u IS NULL OR o IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  SELECT role INTO r FROM public.members WHERE org_id=o AND user_id=u;
  IF r IS NULL THEN RAISE EXCEPTION 'Workspace access required'; END IF;
  SELECT * INTO s FROM public.org_settings WHERE org_id=o;
  IF _action='status' THEN
    RETURN jsonb_build_object(
      'orgId',o,'role',r,
      'requireStaff2fa',coalesce(s.require_staff_2fa,false),
      'requireGuest2fa',coalesce(s.require_guest_2fa,false),
      'required',public.org_mfa_required(o),
      'aal2',coalesce(auth.jwt()->>'aal','aal1')='aal2'
    );
  ELSIF _action='mfa' THEN
    IF r NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Owner or admin required'; END IF;
    IF (coalesce((_data->>'requireStaff2fa')::boolean,false) OR coalesce((_data->>'requireGuest2fa')::boolean,false))
      AND coalesce(auth.jwt()->>'aal','aal1')<>'aal2' THEN
      RAISE EXCEPTION 'Enable and verify two-factor authentication before requiring it for your organization';
    END IF;
    INSERT INTO public.org_settings(org_id,require_staff_2fa,require_guest_2fa,updated_by,updated_at)
    VALUES(o,coalesce((_data->>'requireStaff2fa')::boolean,false),coalesce((_data->>'requireGuest2fa')::boolean,false),u,now())
    ON CONFLICT(org_id) DO UPDATE SET
      require_staff_2fa=excluded.require_staff_2fa,
      require_guest_2fa=excluded.require_guest_2fa,
      updated_by=u,updated_at=now();
    RETURN jsonb_build_object('ok',true);
  END IF;
  RAISE EXCEPTION 'Unknown security action';
END $$;
REVOKE ALL ON FUNCTION public.org_security_command(text,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.org_security_command(text,jsonb) TO authenticated,service_role;