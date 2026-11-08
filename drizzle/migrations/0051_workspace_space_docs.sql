-- Phase 3a: Space Docs. Extends space_docs in place (no parallel docs table).
ALTER TABLE public.space_docs ADD COLUMN IF NOT EXISTS parent_id uuid REFERENCES public.space_docs(id) ON DELETE CASCADE;
ALTER TABLE public.space_docs ADD COLUMN IF NOT EXISTS icon text;
ALTER TABLE public.space_docs ADD COLUMN IF NOT EXISTS body_json jsonb NOT NULL DEFAULT '{"type":"doc","content":[]}'::jsonb;
ALTER TABLE public.space_docs ADD COLUMN IF NOT EXISTS body_text text NOT NULL DEFAULT '';
ALTER TABLE public.space_docs ADD COLUMN IF NOT EXISTS image_paths text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.space_docs ADD COLUMN IF NOT EXISTS client_visible boolean NOT NULL DEFAULT false;
ALTER TABLE public.space_docs ADD COLUMN IF NOT EXISTS updated_by uuid;
ALTER TABLE public.space_docs ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.space_docs ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE public.space_docs ADD COLUMN IF NOT EXISTS position numeric NOT NULL DEFAULT 0;
DO $c$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='space_docs_body_json_size') THEN ALTER TABLE public.space_docs ADD CONSTRAINT space_docs_body_json_size CHECK(octet_length(body_json::text)<=512000); END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='space_docs_icon_size') THEN ALTER TABLE public.space_docs ADD CONSTRAINT space_docs_icon_size CHECK(icon IS NULL OR char_length(icon) BETWEEN 1 AND 16); END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='space_docs_body_text_size') THEN ALTER TABLE public.space_docs ADD CONSTRAINT space_docs_body_text_size CHECK(char_length(body_text)<=200000); END IF;
END $c$;
CREATE INDEX IF NOT EXISTS space_docs_tree ON public.space_docs(space_id,parent_id,position,id);
COMMENT ON COLUMN public.space_docs.body IS 'DEPRECATED: replaced by body_json (editor JSON) and server-derived body_text';
DROP POLICY IF EXISTS doc_insert ON public.space_docs;
DROP POLICY IF EXISTS doc_update ON public.space_docs;
DROP POLICY IF EXISTS doc_read ON public.space_docs;
-- The 0020 activity trigger wrote titles to space_activity, which guests can read; doc_activity replaces it.
DROP TRIGGER IF EXISTS doc_activity ON public.space_docs;

CREATE TABLE IF NOT EXISTS public.doc_versions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),doc_id uuid NOT NULL REFERENCES public.space_docs(id) ON DELETE CASCADE,org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,version integer NOT NULL CHECK(version>=1),title text NOT NULL,body_json jsonb NOT NULL CHECK(octet_length(body_json::text)<=512000),image_paths text[] NOT NULL DEFAULT '{}',client_visible boolean NOT NULL DEFAULT false,author_id uuid NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),UNIQUE(doc_id,version));
CREATE TABLE IF NOT EXISTS public.doc_templates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),org_id uuid REFERENCES public.orgs(id) ON DELETE CASCADE,name text NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 80),body_json jsonb NOT NULL CHECK(octet_length(body_json::text)<=512000),created_by uuid,created_at timestamptz NOT NULL DEFAULT now(),archived_at timestamptz);
CREATE TABLE IF NOT EXISTS public.doc_links(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),doc_id uuid NOT NULL REFERENCES public.space_docs(id) ON DELETE CASCADE,org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,task_id uuid REFERENCES public.tasks(id) ON DELETE CASCADE,target_doc_id uuid REFERENCES public.space_docs(id) ON DELETE CASCADE,created_at timestamptz NOT NULL DEFAULT now(),CHECK(num_nonnulls(task_id,target_doc_id)=1));
CREATE UNIQUE INDEX IF NOT EXISTS doc_links_task ON public.doc_links(doc_id,task_id) WHERE task_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS doc_links_doc ON public.doc_links(doc_id,target_doc_id) WHERE target_doc_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS public.doc_activity(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),doc_id uuid NOT NULL REFERENCES public.space_docs(id) ON DELETE CASCADE,org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,actor_id uuid,kind text NOT NULL CHECK(kind IN ('created','edited','moved','archived','unarchived','visibility','restored','image_added')),created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.doc_uploads(path text PRIMARY KEY,org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,doc_id uuid NOT NULL REFERENCES public.space_docs(id) ON DELETE CASCADE,user_id uuid NOT NULL,name text NOT NULL,mime text NOT NULL,size bigint NOT NULL CHECK(size BETWEEN 1 AND 26214400),expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',attached_at timestamptz);

REVOKE ALL ON public.space_docs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.space_docs TO authenticated;
GRANT ALL ON public.space_docs TO service_role;
REVOKE ALL ON public.doc_versions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.doc_versions TO authenticated;
GRANT ALL ON public.doc_versions TO service_role;
REVOKE ALL ON public.doc_templates FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.doc_templates TO authenticated;
GRANT ALL ON public.doc_templates TO service_role;
REVOKE ALL ON public.doc_links FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.doc_links TO authenticated;
GRANT ALL ON public.doc_links TO service_role;
REVOKE ALL ON public.doc_activity FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.doc_activity TO authenticated;
GRANT ALL ON public.doc_activity TO service_role;
REVOKE ALL ON public.doc_uploads FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.doc_uploads TO service_role;
ALTER TABLE public.doc_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doc_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doc_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doc_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doc_uploads ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.doc_chain_visible(_doc uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 WITH RECURSIVE chain AS (SELECT id,parent_id,client_visible,1 AS lvl FROM public.space_docs WHERE id=_doc UNION ALL SELECT p.id,p.parent_id,p.client_visible,chain.lvl+1 FROM public.space_docs p JOIN chain ON p.id=chain.parent_id WHERE chain.lvl<10)
 SELECT EXISTS(SELECT 1 FROM chain) AND NOT EXISTS(SELECT 1 FROM chain WHERE NOT client_visible)
$$;
REVOKE ALL ON FUNCTION public.doc_chain_visible(uuid) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.doc_access(_doc uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM public.space_docs d WHERE d.id=_doc AND public.workspace_access(d.org_id,d.space_id) AND (public.workspace_role(d.org_id)<>'guest' OR (public.chat_guest_space(d.org_id,d.space_id,auth.uid()) AND public.doc_chain_visible(d.id))))
$$;
REVOKE ALL ON FUNCTION public.doc_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.doc_access(uuid) TO authenticated, service_role;

CREATE POLICY docs_read ON public.space_docs FOR SELECT TO authenticated USING(public.doc_access(id));
CREATE POLICY doc_versions_read ON public.doc_versions FOR SELECT TO authenticated USING(public.doc_access(doc_id) AND (client_visible OR public.workspace_role(org_id)<>'guest'));
CREATE POLICY doc_templates_read ON public.doc_templates FOR SELECT TO authenticated USING(org_id IS NULL OR public.workspace_role(org_id) IN ('owner','admin','manager','member'));
CREATE POLICY doc_links_read ON public.doc_links FOR SELECT TO authenticated USING(public.doc_access(doc_id) AND (task_id IS NULL OR public.task_access(task_id)) AND (target_doc_id IS NULL OR public.doc_access(target_doc_id)));
CREATE POLICY doc_activity_read ON public.doc_activity FOR SELECT TO authenticated USING(public.doc_access(doc_id));

-- Allowlist validator for editor JSON. Mirrors src/lib/docs.ts validateDocBody; the database is authoritative.
CREATE OR REPLACE FUNCTION public.doc_check_node(_n jsonb,_org uuid,_space uuid,_depth integer) RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
DECLARE t text; a jsonb; k text; child jsonb; m jsonb; ma jsonb; total integer:=1; allowed text[]; id_text text; href text;
BEGIN
 IF _depth>40 THEN RAISE EXCEPTION 'Document nesting is too deep'; END IF;
 IF jsonb_typeof(_n) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid document node'; END IF;
 t:=_n->>'type';
 IF t IS NULL OR NOT (t=ANY(ARRAY['doc','paragraph','heading','bulletList','orderedList','listItem','taskList','taskItem','blockquote','codeBlock','horizontalRule','hardBreak','image','table','tableRow','tableHeader','tableCell','text','mention','taskLink','docLink'])) THEN RAISE EXCEPTION 'Unsupported document node: %',left(coalesce(t,'unknown'),40); END IF;
 IF (_depth=0)<>(t='doc') THEN RAISE EXCEPTION 'Document root must be a doc node'; END IF;
 FOR k IN SELECT jsonb_object_keys(_n) LOOP
  IF NOT (k=ANY(CASE WHEN t='text' THEN ARRAY['type','text','marks'] ELSE ARRAY['type','attrs','content'] END)) THEN RAISE EXCEPTION 'Unsupported document field: %',left(k,40); END IF;
 END LOOP;
 a:=coalesce(nullif(_n->'attrs','null'::jsonb),'{}'::jsonb);
 IF jsonb_typeof(a)<>'object' THEN RAISE EXCEPTION 'Invalid node attributes'; END IF;
 allowed:=CASE t WHEN 'heading' THEN ARRAY['level'] WHEN 'orderedList' THEN ARRAY['start','type'] WHEN 'taskItem' THEN ARRAY['checked'] WHEN 'codeBlock' THEN ARRAY['language'] WHEN 'image' THEN ARRAY['src','alt','title','width','height'] WHEN 'tableCell' THEN ARRAY['colspan','rowspan','colwidth','align'] WHEN 'tableHeader' THEN ARRAY['colspan','rowspan','colwidth','align'] WHEN 'mention' THEN ARRAY['id','label','mentionSuggestionChar'] WHEN 'taskLink' THEN ARRAY['id','label','mentionSuggestionChar'] WHEN 'docLink' THEN ARRAY['id','label','mentionSuggestionChar'] ELSE ARRAY[]::text[] END;
 FOR k IN SELECT jsonb_object_keys(a) LOOP IF NOT (k=ANY(allowed)) THEN RAISE EXCEPTION 'Unsupported attribute % on %',left(k,40),t; END IF; END LOOP;
 IF EXISTS(SELECT 1 FROM jsonb_each(a) e WHERE jsonb_typeof(e.value) NOT IN ('string','number','boolean','null') AND NOT (e.key='colwidth' AND jsonb_typeof(e.value)='array')) THEN RAISE EXCEPTION 'Invalid attribute value'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(a) e WHERE jsonb_typeof(e.value)='string' AND length(e.value#>>'{}')>500) THEN RAISE EXCEPTION 'Attribute value too long'; END IF;
 IF t='heading' AND coalesce(a->>'level','') NOT IN ('1','2','3') THEN RAISE EXCEPTION 'Headings must be level 1 to 3'; END IF;
 IF t='orderedList' AND (coalesce(jsonb_typeof(a->'start'),'null') NOT IN ('number','null') OR coalesce(a->>'type','1') NOT IN ('1','a','A','i','I')) THEN RAISE EXCEPTION 'Invalid ordered list'; END IF;
 IF t='taskItem' AND coalesce(jsonb_typeof(a->'checked'),'null') NOT IN ('boolean','null') THEN RAISE EXCEPTION 'Invalid task item'; END IF;
 IF t='codeBlock' AND a->>'language' IS NOT NULL AND (jsonb_typeof(a->'language')<>'string' OR a->>'language' !~ '^[A-Za-z0-9+#._-]{1,30}$') THEN RAISE EXCEPTION 'Invalid code language'; END IF;
 IF t='image' THEN
  IF jsonb_typeof(a->'src') IS DISTINCT FROM 'string' OR (a->>'src') !~ ('^'||_org::text||'/docs/[0-9a-f-]{36}/[0-9a-f-]{36}-[A-Za-z0-9._-]{1,180}$') OR NOT EXISTS(SELECT 1 FROM public.doc_uploads f WHERE f.path=a->>'src' AND f.org_id=_org AND f.attached_at IS NOT NULL) THEN RAISE EXCEPTION 'Images must be uploaded workspace files from this organization'; END IF;
  IF coalesce(jsonb_typeof(a->'width'),'null') NOT IN ('number','null') OR coalesce(jsonb_typeof(a->'height'),'null') NOT IN ('number','null') OR coalesce(jsonb_typeof(a->'alt'),'null') NOT IN ('string','null') OR coalesce(jsonb_typeof(a->'title'),'null') NOT IN ('string','null') THEN RAISE EXCEPTION 'Invalid image attributes'; END IF;
 END IF;
 IF t IN ('tableCell','tableHeader') THEN
  IF coalesce(jsonb_typeof(a->'colspan'),'null') NOT IN ('number','null') OR coalesce(jsonb_typeof(a->'rowspan'),'null') NOT IN ('number','null') OR coalesce((a->>'colspan')::numeric,1) NOT BETWEEN 1 AND 50 OR coalesce((a->>'rowspan')::numeric,1) NOT BETWEEN 1 AND 50 OR coalesce(a->>'align','left') NOT IN ('left','center','right') OR (jsonb_typeof(a->'colwidth')='array' AND (jsonb_array_length(a->'colwidth')>50 OR EXISTS(SELECT 1 FROM jsonb_array_elements(a->'colwidth') w WHERE jsonb_typeof(w) NOT IN ('number','null')))) THEN RAISE EXCEPTION 'Invalid table cell'; END IF;
 END IF;
 IF t IN ('mention','taskLink','docLink') THEN
  IF _space IS NULL THEN RAISE EXCEPTION 'Mentions are not allowed in templates'; END IF;
  id_text:=a->>'id';
  IF jsonb_typeof(a->'id') IS DISTINCT FROM 'string' OR id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'Invalid mention'; END IF;
  IF coalesce(jsonb_typeof(a->'label'),'null') NOT IN ('string','null') OR coalesce(jsonb_typeof(a->'mentionSuggestionChar'),'null') NOT IN ('string','null') OR length(coalesce(a->>'label',''))>200 THEN RAISE EXCEPTION 'Invalid mention label'; END IF;
  IF t='mention' THEN IF NOT public.work_person_access(_org,_space,id_text::uuid,true) THEN RAISE EXCEPTION 'Mentioned people need space access'; END IF; END IF;
  IF t='taskLink' THEN IF NOT EXISTS(SELECT 1 FROM public.tasks x WHERE x.id=id_text::uuid AND x.org_id=_org AND public.task_access(x.id)) THEN RAISE EXCEPTION 'Linked tasks must be accessible in this organization'; END IF; END IF;
  IF t='docLink' THEN IF NOT EXISTS(SELECT 1 FROM public.space_docs x WHERE x.id=id_text::uuid AND x.org_id=_org AND public.doc_access(x.id)) THEN RAISE EXCEPTION 'Linked pages must be accessible in this organization'; END IF; END IF;
 END IF;
 IF t='text' THEN
  IF jsonb_typeof(_n->'text') IS DISTINCT FROM 'string' OR length(_n->>'text') NOT BETWEEN 1 AND 20000 THEN RAISE EXCEPTION 'Invalid text node'; END IF;
  IF _n ? 'marks' THEN
   IF jsonb_typeof(_n->'marks')<>'array' OR jsonb_array_length(_n->'marks')>10 THEN RAISE EXCEPTION 'Invalid text marks'; END IF;
   FOR m IN SELECT value FROM jsonb_array_elements(_n->'marks') LOOP
    IF jsonb_typeof(m)<>'object' OR NOT (coalesce(m->>'type','')=ANY(ARRAY['bold','italic','underline','strike','code','link'])) THEN RAISE EXCEPTION 'Unsupported text mark: %',left(coalesce(m->>'type','unknown'),40); END IF;
    IF EXISTS(SELECT 1 FROM jsonb_object_keys(m) x WHERE x NOT IN ('type','attrs')) THEN RAISE EXCEPTION 'Unsupported mark field'; END IF;
    ma:=coalesce(nullif(m->'attrs','null'::jsonb),'{}'::jsonb);
    IF jsonb_typeof(ma)<>'object' THEN RAISE EXCEPTION 'Invalid mark attributes'; END IF;
    IF m->>'type'<>'link' AND ma<>'{}'::jsonb THEN RAISE EXCEPTION 'Unsupported mark attributes'; END IF;
    IF m->>'type'='link' THEN
     IF EXISTS(SELECT 1 FROM jsonb_each(ma) e WHERE e.key NOT IN ('href','target','rel','class','title') OR jsonb_typeof(e.value) NOT IN ('string','null')) THEN RAISE EXCEPTION 'Unsupported link attributes'; END IF;
     href:=trim(coalesce(ma->>'href',''));
     IF jsonb_typeof(ma->'href') IS DISTINCT FROM 'string' OR href !~* '^(https?://|mailto:)' OR length(href)>2000 OR href ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'Links must use http, https or mailto'; END IF;
     IF coalesce(ma->>'target','_blank')<>'_blank' OR coalesce(ma->>'rel','') !~ '^[a-z ]{0,100}$' OR ma->>'class' IS NOT NULL OR length(coalesce(ma->>'title',''))>300 THEN RAISE EXCEPTION 'Unsupported link attributes'; END IF;
    END IF;
   END LOOP;
  END IF;
 END IF;
 IF _n ? 'content' THEN
  IF jsonb_typeof(_n->'content')<>'array' OR jsonb_array_length(_n->'content')>5000 THEN RAISE EXCEPTION 'Invalid node content'; END IF;
  IF t IN ('image','horizontalRule','hardBreak','mention','taskLink','docLink') AND jsonb_array_length(_n->'content')>0 THEN RAISE EXCEPTION 'Leaf nodes cannot have content'; END IF;
  FOR child IN SELECT value FROM jsonb_array_elements(_n->'content') LOOP
   total:=total+public.doc_check_node(child,_org,_space,_depth+1);
   IF total>20000 THEN RAISE EXCEPTION 'Document has too many blocks'; END IF;
  END LOOP;
 END IF;
 RETURN total;
END $$;
REVOKE ALL ON FUNCTION public.doc_check_node(jsonb,uuid,uuid,integer) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.doc_validate_body(_body jsonb,_org uuid,_space uuid) RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF _body IS NULL OR jsonb_typeof(_body)<>'object' THEN RAISE EXCEPTION 'Document body must be editor JSON'; END IF;
 IF octet_length(_body::text)>512000 THEN RAISE EXCEPTION 'Document is larger than 500 KB'; END IF;
 PERFORM public.doc_check_node(_body,_org,_space,0);
END $$;
REVOKE ALL ON FUNCTION public.doc_validate_body(jsonb,uuid,uuid) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.doc_body_text(_body jsonb) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT left(coalesce(string_agg(x #>> '{}',' '),''),200000) FROM jsonb_path_query(_body,'strict $.** ? (@.type == "text").text') x WHERE jsonb_typeof(x)='string'
$$;
REVOKE ALL ON FUNCTION public.doc_body_text(jsonb) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.doc_node_ids(_body jsonb,_type text) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path=public AS $$
 SELECT coalesce(array_agg(DISTINCT n->'attrs'->>CASE WHEN _type='image' THEN 'src' ELSE 'id' END) FILTER (WHERE n->'attrs'->>CASE WHEN _type='image' THEN 'src' ELSE 'id' END IS NOT NULL),'{}') FROM jsonb_path_query(_body,'strict $.**') n WHERE jsonb_typeof(n)='object' AND n->>'type'=_type
$$;
REVOKE ALL ON FUNCTION public.doc_node_ids(jsonb,text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.doc_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE p public.space_docs; pd integer:=0; h integer:=1; cyc boolean:=false;
BEGIN
 NEW.title:=trim(regexp_replace(regexp_replace(coalesce(NEW.title,''),'<[^>]*>','','g'),'[\x01-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]','','g'));
 NEW.icon:=nullif(trim(coalesce(NEW.icon,'')),'');
 IF NEW.icon IS NOT NULL AND (char_length(NEW.icon)>16 OR NEW.icon ~ '[A-Za-z0-9<>&"''`[:space:][:cntrl:]]') THEN RAISE EXCEPTION 'Icon must be a single emoji'; END IF;
 IF TG_OP='INSERT' OR NEW.body_json IS DISTINCT FROM OLD.body_json THEN
  PERFORM public.doc_validate_body(NEW.body_json,NEW.org_id,NEW.space_id);
  NEW.body_text:=public.doc_body_text(NEW.body_json);
  NEW.image_paths:=public.doc_node_ids(NEW.body_json,'image');
 ELSE NEW.body_text:=OLD.body_text; NEW.image_paths:=OLD.image_paths; END IF;
 IF TG_OP='INSERT' OR NEW.parent_id IS DISTINCT FROM OLD.parent_id THEN
  IF NEW.parent_id IS NOT NULL THEN
   SELECT * INTO p FROM public.space_docs WHERE id=NEW.parent_id;
   IF p.id IS NULL OR p.org_id<>NEW.org_id OR p.space_id<>NEW.space_id OR p.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Parent page must be active in the same space'; END IF;
   WITH RECURSIVE up AS (SELECT s.id,s.parent_id,1 AS lvl FROM public.space_docs s WHERE s.id=NEW.parent_id UNION ALL SELECT s.id,s.parent_id,up.lvl+1 FROM public.space_docs s JOIN up ON s.id=up.parent_id WHERE up.lvl<10)
   SELECT max(lvl),coalesce(bool_or(id=NEW.id),false) INTO pd,cyc FROM up;
   IF cyc THEN RAISE EXCEPTION 'A page cannot be moved inside itself'; END IF;
  END IF;
  IF TG_OP='UPDATE' THEN
   WITH RECURSIVE down AS (SELECT s.id,1 AS lvl FROM public.space_docs s WHERE s.id=NEW.id UNION ALL SELECT s.id,down.lvl+1 FROM public.space_docs s JOIN down ON s.parent_id=down.id WHERE down.lvl<10)
   SELECT max(lvl) INTO h FROM down;
  END IF;
  IF coalesce(pd,0)+coalesce(h,1)>3 THEN RAISE EXCEPTION 'Pages can be nested at most 3 levels deep'; END IF;
 END IF;
 IF TG_OP='UPDATE' THEN
  IF (NEW.title,NEW.icon,NEW.body_json) IS DISTINCT FROM (OLD.title,OLD.icon,OLD.body_json) THEN NEW.updated_at:=now(); ELSE NEW.updated_at:=OLD.updated_at; NEW.updated_by:=OLD.updated_by; END IF;
 ELSE NEW.updated_at:=now(); NEW.updated_by:=coalesce(NEW.updated_by,NEW.created_by); END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.doc_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS doc_validate ON public.space_docs;
CREATE TRIGGER doc_validate BEFORE INSERT OR UPDATE ON public.space_docs FOR EACH ROW EXECUTE FUNCTION public.doc_guard();

CREATE OR REPLACE FUNCTION public.doc_change_notice() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d public.space_docs; was_visible boolean:=false; target uuid;
BEGIN
 IF TG_OP='DELETE' THEN d:=OLD; was_visible:=OLD.client_visible; ELSE d:=NEW; END IF;
 IF TG_OP='UPDATE' THEN was_visible:=OLD.client_visible; END IF;
 FOR target IN SELECT m.user_id FROM public.members m WHERE m.org_id=d.org_id AND public.work_person_access(d.org_id,d.space_id,m.user_id,true) AND (m.role<>'guest' OR was_visible OR (TG_OP<>'DELETE' AND public.doc_chain_visible(d.id))) LOOP
  PERFORM realtime.send(jsonb_build_object('docId',d.id,'spaceId',d.space_id),'doc_changed','workspace-chat:'||target::text,true);
 END LOOP;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.doc_change_notice() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS doc_notice ON public.space_docs;
CREATE TRIGGER doc_notice AFTER INSERT OR UPDATE OR DELETE ON public.space_docs FOR EACH ROW EXECUTE FUNCTION public.doc_change_notice();

-- Snapshot (at most one new version per doc per 2 minutes; the newest snapshot in the window is refreshed), links and body-free activity.
CREATE OR REPLACE FUNCTION public.doc_after_write(_doc uuid,_actor uuid,_force boolean,_kind text) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d public.space_docs; v public.doc_versions; nv integer;
BEGIN
 SELECT * INTO d FROM public.space_docs WHERE id=_doc;
 SELECT * INTO v FROM public.doc_versions WHERE doc_id=d.id ORDER BY version DESC LIMIT 1 FOR UPDATE;
 IF NOT _force AND v.id IS NOT NULL AND v.created_at>now()-interval '2 minutes' THEN
  UPDATE public.doc_versions SET title=d.title,body_json=d.body_json,image_paths=d.image_paths,client_visible=d.client_visible,author_id=_actor WHERE id=v.id; nv:=v.version;
 ELSE
  nv:=coalesce(v.version,0)+1;
  INSERT INTO public.doc_versions(doc_id,org_id,version,title,body_json,image_paths,client_visible,author_id) VALUES(d.id,d.org_id,nv,d.title,d.body_json,d.image_paths,d.client_visible,_actor);
  DELETE FROM public.doc_versions WHERE doc_id=d.id AND version<=nv-50;
  INSERT INTO public.doc_activity(doc_id,org_id,actor_id,kind) VALUES(d.id,d.org_id,_actor,_kind);
 END IF;
 DELETE FROM public.doc_links WHERE doc_id=d.id;
 INSERT INTO public.doc_links(doc_id,org_id,task_id) SELECT d.id,d.org_id,x::uuid FROM unnest(public.doc_node_ids(d.body_json,'taskLink')) x ON CONFLICT DO NOTHING;
 INSERT INTO public.doc_links(doc_id,org_id,target_doc_id) SELECT d.id,d.org_id,x::uuid FROM unnest(public.doc_node_ids(d.body_json,'docLink')) x ON CONFLICT DO NOTHING;
 RETURN nv;
END $$;
REVOKE ALL ON FUNCTION public.doc_after_write(uuid,uuid,boolean,text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.doc_command(_action text,_data jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE u uuid:=auth.uid(); d public.space_docs; prev public.space_docs; v public.doc_versions; tpl public.doc_templates; ticket public.doc_uploads; oid uuid; sid uuid; r text; item uuid; n integer; body jsonb; ext text; mime text; path_name text; conflict boolean:=false; did uuid; nv integer; parent uuid;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 IF _data IS NULL OR jsonb_typeof(_data)<>'object' THEN RAISE EXCEPTION 'Invalid input'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(_data) e WHERE e.key='ids' AND (jsonb_typeof(e.value)<>'array' OR jsonb_array_length(e.value)>200)) THEN RAISE EXCEPTION 'Too many pages to reorder'; END IF;
 did:=nullif(_data->>'docId','')::uuid; mime:=_data->>'mime';
 IF _action IN ('template_save','template_archive') THEN
  IF nullif(_data->>'templateId','') IS NOT NULL THEN
   SELECT * INTO tpl FROM public.doc_templates WHERE id=(_data->>'templateId')::uuid FOR UPDATE;
   IF tpl.id IS NULL OR tpl.org_id IS NULL THEN RAISE EXCEPTION 'Built-in templates cannot be changed'; END IF;
   oid:=tpl.org_id;
  ELSE oid:=(_data->>'orgId')::uuid; END IF;
  r:=public.workspace_role(oid);
  IF r IS NULL OR r NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Manager permission required'; END IF;
  IF NOT coalesce((public.consume_rate_limit(u::text,'doc_write',60,60)->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Document rate limit exceeded'; END IF;
  IF _action='template_archive' THEN UPDATE public.doc_templates SET archived_at=now() WHERE id=tpl.id; RETURN jsonb_build_object('id',tpl.id); END IF;
  body:=_data->'bodyJson'; PERFORM public.doc_validate_body(body,oid,NULL);
  IF tpl.id IS NULL THEN INSERT INTO public.doc_templates(org_id,name,body_json,created_by) VALUES(oid,trim(_data->>'name'),body,u) RETURNING id INTO item;
  ELSE UPDATE public.doc_templates SET name=trim(_data->>'name'),body_json=body WHERE id=tpl.id; item:=tpl.id; END IF;
  RETURN jsonb_build_object('id',item);
 END IF;
 IF _action='restore_version' THEN SELECT * INTO v FROM public.doc_versions WHERE id=(_data->>'versionId')::uuid; did:=v.doc_id; END IF;
 IF did IS NOT NULL THEN
  SELECT * INTO d FROM public.space_docs WHERE id=did FOR UPDATE;
  IF d.id IS NULL OR NOT public.doc_access(d.id) THEN RAISE EXCEPTION 'Document access denied'; END IF;
  oid:=d.org_id; sid:=d.space_id;
 ELSE oid:=(_data->>'orgId')::uuid; sid:=(_data->>'spaceId')::uuid; END IF;
 r:=public.workspace_role(oid);
 IF r IS NULL OR NOT public.workspace_access(oid,sid) THEN RAISE EXCEPTION 'Space access denied'; END IF;
 IF r='guest' THEN RAISE EXCEPTION 'Guests cannot change documents'; END IF;
 IF _action IN ('archive','unarchive','visibility') AND r NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Manager permission required'; END IF;
 IF _action<>'unarchive' AND d.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Archived documents are read-only'; END IF;
 IF NOT coalesce((public.consume_rate_limit(u::text,CASE WHEN _action IN ('create','save','restore_version') THEN 'doc_save' WHEN _action='upload' THEN 'doc_upload' ELSE 'doc_write' END,CASE WHEN _action IN ('create','save','restore_version') THEN 30 WHEN _action='upload' THEN 30 ELSE 60 END,CASE WHEN _action='upload' THEN 3600 ELSE 60 END)->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Document rate limit exceeded'; END IF;
 IF _action='create' THEN
  IF coalesce((_data->>'clientVisible')::boolean,false) AND r NOT IN ('owner','admin','manager') THEN RAISE EXCEPTION 'Manager permission required to share with clients'; END IF;
  body:=_data->'bodyJson';
  IF nullif(_data->>'templateId','') IS NOT NULL THEN
   SELECT * INTO tpl FROM public.doc_templates WHERE id=(_data->>'templateId')::uuid AND archived_at IS NULL AND (org_id IS NULL OR org_id=oid);
   IF tpl.id IS NULL THEN RAISE EXCEPTION 'Template unavailable'; END IF;
   body:=tpl.body_json;
  END IF;
  parent:=nullif(_data->>'parentId','')::uuid;
  INSERT INTO public.space_docs(org_id,space_id,parent_id,title,icon,body_json,client_visible,position,created_by,updated_by)
  VALUES(oid,sid,parent,coalesce(nullif(trim(_data->>'title'),''),tpl.name,'Untitled'),nullif(_data->>'icon',''),coalesce(body,'{"type":"doc","content":[]}'::jsonb),coalesce((_data->>'clientVisible')::boolean,false),coalesce((_data->>'position')::numeric,(SELECT coalesce(max(position),0)+1024 FROM public.space_docs WHERE space_id=sid AND parent_id IS NOT DISTINCT FROM parent)),u,u) RETURNING * INTO d;
  nv:=public.doc_after_write(d.id,u,true,'created');
  RETURN jsonb_build_object('id',d.id,'updated_at',d.updated_at,'version',nv);
 ELSIF _action='save' THEN
  prev:=d;
  conflict:=nullif(_data->>'baseUpdatedAt','') IS NOT NULL AND prev.updated_by IS DISTINCT FROM u AND prev.updated_at>(_data->>'baseUpdatedAt')::timestamptz;
  UPDATE public.space_docs SET title=CASE WHEN _data ? 'title' THEN _data->>'title' ELSE title END,icon=CASE WHEN _data ? 'icon' THEN nullif(_data->>'icon','') ELSE icon END,body_json=CASE WHEN _data ? 'bodyJson' THEN _data->'bodyJson' ELSE body_json END,updated_by=u WHERE id=d.id RETURNING * INTO d;
  nv:=public.doc_after_write(d.id,u,false,'edited');
  RETURN jsonb_build_object('id',d.id,'updated_at',d.updated_at,'version',nv,'conflict',conflict);
 ELSIF _action='move' THEN
  UPDATE public.space_docs SET parent_id=CASE WHEN _data ? 'parentId' THEN nullif(_data->>'parentId','')::uuid ELSE parent_id END,position=coalesce((_data->>'position')::numeric,position) WHERE id=d.id;
  INSERT INTO public.doc_activity(doc_id,org_id,actor_id,kind) VALUES(d.id,oid,u,'moved');
 ELSIF _action='reorder' THEN
  n:=0; parent:=nullif(_data->>'parentId','')::uuid;
  FOR item IN SELECT value::uuid FROM jsonb_array_elements_text(_data->'ids') LOOP
   UPDATE public.space_docs SET position=n*1024 WHERE id=item AND org_id=oid AND space_id=sid AND archived_at IS NULL AND parent_id IS NOT DISTINCT FROM parent;
   IF NOT FOUND THEN RAISE EXCEPTION 'Reorder scope denied'; END IF; n:=n+1;
  END LOOP;
 ELSIF _action IN ('archive','unarchive') THEN
  IF _action='unarchive' AND d.parent_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.space_docs WHERE id=d.parent_id AND archived_at IS NOT NULL) THEN RAISE EXCEPTION 'Restore the parent page first'; END IF;
  WITH RECURSIVE sub AS (SELECT id,1 AS lvl FROM public.space_docs WHERE id=d.id UNION ALL SELECT s.id,sub.lvl+1 FROM public.space_docs s JOIN sub ON s.parent_id=sub.id WHERE sub.lvl<10)
  UPDATE public.space_docs SET archived_at=CASE WHEN _action='archive' THEN coalesce(archived_at,now()) END WHERE id IN (SELECT id FROM sub);
  INSERT INTO public.doc_activity(doc_id,org_id,actor_id,kind) VALUES(d.id,oid,u,CASE WHEN _action='archive' THEN 'archived' ELSE 'unarchived' END);
 ELSIF _action='visibility' THEN
  UPDATE public.space_docs SET client_visible=coalesce((_data->>'clientVisible')::boolean,false) WHERE id=d.id;
  -- Guests only ever see snapshots taken while the page was shared, so sharing takes a fresh snapshot.
  IF coalesce((_data->>'clientVisible')::boolean,false) THEN PERFORM public.doc_after_write(d.id,u,true,'visibility');
  ELSE INSERT INTO public.doc_activity(doc_id,org_id,actor_id,kind) VALUES(d.id,oid,u,'visibility'); END IF;
 ELSIF _action='restore_version' THEN
  UPDATE public.space_docs SET title=v.title,body_json=v.body_json,updated_by=u WHERE id=d.id RETURNING * INTO d;
  nv:=public.doc_after_write(d.id,u,true,'restored');
  RETURN jsonb_build_object('id',d.id,'updated_at',d.updated_at,'version',nv);
 ELSIF _action='upload' THEN
  ext:=lower(substring(_data->>'name' from '\.([^.]+)$'));
  IF (_data->>'name') !~ '^[a-zA-Z0-9._-]{1,180}$' OR ext IS NULL OR NOT (CASE ext WHEN 'png' THEN mime='image/png' WHEN 'jpg' THEN mime='image/jpeg' WHEN 'jpeg' THEN mime='image/jpeg' WHEN 'gif' THEN mime='image/gif' WHEN 'webp' THEN mime='image/webp' WHEN 'avif' THEN mime='image/avif' ELSE false END) OR NOT ((_data->>'size')::bigint BETWEEN 1 AND 26214400) THEN RAISE EXCEPTION 'Images must be PNG, JPEG, GIF, WebP or AVIF up to 25 MB'; END IF;
  path_name:=oid::text||'/docs/'||d.id::text||'/'||gen_random_uuid()::text||'-'||(_data->>'name');
  INSERT INTO public.doc_uploads(path,org_id,doc_id,user_id,name,mime,size) VALUES(path_name,oid,d.id,u,_data->>'name',mime,(_data->>'size')::bigint);
  RETURN jsonb_build_object('path',path_name);
 ELSIF _action='attach' THEN
  SELECT * INTO ticket FROM public.doc_uploads WHERE path=_data->>'path' FOR UPDATE;
  IF ticket.path IS NULL OR ticket.doc_id<>d.id OR ticket.user_id<>u OR ticket.expires_at<=now() OR ticket.attached_at IS NOT NULL THEN RAISE EXCEPTION 'Upload ticket denied'; END IF;
  IF NOT EXISTS(SELECT 1 FROM storage.objects o WHERE o.bucket_id='workspace-files' AND o.name=ticket.path AND (o.metadata->>'size')::bigint=ticket.size AND o.metadata->>'mimetype'=ticket.mime) THEN RAISE EXCEPTION 'Uploaded file metadata mismatch'; END IF;
  UPDATE public.doc_uploads SET attached_at=now() WHERE path=ticket.path;
  INSERT INTO public.doc_activity(doc_id,org_id,actor_id,kind) VALUES(d.id,oid,u,'image_added');
  RETURN jsonb_build_object('path',ticket.path);
 ELSE RAISE EXCEPTION 'Unknown document action'; END IF;
 RETURN jsonb_build_object('id',coalesce(d.id,item));
END $$;
REVOKE ALL ON FUNCTION public.doc_command(text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.doc_command(text,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.doc_storage_upload(_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM public.doc_uploads f JOIN public.space_docs d ON d.id=f.doc_id WHERE f.path=_path AND split_part(_path,'/',1)=d.org_id::text AND split_part(_path,'/',2)='docs' AND split_part(_path,'/',3)=d.id::text AND array_length(string_to_array(_path,'/'),1)=4 AND f.user_id=auth.uid() AND f.expires_at>now() AND f.attached_at IS NULL AND d.archived_at IS NULL AND public.doc_access(d.id) AND public.workspace_role(d.org_id) IN ('owner','admin','manager','member'))
$$;
REVOKE ALL ON FUNCTION public.doc_storage_upload(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.doc_storage_upload(text) TO authenticated;
CREATE OR REPLACE FUNCTION public.doc_storage_read(_path text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT EXISTS(SELECT 1 FROM public.doc_uploads f WHERE f.path=_path AND f.attached_at IS NOT NULL AND split_part(_path,'/',1)=f.org_id::text AND split_part(_path,'/',2)='docs' AND (
  EXISTS(SELECT 1 FROM public.space_docs d WHERE d.org_id=f.org_id AND _path=ANY(d.image_paths) AND public.doc_access(d.id))
  OR EXISTS(SELECT 1 FROM public.doc_versions v WHERE v.org_id=f.org_id AND _path=ANY(v.image_paths) AND public.doc_access(v.doc_id) AND (v.client_visible OR public.workspace_role(v.org_id)<>'guest'))
  OR (f.user_id=auth.uid() AND public.doc_access(f.doc_id))))
$$;
REVOKE ALL ON FUNCTION public.doc_storage_read(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.doc_storage_read(text) TO authenticated;
DROP POLICY IF EXISTS workspace_doc_files_read ON storage.objects;
DROP POLICY IF EXISTS workspace_doc_files_upload ON storage.objects;
CREATE POLICY workspace_doc_files_read ON storage.objects FOR SELECT TO authenticated USING(bucket_id='workspace-files' AND public.doc_storage_read(name));
CREATE POLICY workspace_doc_files_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='workspace-files' AND public.doc_storage_upload(name));

-- Idempotent legacy copy: plain-text bodies become paragraphs; every doc gets a first version.
CREATE OR REPLACE FUNCTION public.doc_backfill_legacy() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE n integer;
BEGIN
 UPDATE public.space_docs d SET body_json=jsonb_build_object('type','doc','content',(SELECT coalesce(jsonb_agg(CASE WHEN l.line='' THEN jsonb_build_object('type','paragraph') ELSE jsonb_build_object('type','paragraph','content',jsonb_build_array(jsonb_build_object('type','text','text',left(l.line,20000)))) END ORDER BY l.ord),'[]'::jsonb) FROM unnest(string_to_array(replace(d.body,E'\r',''),E'\n')) WITH ORDINALITY AS l(line,ord))),updated_by=coalesce(d.updated_by,d.created_by)
 WHERE d.body<>'' AND d.body_json='{"type":"doc","content":[]}'::jsonb;
 GET DIAGNOSTICS n=ROW_COUNT;
 UPDATE public.space_docs SET updated_by=created_by WHERE updated_by IS NULL;
 INSERT INTO public.doc_versions(doc_id,org_id,version,title,body_json,image_paths,client_visible,author_id)
 SELECT d.id,d.org_id,1,d.title,d.body_json,d.image_paths,d.client_visible,d.created_by FROM public.space_docs d WHERE NOT EXISTS(SELECT 1 FROM public.doc_versions v WHERE v.doc_id=d.id) ON CONFLICT DO NOTHING;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.doc_backfill_legacy() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.doc_backfill_legacy() TO service_role;
SELECT public.doc_backfill_legacy();

INSERT INTO public.doc_templates(id,org_id,name,body_json) VALUES
('00000000-0000-4000-8000-00000000d001',NULL,'Meeting notes','{"type":"doc","content":[{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Meeting notes"}]},{"type":"paragraph","content":[{"type":"text","marks":[{"type":"bold"}],"text":"Date: "}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Attendees"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph"}]}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Agenda"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph"}]}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Decisions"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph"}]}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Action items"}]},{"type":"taskList","content":[{"type":"taskItem","attrs":{"checked":false},"content":[{"type":"paragraph"}]}]}]}'::jsonb),
('00000000-0000-4000-8000-00000000d002',NULL,'Project brief','{"type":"doc","content":[{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Project brief"}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Goal"}]},{"type":"paragraph"},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Scope"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph"}]}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Timeline"}]},{"type":"paragraph"},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Owners"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph"}]}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Success measures"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph"}]}]}]}'::jsonb),
('00000000-0000-4000-8000-00000000d003',NULL,'Client update','{"type":"doc","content":[{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Client update"}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Summary"}]},{"type":"paragraph"},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Completed this period"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph"}]}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Next up"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph"}]}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Needs from you"}]},{"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph"}]}]}]}'::jsonb),
('00000000-0000-4000-8000-00000000d004',NULL,'SOP','{"type":"doc","content":[{"type":"heading","attrs":{"level":2},"content":[{"type":"text","text":"Standard operating procedure"}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Purpose"}]},{"type":"paragraph"},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"When to use"}]},{"type":"paragraph"},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Steps"}]},{"type":"orderedList","attrs":{"start":1},"content":[{"type":"listItem","content":[{"type":"paragraph"}]}]},{"type":"heading","attrs":{"level":3},"content":[{"type":"text","text":"Checks"}]},{"type":"taskList","content":[{"type":"taskItem","attrs":{"checked":false},"content":[{"type":"paragraph"}]}]}]}'::jsonb)
ON CONFLICT(id) DO NOTHING;
