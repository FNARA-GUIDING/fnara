-- "Discard changes" puts the live version back into the draft. That is a save like any other, so the revision goes up and
-- an open editor cannot write over it. This says up to which revision there is nothing left to publish.
alter table public.content_items add column discarded_revision integer;
