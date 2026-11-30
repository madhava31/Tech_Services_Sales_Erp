-- "Visit a company" saves a visit in one step, with no result chosen. A finished visit therefore no longer
-- needs an outcome (a draft still has none).
ALTER TABLE visit DROP CONSTRAINT visit_completion_consistent;
ALTER TABLE visit ADD CONSTRAINT visit_completion_consistent CHECK (
  (status = 'draft' AND completed_at IS NULL AND outcome IS NULL)
  OR (status = 'completed' AND completed_at IS NOT NULL)
);

-- There is no "finish later" step any more: visits left unfinished are marked complete, with no result.
-- No visit is deleted.
UPDATE visit SET status = 'completed', completed_at = NOW(), updated_at = NOW() WHERE status = 'draft';
