ALTER TABLE public.notifications DROP CONSTRAINT notifications_subject_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_subject_type_check CHECK (subject_type IN ('message','task','task_comment','doc','prospect'));
