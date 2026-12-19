-- Every lead has an owner. Leads saved before this rule with nobody assigned go to
-- their team's manager (first by name), or to the first admin when the team has no
-- active manager. Nothing is deleted.
UPDATE `leads` AS l
SET l.`assigned_agent_id` = COALESCE(
  (SELECT u.`id` FROM `users` AS u
    WHERE u.`team_id` = l.`team_id` AND u.`role` = 'manager' AND u.`active` = 1
    ORDER BY u.`name`, u.`id` LIMIT 1),
  (SELECT a.`id` FROM `users` AS a
    WHERE a.`role` = 'admin' AND a.`active` = 1
    ORDER BY a.`created_at`, a.`id` LIMIT 1)
)
WHERE l.`assigned_agent_id` IS NULL;
