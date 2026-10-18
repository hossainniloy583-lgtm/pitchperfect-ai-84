CREATE TABLE public.orgs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120), created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.orgs TO authenticated;
GRANT ALL ON public.orgs TO service_role;
ALTER TABLE public.orgs ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.members (
 org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE, user_id uuid NOT NULL, email text NOT NULL,
 role text NOT NULL CHECK (role IN ('owner','admin','manager','member','guest')), credit_limit_month integer CHECK (credit_limit_month >= 0), created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(org_id,user_id)
);
GRANT SELECT ON public.members TO authenticated;
GRANT ALL ON public.members TO service_role;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.spaces (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE, name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 120), kind text NOT NULL CHECK (kind IN ('team','client','shared')), created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(org_id,id)
);
GRANT SELECT ON public.spaces TO authenticated;
GRANT ALL ON public.spaces TO service_role;
ALTER TABLE public.spaces ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.space_members (
 org_id uuid NOT NULL, space_id uuid NOT NULL, user_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(space_id,user_id), FOREIGN KEY(org_id,space_id) REFERENCES public.spaces(org_id,id) ON DELETE CASCADE, FOREIGN KEY(org_id,user_id) REFERENCES public.members(org_id,user_id) ON DELETE CASCADE
);
GRANT SELECT ON public.space_members TO authenticated;
GRANT ALL ON public.space_members TO service_role;
ALTER TABLE public.space_members ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.invites (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE, email text NOT NULL, role text NOT NULL CHECK (role IN ('admin','manager','member','guest')), space_ids uuid[] NOT NULL, token text NOT NULL UNIQUE, expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'), created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), accepted_at timestamptz, revoked_at timestamptz,
 CHECK (cardinality(space_ids) > 0), CHECK (role <> 'guest' OR cardinality(space_ids) = 1)
);
GRANT SELECT (id,org_id,email,role,space_ids,expires_at,created_by,created_at,accepted_at,revoked_at) ON public.invites TO authenticated;
GRANT ALL ON public.invites TO service_role;
ALTER TABLE public.invites ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.space_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, space_id uuid NOT NULL, title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 300), status text NOT NULL DEFAULT 'todo' CHECK(status IN ('todo','in_progress','done')), due_date date, created_by uuid NOT NULL DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(org_id,space_id) REFERENCES public.spaces(org_id,id) ON DELETE CASCADE
);
GRANT SELECT,INSERT,UPDATE ON public.space_tasks TO authenticated;
GRANT ALL ON public.space_tasks TO service_role;
ALTER TABLE public.space_tasks ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.space_docs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, space_id uuid NOT NULL, title text NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 200), body text NOT NULL DEFAULT '' CHECK(length(body) <= 50000), created_by uuid NOT NULL DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(org_id,space_id) REFERENCES public.spaces(org_id,id) ON DELETE CASCADE
);
GRANT SELECT,INSERT,UPDATE ON public.space_docs TO authenticated;
GRANT ALL ON public.space_docs TO service_role;
ALTER TABLE public.space_docs ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.space_activity (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE, space_id uuid, actor_id uuid NOT NULL, detail text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(org_id,space_id) REFERENCES public.spaces(org_id,id) ON DELETE CASCADE
);
GRANT SELECT ON public.space_activity TO authenticated;
GRANT ALL ON public.space_activity TO service_role;
ALTER TABLE public.space_activity ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.workspace_role(_org uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT role FROM public.members WHERE org_id=_org AND user_id=auth.uid() $$;
REVOKE ALL ON FUNCTION public.workspace_role(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workspace_role(uuid) TO authenticated;
CREATE FUNCTION public.workspace_access(_org uuid,_space uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM public.members m JOIN public.spaces s ON s.org_id=m.org_id WHERE m.org_id=_org AND m.user_id=auth.uid() AND s.id=_space AND (m.role IN ('owner','admin') OR EXISTS(SELECT 1 FROM public.space_members sm WHERE sm.org_id=_org AND sm.space_id=_space AND sm.user_id=auth.uid())))
$$;
REVOKE ALL ON FUNCTION public.workspace_access(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.workspace_access(uuid,uuid) TO authenticated;
CREATE POLICY org_member_read ON public.orgs FOR SELECT TO authenticated USING(public.workspace_role(id) IS NOT NULL);
CREATE POLICY member_read ON public.members FOR SELECT TO authenticated USING(public.workspace_role(org_id) IS NOT NULL AND (public.workspace_role(org_id)<>'guest' OR user_id=auth.uid()));
CREATE POLICY space_read ON public.spaces FOR SELECT TO authenticated USING(public.workspace_access(org_id,id));
CREATE POLICY space_member_read ON public.space_members FOR SELECT TO authenticated USING(public.workspace_access(org_id,space_id));
CREATE POLICY invite_manager_read ON public.invites FOR SELECT TO authenticated USING(public.workspace_role(org_id) IN ('owner','admin') OR (public.workspace_role(org_id)='manager' AND created_by=auth.uid()));
CREATE POLICY task_read ON public.space_tasks FOR SELECT TO authenticated USING(public.workspace_access(org_id,space_id));
CREATE POLICY task_insert ON public.space_tasks FOR INSERT TO authenticated WITH CHECK(public.workspace_access(org_id,space_id) AND public.workspace_role(org_id) IN ('owner','admin','manager','member') AND created_by=auth.uid());
CREATE POLICY task_update ON public.space_tasks FOR UPDATE TO authenticated USING(public.workspace_access(org_id,space_id) AND public.workspace_role(org_id) IN ('owner','admin','manager','member')) WITH CHECK(public.workspace_access(org_id,space_id) AND public.workspace_role(org_id) IN ('owner','admin','manager','member'));
CREATE POLICY doc_read ON public.space_docs FOR SELECT TO authenticated USING(public.workspace_access(org_id,space_id));
CREATE POLICY doc_insert ON public.space_docs FOR INSERT TO authenticated WITH CHECK(public.workspace_access(org_id,space_id) AND public.workspace_role(org_id) IN ('owner','admin','manager','member') AND created_by=auth.uid());
CREATE POLICY doc_update ON public.space_docs FOR UPDATE TO authenticated USING(public.workspace_access(org_id,space_id) AND public.workspace_role(org_id) IN ('owner','admin','manager','member')) WITH CHECK(public.workspace_access(org_id,space_id) AND public.workspace_role(org_id) IN ('owner','admin','manager','member'));
CREATE POLICY activity_read ON public.space_activity FOR SELECT TO authenticated USING((space_id IS NOT NULL AND public.workspace_access(org_id,space_id)) OR (space_id IS NULL AND public.workspace_role(org_id) IN ('owner','admin')));
CREATE FUNCTION public.guard_guest_space() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r text; k text;
BEGIN
 PERFORM 1 FROM public.members WHERE org_id=NEW.org_id AND user_id=NEW.user_id FOR UPDATE;
 SELECT role INTO r FROM public.members WHERE org_id=NEW.org_id AND user_id=NEW.user_id;
 SELECT kind INTO k FROM public.spaces WHERE org_id=NEW.org_id AND id=NEW.space_id;
 IF r='guest' AND (k IS DISTINCT FROM 'client' OR EXISTS(SELECT 1 FROM public.space_members WHERE org_id=NEW.org_id AND user_id=NEW.user_id AND space_id<>NEW.space_id)) THEN RAISE EXCEPTION 'Guests may access exactly one client space'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guest_space_guard BEFORE INSERT OR UPDATE ON public.space_members FOR EACH ROW EXECUTE FUNCTION public.guard_guest_space();
CREATE FUNCTION public.guard_workspace_row() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$
BEGIN
 IF TG_OP='UPDATE' AND (NEW.org_id<>OLD.org_id OR NEW.space_id<>OLD.space_id OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at) THEN RAISE EXCEPTION 'Workspace ownership cannot change'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER task_scope_guard BEFORE UPDATE ON public.space_tasks FOR EACH ROW EXECUTE FUNCTION public.guard_workspace_row();
CREATE TRIGGER doc_scope_guard BEFORE UPDATE ON public.space_docs FOR EACH ROW EXECUTE FUNCTION public.guard_workspace_row();
CREATE FUNCTION public.log_workspace_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(NEW.org_id,NEW.space_id,auth.uid(),CASE WHEN TG_TABLE_NAME='space_tasks' THEN 'Task ' ELSE 'Document ' END || CASE WHEN TG_OP='INSERT' THEN 'created: ' ELSE 'updated: ' END || NEW.title);
 RETURN NEW;
END $$;
CREATE TRIGGER task_activity AFTER INSERT OR UPDATE ON public.space_tasks FOR EACH ROW EXECUTE FUNCTION public.log_workspace_change();
CREATE TRIGGER doc_activity AFTER INSERT OR UPDATE ON public.space_docs FOR EACH ROW EXECUTE FUNCTION public.log_workspace_change();
CREATE FUNCTION public.create_workspace_org(_name text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o uuid; s uuid; e text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT email INTO e FROM auth.users WHERE id=auth.uid();
 INSERT INTO public.orgs(name,created_by) VALUES(trim(_name),auth.uid()) RETURNING id INTO o;
 INSERT INTO public.members(org_id,user_id,email,role) VALUES(o,auth.uid(),e,'owner');
 INSERT INTO public.spaces(org_id,name,kind) VALUES(o,'Team','team') RETURNING id INTO s;
 INSERT INTO public.space_members(org_id,space_id,user_id) VALUES(o,s,auth.uid());
 INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,auth.uid(),'Organization created');
 RETURN o;
END $$;
REVOKE ALL ON FUNCTION public.create_workspace_org(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_workspace_org(text) TO authenticated;
CREATE FUNCTION public.create_workspace_space(_org uuid,_name text,_kind text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE s uuid;
BEGIN
 IF public.workspace_role(_org) NOT IN ('owner','admin') OR public.workspace_role(_org) IS NULL THEN RAISE EXCEPTION 'Only owners and admins may create spaces'; END IF;
 INSERT INTO public.spaces(org_id,name,kind) VALUES(_org,trim(_name),_kind) RETURNING id INTO s;
 INSERT INTO public.space_members(org_id,space_id,user_id) VALUES(_org,s,auth.uid());
 INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(_org,s,auth.uid(),'Space created');
 RETURN s;
END $$;
REVOKE ALL ON FUNCTION public.create_workspace_space(uuid,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_workspace_space(uuid,text,text) TO authenticated;
CREATE FUNCTION public.create_workspace_invite(_org uuid,_email text,_role text,_spaces uuid[],_token text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r text; s uuid; i uuid;
BEGIN
 r:=public.workspace_role(_org);
 IF r IS NULL OR r NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Invitation permission required'; END IF;
 IF _role NOT IN ('admin','manager','member','guest') OR (r='manager' AND _role NOT IN ('member','guest')) THEN RAISE EXCEPTION 'Role exceeds your permissions'; END IF;
 IF cardinality(_spaces) IS NULL OR cardinality(_spaces)<1 OR cardinality(_spaces)>50 THEN RAISE EXCEPTION 'Select at least one space'; END IF;
 IF _role='guest' AND cardinality(_spaces)<>1 THEN RAISE EXCEPTION 'Guests need one client space'; END IF;
 FOREACH s IN ARRAY _spaces LOOP
  IF NOT public.workspace_access(_org,s) THEN RAISE EXCEPTION 'Space access denied'; END IF;
  IF _role='guest' AND NOT EXISTS(SELECT 1 FROM public.spaces WHERE org_id=_org AND id=s AND kind='client') THEN RAISE EXCEPTION 'Guests need a client space'; END IF;
 END LOOP;
 IF length(_token)<>64 OR _token !~ '^[0-9a-f]+$' THEN RAISE EXCEPTION 'Invalid invitation token'; END IF;
 IF length(_email)>254 OR _email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Invalid email'; END IF;
 INSERT INTO public.invites(org_id,email,role,space_ids,token,created_by) VALUES(_org,lower(trim(_email)),_role,_spaces,_token,auth.uid()) RETURNING id INTO i;
 INSERT INTO public.space_activity(org_id,actor_id,detail) VALUES(_org,auth.uid(),'Invitation created');
 RETURN i;
END $$;
REVOKE ALL ON FUNCTION public.create_workspace_invite(uuid,text,text,uuid[],text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.create_workspace_invite(uuid,text,text,uuid[],text) TO authenticated;
CREATE FUNCTION public.accept_workspace_invite(_token text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE i public.invites; e text; confirmed timestamptz; s uuid; existing text; sender text;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT email,email_confirmed_at INTO e,confirmed FROM auth.users WHERE id=auth.uid();
 IF confirmed IS NULL THEN RAISE EXCEPTION 'Verify your email before joining'; END IF;
 SELECT * INTO i FROM public.invites WHERE token=_token FOR UPDATE;
 IF NOT FOUND OR i.revoked_at IS NOT NULL OR i.expires_at<=now() OR lower(e)<>i.email THEN RAISE EXCEPTION 'Invitation invalid, expired or for a different email'; END IF;
 IF i.accepted_at IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM public.members WHERE org_id=i.org_id AND user_id=auth.uid()) THEN RETURN i.org_id; END IF;
  RAISE EXCEPTION 'Invitation already used';
 END IF;
 SELECT role INTO sender FROM public.members WHERE org_id=i.org_id AND user_id=i.created_by;
 IF sender IS NULL OR sender NOT IN ('owner','admin','manager') OR (sender='manager' AND i.role NOT IN ('member','guest')) THEN RAISE EXCEPTION 'Inviter no longer authorized'; END IF;
 SELECT role INTO existing FROM public.members WHERE org_id=i.org_id AND user_id=auth.uid() FOR UPDATE;
 IF existing IS NOT NULL THEN RAISE EXCEPTION 'Already a member; ask an admin to change access'; END IF;
 INSERT INTO public.members(org_id,user_id,email,role) VALUES(i.org_id,auth.uid(),e,i.role);
 FOREACH s IN ARRAY i.space_ids LOOP
  IF NOT EXISTS(SELECT 1 FROM public.spaces WHERE org_id=i.org_id AND id=s) THEN RAISE EXCEPTION 'Invited space no longer exists'; END IF;
  IF sender='manager' AND NOT EXISTS(SELECT 1 FROM public.space_members WHERE org_id=i.org_id AND space_id=s AND user_id=i.created_by) THEN RAISE EXCEPTION 'Inviter no longer has space access'; END IF;
  INSERT INTO public.space_members(org_id,space_id,user_id) VALUES(i.org_id,s,auth.uid());
  INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(i.org_id,s,auth.uid(),'Member joined');
 END LOOP;
 UPDATE public.invites SET accepted_at=now() WHERE id=i.id;
 RETURN i.org_id;
END $$;
REVOKE ALL ON FUNCTION public.accept_workspace_invite(text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.accept_workspace_invite(text) TO authenticated;
CREATE FUNCTION public.revoke_workspace_invite(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE i public.invites;
BEGIN
 SELECT * INTO i FROM public.invites WHERE id=_id FOR UPDATE;
 IF NOT FOUND OR public.workspace_role(i.org_id) IS NULL OR (public.workspace_role(i.org_id) NOT IN ('owner','admin') AND NOT (public.workspace_role(i.org_id)='manager' AND i.created_by=auth.uid())) THEN RAISE EXCEPTION 'Permission denied'; END IF;
 UPDATE public.invites SET revoked_at=now() WHERE id=_id AND accepted_at IS NULL;
END $$;
REVOKE ALL ON FUNCTION public.revoke_workspace_invite(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.revoke_workspace_invite(uuid) TO authenticated;
COMMENT ON COLUMN public.invites.token IS 'SHA-256 digest only; raw join token is never stored';
COMMENT ON COLUMN public.members.credit_limit_month IS 'Optional member allowance for future org-funded actions; existing personal usage ledger remains unchanged';