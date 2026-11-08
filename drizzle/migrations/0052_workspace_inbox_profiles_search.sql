-- Phase 3b: Inbox notifications, workspace profiles and search support.
-- Notifications never store message, comment or doc bodies: only kind, subject ids and actor.
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.notifications(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL,
 user_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('mention','dm','thread_reply','task_assigned','task_due','task_comment','task_status','doc_mention','doc_shared')),
 subject_type text NOT NULL CHECK(subject_type IN ('message','task','task_comment','doc')),
 subject_id uuid NOT NULL,
 actor_id uuid,
 space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE,
 dedupe_key text NOT NULL CHECK(length(dedupe_key)<=200),
 created_at timestamptz NOT NULL DEFAULT now(),
 read_at timestamptz,
 archived_at timestamptz,
 UNIQUE(user_id,dedupe_key),
 FOREIGN KEY(org_id,user_id) REFERENCES public.members(org_id,user_id) ON DELETE CASCADE);
REVOKE ALL ON public.notifications FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS notifications_inbox ON public.notifications(user_id,org_id,created_at DESC,id DESC) WHERE archived_at IS NULL;
CREATE INDEX IF NOT EXISTS notifications_unread ON public.notifications(user_id,org_id) WHERE read_at IS NULL AND archived_at IS NULL;

CREATE TABLE IF NOT EXISTS public.notification_settings(
 user_id uuid PRIMARY KEY,
 muted_kinds text[] NOT NULL DEFAULT '{}' CHECK(muted_kinds <@ ARRAY['mention','dm','thread_reply','task_assigned','task_due','task_comment','task_status','doc_mention','doc_shared']::text[]),
 quiet_start smallint CHECK(quiet_start BETWEEN 0 AND 1439),
 quiet_end smallint CHECK(quiet_end BETWEEN 0 AND 1439),
 email_digest boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK((quiet_start IS NULL)=(quiet_end IS NULL)));
REVOKE ALL ON public.notification_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.notification_settings TO authenticated;
GRANT ALL ON public.notification_settings TO service_role;
ALTER TABLE public.notification_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.workspace_profiles(
 user_id uuid PRIMARY KEY,
 display_name text CHECK(display_name IS NULL OR length(display_name) BETWEEN 1 AND 80),
 title text CHECK(title IS NULL OR length(title)<=80),
 timezone text NOT NULL DEFAULT 'UTC' CHECK(length(timezone) BETWEEN 1 AND 64),
 status_emoji text CHECK(status_emoji IS NULL OR length(status_emoji) BETWEEN 1 AND 16),
 status_text text CHECK(status_text IS NULL OR length(status_text)<=100),
 status_expires_at timestamptz,
 avatar_path text CHECK(avatar_path IS NULL OR avatar_path=user_id::text||'/avatar'),
 avatar_updated_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON public.workspace_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.workspace_profiles TO authenticated;
GRANT ALL ON public.workspace_profiles TO service_role;
ALTER TABLE public.workspace_profiles ENABLE ROW LEVEL SECURITY;

-- Profile visibility: yourself; non-guests see every member of an organization they share;
-- guests see only people who share their client space.
CREATE OR REPLACE FUNCTION public.workspace_profile_visible(_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT auth.uid() IS NOT NULL AND (_user=auth.uid() OR EXISTS(
  SELECT 1 FROM public.members me JOIN public.members them ON them.org_id=me.org_id AND them.user_id=_user
  WHERE me.user_id=auth.uid() AND (me.role<>'guest' OR EXISTS(
   SELECT 1 FROM public.space_members gs JOIN public.spaces s ON s.id=gs.space_id AND s.org_id=gs.org_id AND s.kind='client'
   JOIN public.space_members ts ON ts.space_id=gs.space_id AND ts.org_id=gs.org_id AND ts.user_id=_user
   WHERE gs.org_id=me.org_id AND gs.user_id=me.user_id))))
$$;
REVOKE ALL ON FUNCTION public.workspace_profile_visible(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.workspace_profile_visible(uuid) TO authenticated, service_role;
CREATE OR REPLACE FUNCTION public.profile_avatar_readable(_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT CASE WHEN _path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/avatar$' THEN public.workspace_profile_visible(split_part(_path,'/',1)::uuid) ELSE false END
$$;
REVOKE ALL ON FUNCTION public.profile_avatar_readable(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profile_avatar_readable(text) TO authenticated;
CREATE POLICY workspace_profiles_read ON public.workspace_profiles FOR SELECT TO authenticated USING(public.workspace_profile_visible(user_id));
DROP POLICY IF EXISTS profile_avatars_read ON storage.objects;
CREATE POLICY profile_avatars_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='profile-avatars' AND public.profile_avatar_readable(name));

-- Read access for an arbitrary recipient, checked when a notification is created (service/trigger only).
CREATE OR REPLACE FUNCTION public.inbox_user_can_read(_user uuid,_type text,_id uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE tid uuid;
BEGIN
 IF _user IS NULL OR _id IS NULL THEN RETURN false; END IF;
 IF _type='message' THEN
  RETURN EXISTS(SELECT 1 FROM public.messages mm JOIN public.channels c ON c.id=mm.channel_id JOIN public.members m ON m.org_id=c.org_id AND m.user_id=_user
   WHERE mm.id=_id AND mm.deleted_at IS NULL AND (m.role<>'guest' OR public.chat_guest_space(c.org_id,c.space_id,_user))
   AND ((c.kind='public' AND m.role<>'guest') OR EXISTS(SELECT 1 FROM public.channel_members cm WHERE cm.channel_id=c.id AND cm.user_id=_user)));
 END IF;
 IF _type='task_comment' THEN
  SELECT tc.task_id INTO tid FROM public.task_comments tc JOIN public.members m ON m.org_id=tc.org_id AND m.user_id=_user
   WHERE tc.id=_id AND tc.deleted_at IS NULL AND (NOT tc.internal OR m.role<>'guest');
  IF tid IS NULL THEN RETURN false; END IF;
  _type:='task'; _id:=tid;
 END IF;
 IF _type='task' THEN
  RETURN EXISTS(SELECT 1 FROM public.tasks t JOIN public.members m ON m.org_id=t.org_id AND m.user_id=_user
   WHERE t.id=_id AND public.work_person_access(t.org_id,t.space_id,_user,true)
   AND (m.role<>'guest' OR (t.client_visible AND (t.parent_id IS NULL OR EXISTS(SELECT 1 FROM public.tasks p WHERE p.id=t.parent_id AND p.client_visible)))));
 END IF;
 IF _type='doc' THEN
  RETURN EXISTS(SELECT 1 FROM public.space_docs d JOIN public.members m ON m.org_id=d.org_id AND m.user_id=_user
   WHERE d.id=_id AND public.work_person_access(d.org_id,d.space_id,_user,true) AND (m.role<>'guest' OR public.doc_chain_visible(d.id)));
 END IF;
 RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.inbox_user_can_read(uuid,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inbox_user_can_read(uuid,text,uuid) TO service_role;
-- Display-time re-check for the caller only; losing access hides the notification.
CREATE OR REPLACE FUNCTION public.inbox_visible(_type text,_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.inbox_user_can_read(auth.uid(),_type,_id) $$;
REVOKE ALL ON FUNCTION public.inbox_visible(text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inbox_visible(text,uuid) TO authenticated, service_role;
CREATE POLICY notifications_own_read ON public.notifications FOR SELECT TO authenticated USING(user_id=auth.uid() AND public.inbox_visible(subject_type,subject_id));
CREATE POLICY notification_settings_own_read ON public.notification_settings FOR SELECT TO authenticated USING(user_id=auth.uid());

CREATE OR REPLACE FUNCTION public.inbox_quiet(_user uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE s public.notification_settings; tz text; local_ts timestamp; mins int;
BEGIN
 SELECT * INTO s FROM public.notification_settings WHERE user_id=_user;
 IF s.user_id IS NULL OR s.quiet_start IS NULL OR s.quiet_start=s.quiet_end THEN RETURN false; END IF;
 SELECT coalesce((SELECT timezone FROM public.workspace_profiles WHERE user_id=_user),'UTC') INTO tz;
 IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=tz) THEN tz:='UTC'; END IF;
 local_ts:=now() AT TIME ZONE tz; mins:=extract(hour FROM local_ts)::int*60+extract(minute FROM local_ts)::int;
 IF s.quiet_start<s.quiet_end THEN RETURN mins>=s.quiet_start AND mins<s.quiet_end; END IF;
 RETURN mins>=s.quiet_start OR mins<s.quiet_end;
END $$;
REVOKE ALL ON FUNCTION public.inbox_quiet(uuid) FROM PUBLIC, anon, authenticated;

-- The single creation path: never the actor, only org members, per-kind opt-out, read access, deduplicated.
-- Quiet hours keep the item in the inbox but suppress the live notice.
CREATE OR REPLACE FUNCTION public.inbox_notify(_org uuid,_user uuid,_kind text,_type text,_subject uuid,_actor uuid,_space uuid,_key text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE nid uuid;
BEGIN
 IF _user IS NULL OR _user IS NOT DISTINCT FROM _actor THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.members WHERE org_id=_org AND user_id=_user) THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM public.notification_settings WHERE user_id=_user AND _kind=ANY(muted_kinds)) THEN RETURN false; END IF;
 IF NOT public.inbox_user_can_read(_user,_type,_subject) THEN RETURN false; END IF;
 INSERT INTO public.notifications(org_id,user_id,kind,subject_type,subject_id,actor_id,space_id,dedupe_key)
  VALUES(_org,_user,_kind,_type,_subject,_actor,_space,_key) ON CONFLICT(user_id,dedupe_key) DO NOTHING RETURNING id INTO nid;
 IF nid IS NULL THEN RETURN false; END IF;
 IF NOT public.inbox_quiet(_user) THEN PERFORM realtime.send(jsonb_build_object('notificationId',nid),'inbox_changed','workspace-chat:'||_user::text,true); END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.inbox_notify(uuid,uuid,text,text,uuid,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inbox_notify(uuid,uuid,text,text,uuid,uuid,uuid,text) TO service_role;

-- Chat: mentions (levels all/mentions), DMs and thread replies (level all only). One item per message per person.
CREATE OR REPLACE FUNCTION public.inbox_message_trigger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE c public.channels; r record; added uuid[];
BEGIN
 IF NEW.deleted_at IS NOT NULL OR NEW.author_kind='system' THEN RETURN NULL; END IF;
 SELECT * INTO c FROM public.channels WHERE id=NEW.channel_id;
 IF c.id IS NULL THEN RETURN NULL; END IF;
 IF TG_OP='UPDATE' THEN
  SELECT coalesce(array_agg(x),'{}') INTO added FROM unnest(NEW.mentions) x WHERE NOT x=ANY(OLD.mentions);
 ELSE added:=NEW.mentions; END IF;
 FOR r IN SELECT cm.user_id FROM public.channel_members cm WHERE cm.channel_id=c.id AND cm.user_id=ANY(added) AND cm.notify<>'none' LOOP
  PERFORM public.inbox_notify(c.org_id,r.user_id,'mention','message',NEW.id,NEW.author_id,c.space_id,'msg:'||NEW.id::text);
 END LOOP;
 IF TG_OP='UPDATE' THEN RETURN NULL; END IF;
 IF c.kind IN ('dm','group_dm') THEN
  FOR r IN SELECT cm.user_id FROM public.channel_members cm WHERE cm.channel_id=c.id AND cm.notify='all' LOOP
   PERFORM public.inbox_notify(c.org_id,r.user_id,'dm','message',NEW.id,NEW.author_id,c.space_id,'msg:'||NEW.id::text);
  END LOOP;
 END IF;
 IF NEW.parent_id IS NOT NULL THEN
  FOR r IN SELECT cm.user_id FROM public.channel_members cm WHERE cm.channel_id=c.id AND cm.notify='all'
   AND cm.user_id IN (SELECT mm.author_id FROM public.messages mm WHERE (mm.id=NEW.parent_id OR mm.parent_id=NEW.parent_id) AND mm.author_kind='user' AND mm.author_id IS NOT NULL) LOOP
   PERFORM public.inbox_notify(c.org_id,r.user_id,'thread_reply','message',NEW.id,NEW.author_id,c.space_id,'msg:'||NEW.id::text);
  END LOOP;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inbox_message_trigger() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS inbox_message_notify ON public.messages;
CREATE TRIGGER inbox_message_notify AFTER INSERT OR UPDATE OF mentions ON public.messages FOR EACH ROW EXECUTE FUNCTION public.inbox_message_trigger();

CREATE OR REPLACE FUNCTION public.inbox_assignee_trigger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE t public.tasks;
BEGIN
 SELECT * INTO t FROM public.tasks WHERE id=NEW.task_id;
 IF t.id IS NULL THEN RETURN NULL; END IF;
 PERFORM public.inbox_notify(t.org_id,NEW.user_id,'task_assigned','task',t.id,NEW.assigned_by,t.space_id,'assign:'||t.id::text||':'||extract(epoch FROM NEW.created_at)::text);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inbox_assignee_trigger() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS inbox_assignee_notify ON public.task_assignees;
CREATE TRIGGER inbox_assignee_notify AFTER INSERT ON public.task_assignees FOR EACH ROW EXECUTE FUNCTION public.inbox_assignee_trigger();

-- Comments reach assignees, watchers and mentioned people; internal comments never reach guests (read check).
CREATE OR REPLACE FUNCTION public.inbox_comment_trigger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE t public.tasks; target uuid;
BEGIN
 IF NEW.deleted_at IS NOT NULL THEN RETURN NULL; END IF;
 SELECT * INTO t FROM public.tasks WHERE id=NEW.task_id;
 IF t.id IS NULL THEN RETURN NULL; END IF;
 FOR target IN SELECT user_id FROM public.task_assignees WHERE task_id=t.id UNION SELECT user_id FROM public.task_watchers WHERE task_id=t.id UNION SELECT unnest(NEW.mentions) LOOP
  PERFORM public.inbox_notify(t.org_id,target,'task_comment','task_comment',NEW.id,NEW.author_id,t.space_id,'comment:'||NEW.id::text);
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inbox_comment_trigger() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS inbox_comment_notify ON public.task_comments;
CREATE TRIGGER inbox_comment_notify AFTER INSERT ON public.task_comments FOR EACH ROW EXECUTE FUNCTION public.inbox_comment_trigger();

CREATE OR REPLACE FUNCTION public.inbox_status_trigger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE target uuid;
BEGIN
 IF NEW.status_id IS NOT DISTINCT FROM OLD.status_id THEN RETURN NULL; END IF;
 FOR target IN SELECT user_id FROM public.task_watchers WHERE task_id=NEW.id LOOP
  PERFORM public.inbox_notify(NEW.org_id,target,'task_status','task',NEW.id,auth.uid(),NEW.space_id,'status:'||NEW.id::text||':'||NEW.status_id::text||':'||extract(epoch FROM clock_timestamp())::text);
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inbox_status_trigger() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS inbox_status_notify ON public.tasks;
CREATE TRIGGER inbox_status_notify AFTER UPDATE OF status_id ON public.tasks FOR EACH ROW EXECUTE FUNCTION public.inbox_status_trigger();

-- Docs: newly added @mentions (once per person per doc per day) and guest sharing when a page becomes client-visible.
CREATE OR REPLACE FUNCTION public.inbox_doc_trigger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE target text; old_ids text[]:='{}'; actor uuid; guest uuid;
BEGIN
 actor:=coalesce(auth.uid(),NEW.updated_by,NEW.created_by);
 IF TG_OP='UPDATE' THEN old_ids:=public.doc_node_ids(OLD.body_json,'mention'); END IF;
 FOR target IN SELECT x FROM unnest(public.doc_node_ids(NEW.body_json,'mention')) x WHERE NOT x=ANY(old_ids) LOOP
  IF target ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
   PERFORM public.inbox_notify(NEW.org_id,target::uuid,'doc_mention','doc',NEW.id,actor,NEW.space_id,'docm:'||NEW.id::text||':'||current_date::text);
  END IF;
 END LOOP;
 IF NEW.client_visible AND (TG_OP='INSERT' OR NOT OLD.client_visible) THEN
  FOR guest IN SELECT m.user_id FROM public.members m WHERE m.org_id=NEW.org_id AND m.role='guest' AND public.chat_guest_space(NEW.org_id,NEW.space_id,m.user_id) LOOP
   PERFORM public.inbox_notify(NEW.org_id,guest,'doc_shared','doc',NEW.id,actor,NEW.space_id,'docshare:'||NEW.id::text||':'||current_date::text);
  END LOOP;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.inbox_doc_trigger() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS inbox_doc_notify ON public.space_docs;
CREATE TRIGGER inbox_doc_notify AFTER INSERT OR UPDATE OF body_json,client_visible ON public.space_docs FOR EACH ROW EXECUTE FUNCTION public.inbox_doc_trigger();

-- Due reminders: open tasks due today or overdue in each assignee's timezone, once per task per person per local day.
CREATE OR REPLACE FUNCTION public.inbox_due_reminders(_limit integer DEFAULT 5000) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE r record; n integer:=0; tz text; today date;
BEGIN
 FOR r IN SELECT t.id,t.org_id,t.space_id,t.due_date,a.user_id,coalesce(p.timezone,'UTC') AS timezone FROM public.tasks t
  JOIN public.task_assignees a ON a.task_id=t.id LEFT JOIN public.workspace_profiles p ON p.user_id=a.user_id
  WHERE t.archived_at IS NULL AND t.completed_at IS NULL AND t.due_date IS NOT NULL AND t.due_date<=current_date+1
  ORDER BY t.due_date, t.id LIMIT least(greatest(_limit,1),20000) LOOP
  tz:=CASE WHEN EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=r.timezone) THEN r.timezone ELSE 'UTC' END;
  today:=(now() AT TIME ZONE tz)::date;
  IF r.due_date<=today AND public.inbox_notify(r.org_id,r.user_id,'task_due','task',r.id,NULL,r.space_id,'due:'||r.id::text||':'||today::text) THEN n:=n+1; END IF;
 END LOOP;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.inbox_due_reminders(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inbox_due_reminders(integer) TO service_role;

-- Caller-own inbox writes: mark read/unread, mark all read, archive, settings.
CREATE OR REPLACE FUNCTION public.inbox_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); ids uuid[]; n integer:=0; rate jsonb; muted text[]; qs smallint; qe smallint;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT public.consume_rate_limit(u::text,'inbox_write',60,60) INTO rate;
 IF NOT coalesce((rate->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Inbox rate limit exceeded'; END IF;
 IF _action IN ('read','unread','archive') THEN
  SELECT coalesce(array_agg(DISTINCT value::uuid),'{}') INTO ids FROM jsonb_array_elements_text(coalesce(_data->'ids','[]'::jsonb));
  IF cardinality(ids)>200 THEN RAISE EXCEPTION 'Too many notifications'; END IF;
  IF _action='read' THEN UPDATE public.notifications SET read_at=now() WHERE user_id=u AND id=ANY(ids) AND read_at IS NULL;
  ELSIF _action='unread' THEN UPDATE public.notifications SET read_at=NULL WHERE user_id=u AND id=ANY(ids) AND read_at IS NOT NULL;
  ELSE UPDATE public.notifications SET archived_at=now(),read_at=coalesce(read_at,now()) WHERE user_id=u AND id=ANY(ids) AND archived_at IS NULL; END IF;
  GET DIAGNOSTICS n=ROW_COUNT;
 ELSIF _action='read_all' THEN
  UPDATE public.notifications SET read_at=now() WHERE user_id=u AND org_id=(_data->>'orgId')::uuid AND read_at IS NULL AND archived_at IS NULL;
  GET DIAGNOSTICS n=ROW_COUNT;
 ELSIF _action='settings' THEN
  SELECT coalesce(array_agg(DISTINCT value),'{}') INTO muted FROM jsonb_array_elements_text(coalesce(_data->'mutedKinds','[]'::jsonb));
  IF NOT muted <@ ARRAY['mention','dm','thread_reply','task_assigned','task_due','task_comment','task_status','doc_mention','doc_shared']::text[] THEN RAISE EXCEPTION 'Unknown notification kind'; END IF;
  qs:=nullif(_data->>'quietStart','')::smallint; qe:=nullif(_data->>'quietEnd','')::smallint;
  IF (qs IS NULL)<>(qe IS NULL) OR qs NOT BETWEEN 0 AND 1439 OR qe NOT BETWEEN 0 AND 1439 THEN RAISE EXCEPTION 'Invalid quiet hours'; END IF;
  INSERT INTO public.notification_settings(user_id,muted_kinds,quiet_start,quiet_end,email_digest,updated_at)
   VALUES(u,muted,qs,qe,coalesce((_data->>'emailDigest')::boolean,false),now())
   ON CONFLICT(user_id) DO UPDATE SET muted_kinds=EXCLUDED.muted_kinds,quiet_start=EXCLUDED.quiet_start,quiet_end=EXCLUDED.quiet_end,email_digest=EXCLUDED.email_digest,updated_at=now();
  RETURN jsonb_build_object('updated',1);
 ELSE RAISE EXCEPTION 'Unknown inbox action'; END IF;
 IF n>0 THEN PERFORM realtime.send('{}'::jsonb,'inbox_changed','workspace-chat:'||u::text,true); END IF;
 RETURN jsonb_build_object('updated',n);
END $$;
REVOKE ALL ON FUNCTION public.inbox_command(text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.inbox_command(text,jsonb) TO authenticated;

-- Caller-own profile writes. Avatars are written by the server after byte validation; this only records the fixed path.
CREATE OR REPLACE FUNCTION public.profile_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); rate jsonb; dn text; ti text; tz text; se text; st text; sx timestamptz; p public.workspace_profiles;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT public.consume_rate_limit(u::text,'profile_write',20,60) INTO rate;
 IF NOT coalesce((rate->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Profile rate limit exceeded'; END IF;
 IF _action='save' THEN
  dn:=nullif(trim(regexp_replace(coalesce(_data->>'displayName',''),'[<>\x01-\x1F\x7F]','','g')),'');
  ti:=nullif(trim(regexp_replace(coalesce(_data->>'title',''),'[<>\x01-\x1F\x7F]','','g')),'');
  tz:=coalesce(nullif(_data->>'timezone',''),'UTC');
  se:=nullif(trim(coalesce(_data->>'statusEmoji','')),'');
  st:=nullif(trim(regexp_replace(coalesce(_data->>'statusText',''),'[<>\x01-\x1F\x7F]','','g')),'');
  sx:=nullif(_data->>'statusExpiresAt','')::timestamptz;
  IF length(dn)>80 OR length(ti)>80 OR length(st)>100 OR length(se)>16 THEN RAISE EXCEPTION 'Profile field too long'; END IF;
  IF se ~ '[A-Za-z0-9<>&"''\s]' THEN RAISE EXCEPTION 'Status must be one emoji'; END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=tz) THEN RAISE EXCEPTION 'Invalid timezone'; END IF;
  IF sx IS NOT NULL AND sx<=now() THEN RAISE EXCEPTION 'Status expiry must be in the future'; END IF;
  INSERT INTO public.workspace_profiles(user_id,display_name,title,timezone,status_emoji,status_text,status_expires_at,updated_at)
   VALUES(u,dn,ti,tz,se,st,CASE WHEN se IS NULL AND st IS NULL THEN NULL ELSE sx END,now())
   ON CONFLICT(user_id) DO UPDATE SET display_name=EXCLUDED.display_name,title=EXCLUDED.title,timezone=EXCLUDED.timezone,status_emoji=EXCLUDED.status_emoji,status_text=EXCLUDED.status_text,status_expires_at=EXCLUDED.status_expires_at,updated_at=now()
   RETURNING * INTO p;
 ELSIF _action='avatar' THEN
  IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='profile-avatars' AND name=u::text||'/avatar') THEN RAISE EXCEPTION 'Avatar upload missing'; END IF;
  INSERT INTO public.workspace_profiles(user_id,avatar_path,avatar_updated_at) VALUES(u,u::text||'/avatar',now())
   ON CONFLICT(user_id) DO UPDATE SET avatar_path=EXCLUDED.avatar_path,avatar_updated_at=now(),updated_at=now() RETURNING * INTO p;
 ELSIF _action='avatar_clear' THEN
  UPDATE public.workspace_profiles SET avatar_path=NULL,avatar_updated_at=now(),updated_at=now() WHERE user_id=u RETURNING * INTO p;
 ELSE RAISE EXCEPTION 'Unknown profile action'; END IF;
 RETURN coalesce(to_jsonb(p),'{}'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.profile_command(text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.profile_command(text,jsonb) TO authenticated;

-- Global search allowance: 30 searches per user per minute, counted server-side.
CREATE OR REPLACE FUNCTION public.search_rate_check() RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE rate jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT public.consume_rate_limit(auth.uid()::text,'workspace_search',30,60) INTO rate;
 IF NOT coalesce((rate->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Search rate limit exceeded'; END IF;
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.search_rate_check() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.search_rate_check() TO authenticated;

-- Trigram indexes keep escaped ILIKE search fast; RLS still decides what each caller can see.
CREATE INDEX IF NOT EXISTS tasks_title_trgm ON public.tasks USING gin(title extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS tasks_description_trgm ON public.tasks USING gin(description extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS space_docs_title_trgm ON public.space_docs USING gin(title extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS space_docs_body_text_trgm ON public.space_docs USING gin(body_text extensions.gin_trgm_ops);
CREATE INDEX IF NOT EXISTS messages_body_trgm ON public.messages USING gin(body extensions.gin_trgm_ops);
