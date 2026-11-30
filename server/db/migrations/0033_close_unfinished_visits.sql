-- Visits are no longer used: the app works with opportunities only. Visits that were started and never finished
-- are marked complete, so nothing is left waiting. A completed visit needs an outcome, so they get
-- "needs follow-up", and a note says they were closed this way. No visit and no opportunity is deleted.
UPDATE visit
   SET status = 'completed',
       outcome = 'follow_up_needed',
       completed_at = NOW(),
       updated_at = NOW(),
       notes = concat_ws(E'\n', NULLIF(notes, ''), 'Closed automatically: visits are no longer used.')
 WHERE status = 'draft';
