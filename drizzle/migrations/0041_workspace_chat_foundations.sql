CREATE TABLE public.channels (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE, space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE, name text NOT NULL CHECK(name ~ '^[a-z0-9][a-z0-9_-]{0,59}$'), kind text NOT NULL CHECK(kind IN ('public','private','dm','group_dm')), topic text NOT NULL DEFAULT '' CHECK(length(topic)<=250), archived_at timestamptz, created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), dm_key text, UNIQUE(id,org_id));
GRANT SELECT ON public.channels TO authenticated; GRANT ALL ON public.channels TO service_role;
ALTER TABLE public.channels ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX channels_slug ON public.channels(org_id,name) WHERE kind IN ('public','private');
CREATE UNIQUE INDEX channels_dm_pair ON public.channels(org_id,dm_key) WHERE kind='dm';
CREATE TABLE public.channel_members (channel_id uuid NOT NULL, org_id uuid NOT NULL, user_id uuid NOT NULL, role text NOT NULL DEFAULT 'member' CHECK(role IN ('admin','member')), last_read_at timestamptz, notify text NOT NULL DEFAULT 'all' CHECK(notify IN ('all','mentions','none')), joined_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(channel_id,user_id), FOREIGN KEY(channel_id,org_id) REFERENCES public.channels(id,org_id) ON DELETE CASCADE, FOREIGN KEY(org_id,user_id) REFERENCES public.members(org_id,user_id) ON DELETE CASCADE);
GRANT SELECT ON public.channel_members TO authenticated; GRANT ALL ON public.channel_members TO service_role;
ALTER TABLE public.channel_members ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, channel_id uuid NOT NULL, author_id uuid, author_kind text NOT NULL DEFAULT 'user' CHECK(author_kind IN ('user','agent','system')), agent_id text, parent_id uuid REFERENCES public.messages(id), body text NOT NULL CHECK(length(body) BETWEEN 1 AND 8000), mentions uuid[] NOT NULL DEFAULT '{}', edited_at timestamptz, deleted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(channel_id,org_id) REFERENCES public.channels(id,org_id) ON DELETE CASCADE);
GRANT SELECT ON public.messages TO authenticated; GRANT ALL ON public.messages TO service_role;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
CREATE INDEX messages_channel_time ON public.messages(channel_id,created_at DESC,id DESC); CREATE INDEX messages_parent ON public.messages(parent_id);
CREATE TABLE public.message_reactions (message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE, user_id uuid NOT NULL, emoji text NOT NULL CHECK(length(emoji) BETWEEN 1 AND 32), created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(message_id,user_id,emoji));
GRANT SELECT ON public.message_reactions TO authenticated; GRANT ALL ON public.message_reactions TO service_role;
ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.message_files (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE, org_id uuid NOT NULL, channel_id uuid NOT NULL, path text NOT NULL UNIQUE, name text NOT NULL, mime text NOT NULL, size bigint NOT NULL CHECK(size BETWEEN 1 AND 26214400), created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(channel_id,org_id) REFERENCES public.channels(id,org_id) ON DELETE CASCADE);
GRANT SELECT ON public.message_files TO authenticated; GRANT ALL ON public.message_files TO service_role;
ALTER TABLE public.message_files ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.saved_items (user_id uuid NOT NULL, message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,message_id));
GRANT SELECT ON public.saved_items TO authenticated; GRANT ALL ON public.saved_items TO service_role;
ALTER TABLE public.saved_items ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.channel_pins (channel_id uuid NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE, message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE, pinned_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(channel_id,message_id));
GRANT SELECT ON public.channel_pins TO authenticated; GRANT ALL ON public.channel_pins TO service_role;
ALTER TABLE public.channel_pins ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.chat_uploads (path text PRIMARY KEY, org_id uuid NOT NULL, channel_id uuid NOT NULL, user_id uuid NOT NULL, name text NOT NULL, mime text NOT NULL, size bigint NOT NULL CHECK(size BETWEEN 1 AND 26214400), expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes', attached_at timestamptz, FOREIGN KEY(channel_id,org_id) REFERENCES public.channels(id,org_id) ON DELETE CASCADE);
GRANT ALL ON public.chat_uploads TO service_role;
ALTER TABLE public.chat_uploads ENABLE ROW LEVEL SECURITY;
CREATE FUNCTION public.chat_guest_space(_org uuid,_space uuid,_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT _space IS NOT NULL AND EXISTS(SELECT 1 FROM public.spaces s JOIN public.space_members sm ON sm.space_id=s.id AND sm.org_id=s.org_id WHERE s.id=_space AND s.org_id=_org AND s.kind='client' AND sm.user_id=_user) $$;
REVOKE ALL ON FUNCTION public.chat_guest_space(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
CREATE FUNCTION public.channel_access(_channel uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.channels c JOIN public.members m ON m.org_id=c.org_id AND m.user_id=auth.uid() WHERE c.id=_channel AND (m.role<>'guest' OR public.chat_guest_space(c.org_id,c.space_id,m.user_id)) AND ((c.kind='public' AND m.role<>'guest') OR EXISTS(SELECT 1 FROM public.channel_members cm WHERE cm.channel_id=c.id AND cm.user_id=m.user_id))) $$;
REVOKE ALL ON FUNCTION public.channel_access(uuid) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.channel_access(uuid) TO authenticated,service_role;
CREATE FUNCTION public.channel_role(_channel uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT cm.role FROM public.channel_members cm WHERE cm.channel_id=_channel AND cm.user_id=auth.uid() AND public.channel_access(_channel) $$;
REVOKE ALL ON FUNCTION public.channel_role(uuid) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.channel_role(uuid) TO authenticated,service_role;
CREATE FUNCTION public.chat_moderator(_channel uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.channel_access(c.id) AND (public.channel_role(c.id)='admin' OR (c.kind='public' AND public.workspace_role(c.org_id) IN ('owner','admin'))) FROM public.channels c WHERE c.id=_channel $$;
REVOKE ALL ON FUNCTION public.chat_moderator(uuid) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.chat_moderator(uuid) TO authenticated,service_role;
CREATE POLICY channels_read ON public.channels FOR SELECT TO authenticated USING(public.channel_access(id));
CREATE POLICY channel_members_read ON public.channel_members FOR SELECT TO authenticated USING(public.channel_access(channel_id));
CREATE POLICY messages_read ON public.messages FOR SELECT TO authenticated USING(public.channel_access(channel_id));
CREATE POLICY reactions_read ON public.message_reactions FOR SELECT TO authenticated USING(EXISTS(SELECT 1 FROM public.messages m WHERE m.id=message_id AND public.channel_access(m.channel_id)));
CREATE POLICY files_read ON public.message_files FOR SELECT TO authenticated USING(public.channel_access(channel_id));
CREATE POLICY saved_read ON public.saved_items FOR SELECT TO authenticated USING(user_id=auth.uid() AND EXISTS(SELECT 1 FROM public.messages m WHERE m.id=message_id AND public.channel_access(m.channel_id)));
CREATE POLICY pins_read ON public.channel_pins FOR SELECT TO authenticated USING(public.channel_access(channel_id));
CREATE FUNCTION public.chat_general_trigger() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN INSERT INTO public.channels(org_id,name,kind,created_by) VALUES(NEW.id,'general','public',NEW.created_by); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.chat_general_trigger() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER chat_org_general AFTER INSERT ON public.orgs FOR EACH ROW EXECUTE FUNCTION public.chat_general_trigger();
INSERT INTO public.channels(org_id,name,kind,created_by) SELECT id,'general','public',created_by FROM public.orgs;
CREATE FUNCTION public.chat_message_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE p public.messages; c public.channels; BEGIN SELECT * INTO c FROM public.channels WHERE id=NEW.channel_id; IF c.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Archived channels are read-only'; END IF; NEW.body:=trim(regexp_replace(regexp_replace(NEW.body,'<[^>]*>','','g'),'[\x01-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]','','g')); IF NEW.parent_id IS NOT NULL THEN SELECT * INTO p FROM public.messages WHERE id=NEW.parent_id; IF p.id IS NULL OR p.channel_id<>NEW.channel_id OR p.parent_id IS NOT NULL OR p.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Invalid thread parent'; END IF; END IF; IF EXISTS(SELECT 1 FROM unnest(NEW.mentions) u WHERE NOT EXISTS(SELECT 1 FROM public.channel_members cm WHERE cm.channel_id=NEW.channel_id AND cm.user_id=u)) THEN RAISE EXCEPTION 'Mentions must be channel members'; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.chat_message_guard() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER chat_message_validate BEFORE INSERT OR UPDATE ON public.messages FOR EACH ROW EXECUTE FUNCTION public.chat_message_guard();
CREATE FUNCTION public.chat_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); c public.channels; m public.messages; o uuid; s uuid; cid uuid:=nullif(_data->>'channelId','')::uuid; mid uuid:=nullif(_data->>'messageId','')::uuid; target uuid; ids uuid[]; k text; role_name text; b text; mentions_ids uuid[]; rate jsonb; result jsonb; pair text; path_name text; upload public.chat_uploads; emoji_name text;
BEGIN
IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
IF _action IN ('create','dm') THEN
 o:=(_data->>'orgId')::uuid; role_name:=public.workspace_role(o); IF role_name IS NULL THEN RAISE EXCEPTION 'Organization access denied'; END IF;
 s:=nullif(_data->>'spaceId','')::uuid;
 IF s IS NOT NULL AND NOT public.workspace_access(o,s) THEN RAISE EXCEPTION 'Space access denied'; END IF;
 IF _action='create' THEN
 IF role_name='guest' THEN RAISE EXCEPTION 'Guests cannot create channels'; END IF;
 k:=_data->>'kind'; IF k NOT IN ('public','private') THEN RAISE EXCEPTION 'Invalid channel kind'; END IF;
 INSERT INTO public.channels(org_id,space_id,name,kind,topic,created_by) VALUES(o,s,_data->>'name',k,coalesce(_data->>'topic',''),u) RETURNING * INTO c;
 INSERT INTO public.channel_members(channel_id,org_id,user_id,role) VALUES(c.id,o,u,'admin');
 INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(o,s,u,'Chat channel created: '||c.id);
 ELSE
 SELECT array_agg(DISTINCT x ORDER BY x) INTO ids FROM (SELECT value::uuid x FROM jsonb_array_elements_text(_data->'userIds') UNION SELECT u) a;
 IF cardinality(ids)<2 OR cardinality(ids)>8 THEN RAISE EXCEPTION 'DM needs 2 people; group DM needs 3–8'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(ids) x WHERE NOT EXISTS(SELECT 1 FROM public.members WHERE org_id=o AND user_id=x)) THEN RAISE EXCEPTION 'DM members must belong to organization'; END IF;
 IF EXISTS(SELECT 1 FROM public.members WHERE org_id=o AND user_id=ANY(ids) AND role='guest') THEN
 IF s IS NULL OR EXISTS(SELECT 1 FROM unnest(ids) x WHERE NOT public.chat_guest_space(o,s,x)) THEN RAISE EXCEPTION 'Guest DMs require their client space and its members'; END IF;
 END IF;
 k:=CASE WHEN cardinality(ids)=2 THEN 'dm' ELSE 'group_dm' END; pair:=array_to_string(ids,':');
 PERFORM pg_advisory_xact_lock(hashtextextended(o::text||pair,0));
 IF k='dm' THEN SELECT * INTO c FROM public.channels WHERE org_id=o AND dm_key=pair AND kind='dm'; END IF;
 IF c.id IS NULL THEN INSERT INTO public.channels(org_id,space_id,name,kind,created_by,dm_key) VALUES(o,s,'dm-'||substr(gen_random_uuid()::text,1,8),k,u,pair) RETURNING * INTO c; INSERT INTO public.channel_members(channel_id,org_id,user_id) SELECT c.id,o,x FROM unnest(ids) x; END IF;
 END IF;
 RETURN to_jsonb(c);
END IF;
IF mid IS NOT NULL THEN SELECT * INTO m FROM public.messages WHERE id=mid; IF m.id IS NULL THEN RAISE EXCEPTION 'Message not found'; END IF; cid:=m.channel_id; END IF;
SELECT * INTO c FROM public.channels WHERE id=cid FOR UPDATE;
IF c.id IS NULL OR NOT public.channel_access(c.id) THEN RAISE EXCEPTION 'Channel access denied'; END IF;
IF _action='file_access' THEN RETURN jsonb_build_object('orgId',c.org_id,'channelId',c.id); END IF;
IF _action='read' THEN UPDATE public.channel_members SET last_read_at=now() WHERE channel_id=c.id AND user_id=u; RETURN '{}'::jsonb; END IF;
IF c.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Archived channels are read-only'; END IF;
IF _action IN ('send','edit','reaction','upload') THEN SELECT public.consume_rate_limit(u::text,'chat_'||_action,CASE WHEN _action IN ('send','edit') THEN 20 WHEN _action='reaction' THEN 60 ELSE 30 END,CASE WHEN _action='upload' THEN 3600 ELSE 60 END) INTO rate; IF NOT coalesce((rate->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Chat rate limit exceeded'; END IF; END IF;
IF _action IN ('join','send') AND c.kind='public' AND public.workspace_role(c.org_id)<>'guest' THEN INSERT INTO public.channel_members(channel_id,org_id,user_id) VALUES(c.id,c.org_id,u) ON CONFLICT DO NOTHING; END IF;
IF _action IN ('send','reaction','upload','attach','pin','unpin') AND public.channel_role(c.id) IS NULL THEN RAISE EXCEPTION 'Channel membership required'; END IF;
IF _action IN ('send','edit') THEN
 IF _action='edit' AND (m.author_id IS DISTINCT FROM u OR m.author_kind<>'user' OR m.deleted_at IS NOT NULL) THEN RAISE EXCEPTION 'Only edit your own messages'; END IF;
 b:=_data->>'body'; SELECT coalesce(array_agg(DISTINCT value::uuid),'{}') INTO mentions_ids FROM jsonb_array_elements_text(coalesce(_data->'mentions','[]'));
 IF b ~* '@(channel|here)\M' AND coalesce(public.channel_role(c.id),'')<>'admin' AND (SELECT count(*) FROM public.channel_members WHERE channel_id=c.id)>50 THEN RAISE EXCEPTION 'Whole-channel mentions require channel admin'; END IF;
 IF _action='send' THEN INSERT INTO public.messages(org_id,channel_id,author_id,body,mentions,parent_id) VALUES(c.org_id,c.id,u,b,mentions_ids,nullif(_data->>'parentId','')::uuid) RETURNING * INTO m; ELSE UPDATE public.messages SET body=b,mentions=mentions_ids,edited_at=now() WHERE id=m.id RETURNING * INTO m; END IF;
 RETURN to_jsonb(m);
ELSIF _action='delete' THEN
 IF m.deleted_at IS NOT NULL THEN RETURN '{}'::jsonb; END IF;
 IF NOT (m.author_kind='user' AND m.author_id=u) AND NOT (c.kind='public' AND public.chat_moderator(c.id)) THEN RAISE EXCEPTION 'Delete access denied'; END IF;
 IF m.author_id IS DISTINCT FROM u THEN INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(c.org_id,c.space_id,u,'Moderator deleted message: '||m.id); END IF;
 UPDATE public.messages SET body='message deleted',mentions='{}',deleted_at=now() WHERE id=m.id;
ELSIF _action IN ('archive','rename','topic','add','remove') THEN
 IF NOT coalesce(public.chat_moderator(c.id),false) OR c.kind IN ('dm','group_dm') THEN RAISE EXCEPTION 'Channel admin required'; END IF;
 IF _action='archive' THEN UPDATE public.channels SET archived_at=now() WHERE id=c.id;
 ELSIF _action='rename' THEN UPDATE public.channels SET name=_data->>'name' WHERE id=c.id;
 ELSIF _action='topic' THEN UPDATE public.channels SET topic=_data->>'topic' WHERE id=c.id;
 ELSIF _action='add' THEN
 FOR target IN SELECT value::uuid FROM jsonb_array_elements_text(_data->'userIds') LOOP
 IF NOT EXISTS(SELECT 1 FROM public.members mm WHERE mm.org_id=c.org_id AND mm.user_id=target AND (mm.role<>'guest' OR public.chat_guest_space(c.org_id,c.space_id,target))) THEN RAISE EXCEPTION 'Member outside channel scope'; END IF;
 INSERT INTO public.channel_members(channel_id,org_id,user_id) VALUES(c.id,c.org_id,target) ON CONFLICT DO NOTHING; END LOOP;
 ELSE target:=(_data->>'userId')::uuid; IF target=u THEN RAISE EXCEPTION 'Use leave channel'; END IF; DELETE FROM public.channel_members WHERE channel_id=c.id AND user_id=target; END IF;
 INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(c.org_id,c.space_id,u,'Chat '||_action||': '||c.id||CASE WHEN _action IN ('add','remove') THEN ' members='||coalesce((_data->'userIds')::text,_data->>'userId','') ELSE '' END);
ELSIF _action='join' THEN IF c.kind<>'public' OR public.workspace_role(c.org_id)='guest' THEN RAISE EXCEPTION 'Cannot join this channel'; END IF;
ELSIF _action='leave' THEN
 IF c.kind='dm' THEN RAISE EXCEPTION 'Cannot leave a DM'; END IF;
 IF public.channel_role(c.id)='admin' AND NOT EXISTS(SELECT 1 FROM public.channel_members WHERE channel_id=c.id AND user_id<>u AND role='admin') THEN RAISE EXCEPTION 'Last admin cannot leave'; END IF;
 DELETE FROM public.channel_members WHERE channel_id=c.id AND user_id=u;
 INSERT INTO public.space_activity(org_id,space_id,actor_id,detail) VALUES(c.org_id,c.space_id,u,'Chat member left: '||c.id);
ELSIF _action='reaction' THEN
 IF m.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Message deleted'; END IF;
 emoji_name:=_data->>'emoji';
 IF length(emoji_name)>32 OR NOT (emoji_name=ANY(ARRAY[':thumbsup:',':thumbsdown:',':heart:',':smile:',':laughing:',':tada:',':eyes:',':rocket:',':white_check_mark:',':fire:',':thinking_face:',':pray:',':wave:',':clap:']) OR emoji_name ~ '^[😀-🙏🌀-🫿☀-⛿✀-➿🇦-🇿][😀-🙏🌀-🫿☀-⛿✀-➿🇦-🇿️‍🏻-🏿]*$') THEN RAISE EXCEPTION 'Invalid emoji'; END IF;
 DELETE FROM public.message_reactions WHERE message_id=m.id AND user_id=u AND emoji=emoji_name; IF NOT FOUND THEN INSERT INTO public.message_reactions(message_id,user_id,emoji) VALUES(m.id,u,emoji_name); END IF;
ELSIF _action IN ('save','unsave') THEN IF _action='save' THEN INSERT INTO public.saved_items(user_id,message_id) VALUES(u,m.id) ON CONFLICT DO NOTHING; ELSE DELETE FROM public.saved_items WHERE user_id=u AND message_id=m.id; END IF;
ELSIF _action IN ('pin','unpin') THEN IF NOT coalesce(public.chat_moderator(c.id),false) THEN RAISE EXCEPTION 'Channel admin required'; END IF; IF _action='pin' THEN INSERT INTO public.channel_pins(channel_id,message_id,pinned_by) VALUES(c.id,m.id,u) ON CONFLICT DO NOTHING; ELSE DELETE FROM public.channel_pins WHERE channel_id=c.id AND message_id=m.id; END IF;
ELSIF _action='upload' THEN
 path_name:=c.org_id||'/'||c.id||'/'||gen_random_uuid()||'-'||(_data->>'name');
 IF (_data->>'name') !~ '^[a-zA-Z0-9._-]{1,180}$' OR lower(_data->>'name') !~ '\.(png|jpe?g|gif|webp|avif|pdf|docx?|xlsx?|pptx?|odt|ods|odp|zip|txt|csv)$' OR (_data->>'mime') NOT IN ('image/png','image/jpeg','image/gif','image/webp','image/avif','application/pdf','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation','application/vnd.oasis.opendocument.text','application/vnd.oasis.opendocument.spreadsheet','application/vnd.oasis.opendocument.presentation','application/zip','application/x-zip-compressed','text/plain','text/csv') THEN RAISE EXCEPTION 'Unsupported file type'; END IF;
 INSERT INTO public.chat_uploads(path,org_id,channel_id,user_id,name,mime,size) VALUES(path_name,c.org_id,c.id,u,_data->>'name',_data->>'mime',(_data->>'size')::bigint); RETURN jsonb_build_object('path',path_name);
ELSIF _action='attach' THEN
 SELECT * INTO upload FROM public.chat_uploads WHERE path=_data->>'path' FOR UPDATE;
 IF upload.path IS NULL OR upload.channel_id<>c.id OR upload.user_id<>u OR m.author_id IS DISTINCT FROM u OR m.deleted_at IS NOT NULL OR upload.attached_at IS NOT NULL THEN RAISE EXCEPTION 'Invalid file attachment'; END IF;
 IF NOT EXISTS(SELECT 1 FROM storage.objects so WHERE so.bucket_id='workspace-files' AND so.name=upload.path AND (so.metadata->>'size')::bigint=upload.size AND so.metadata->>'mimetype'=upload.mime) THEN RAISE EXCEPTION 'Uploaded file metadata mismatch'; END IF;
 INSERT INTO public.message_files(message_id,org_id,channel_id,path,name,mime,size) VALUES(m.id,c.org_id,c.id,upload.path,upload.name,upload.mime,upload.size);
 UPDATE public.chat_uploads SET attached_at=now() WHERE path=upload.path;
ELSE RAISE EXCEPTION 'Unknown chat action'; END IF;
RETURN '{}'::jsonb;
END $$;
REVOKE ALL ON FUNCTION public.chat_command(text,jsonb) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.chat_command(text,jsonb) TO authenticated;
CREATE FUNCTION public.chat_storage_access(_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.channels c WHERE split_part(_path,'/',1)=c.org_id::text AND split_part(_path,'/',2)=c.id::text AND public.channel_access(c.id)) $$;
REVOKE ALL ON FUNCTION public.chat_storage_access(text) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.chat_storage_access(text) TO authenticated;
CREATE FUNCTION public.chat_storage_upload(_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.chat_storage_access(_path) AND EXISTS(SELECT 1 FROM public.chat_uploads f JOIN public.channels c ON c.id=f.channel_id WHERE f.path=_path AND f.user_id=auth.uid() AND f.expires_at>now() AND f.attached_at IS NULL AND c.archived_at IS NULL AND public.channel_role(c.id) IS NOT NULL) $$;
REVOKE ALL ON FUNCTION public.chat_storage_upload(text) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.chat_storage_upload(text) TO authenticated;
CREATE FUNCTION public.chat_storage_delete(_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.chat_storage_access(_path) AND EXISTS(SELECT 1 FROM public.chat_uploads f JOIN public.channels c ON c.id=f.channel_id WHERE f.path=_path AND c.archived_at IS NULL AND (f.user_id=auth.uid() OR public.chat_moderator(c.id))) $$;
REVOKE ALL ON FUNCTION public.chat_storage_delete(text) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.chat_storage_delete(text) TO authenticated;
CREATE POLICY workspace_files_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='workspace-files' AND public.chat_storage_access(name));
CREATE POLICY workspace_files_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='workspace-files' AND public.chat_storage_upload(name));
CREATE POLICY workspace_files_delete ON storage.objects FOR DELETE TO authenticated USING(bucket_id='workspace-files' AND public.chat_storage_delete(name));
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages,public.message_reactions,public.channel_members;
REVOKE INSERT,UPDATE,DELETE ON public.channels,public.channel_members,public.messages,public.message_reactions,public.message_files,public.saved_items,public.channel_pins FROM authenticated,anon;
