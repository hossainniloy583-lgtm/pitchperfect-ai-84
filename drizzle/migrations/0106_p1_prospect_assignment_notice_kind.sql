-- Allow the new body-free prospect assignment notice added by P1.
ALTER TABLE public.notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('mention','dm','thread_reply','task_assigned','task_due','task_comment','task_status','doc_mention','doc_shared','prospect_assigned'));
