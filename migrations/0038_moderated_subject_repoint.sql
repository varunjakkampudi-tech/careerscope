-- A moderated_subjects tombstone points at one actioned case with ON DELETE
-- CASCADE. Deleting that case (manual cleanup; erasure nulls references and
-- keeps cases) must not silently unhide a subject another actioned case
-- still hides. Before the delete, re-point the tombstone at a remaining
-- actioned case for the same subject, with that case's decider as hidden_by;
-- when none remains the cascade removes the tombstone as before.
CREATE OR REPLACE FUNCTION repoint_moderated_subject() RETURNS trigger AS $$
BEGIN
  UPDATE moderated_subjects AS tombstone
  SET case_id = remaining.id, hidden_by = remaining.decided_by, hidden_at = now()
  FROM (
    SELECT id, decided_by FROM moderation_cases
    WHERE subject_type = OLD.subject_type AND subject_id = OLD.subject_id
      AND id <> OLD.id AND status = 'actioned'
    ORDER BY decided_at ASC NULLS LAST, id ASC LIMIT 1
  ) AS remaining
  WHERE tombstone.case_id = OLD.id;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
DROP TRIGGER IF EXISTS moderation_cases_repoint_tombstone ON moderation_cases;--> statement-breakpoint
CREATE TRIGGER moderation_cases_repoint_tombstone
BEFORE DELETE ON moderation_cases
FOR EACH ROW EXECUTE FUNCTION repoint_moderated_subject();
