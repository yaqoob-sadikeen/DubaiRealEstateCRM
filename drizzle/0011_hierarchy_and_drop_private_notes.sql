-- Private notes were removed from the app; their stored text is deleted for good.
DROP TABLE `private_notes`;
--> statement-breakpoint
-- One manager per team. A manager who shares a team with an earlier manager (or
-- has no team) gets a team of their own, whose id is their user id (unique, and it
-- lets the next statements find them). Their agents stay with the first manager.
INSERT INTO `teams` (`id`, `name`)
SELECT u.`id`, LEFT(CONCAT(u.`name`, '’s team'), 120)
FROM `users` AS u
WHERE u.`role` = 'manager'
  AND NOT EXISTS (SELECT 1 FROM `teams` AS t WHERE t.`id` = u.`id`)
  AND (
    u.`team_id` IS NULL
    OR EXISTS (
      SELECT 1 FROM `users` AS o
      WHERE o.`team_id` = u.`team_id` AND o.`role` = 'manager'
        AND (o.`created_at` < u.`created_at` OR (o.`created_at` = u.`created_at` AND o.`id` < u.`id`))
    )
  );
--> statement-breakpoint
-- Clients those managers owned in the shared team stay there, with its first manager.
UPDATE `leads` AS l
JOIN `users` AS u ON u.`id` = l.`assigned_agent_id` AND u.`role` = 'manager' AND u.`team_id` = l.`team_id`
JOIN `teams` AS mine ON mine.`id` = u.`id`
SET l.`assigned_agent_id` = (
  SELECT f.`id` FROM `users` AS f
  WHERE f.`team_id` = l.`team_id` AND f.`role` = 'manager' AND f.`id` <> u.`id`
  ORDER BY f.`created_at`, f.`id` LIMIT 1
);
--> statement-breakpoint
UPDATE `crm_tasks` AS k
JOIN `users` AS u ON u.`id` = k.`assignee_id` AND u.`role` = 'manager' AND u.`team_id` = k.`team_id`
JOIN `teams` AS mine ON mine.`id` = u.`id`
SET k.`assignee_id` = (
  SELECT f.`id` FROM `users` AS f
  WHERE f.`team_id` = k.`team_id` AND f.`role` = 'manager' AND f.`id` <> u.`id`
  ORDER BY f.`created_at`, f.`id` LIMIT 1
)
WHERE k.`status` = 'open';
--> statement-breakpoint
UPDATE `users` AS u
JOIN `teams` AS mine ON mine.`id` = u.`id`
SET u.`team_id` = u.`id`
WHERE u.`role` = 'manager';
--> statement-breakpoint
-- Admins own no leads: give theirs to the team's manager (or its first agent).
UPDATE `leads` AS l
JOIN `users` AS a ON a.`id` = l.`assigned_agent_id` AND a.`role` = 'admin'
SET l.`assigned_agent_id` = COALESCE(
  (SELECT m.`id` FROM `users` AS m WHERE m.`team_id` = l.`team_id` AND m.`role` = 'manager' AND m.`active` = 1
    ORDER BY m.`created_at`, m.`id` LIMIT 1),
  (SELECT g.`id` FROM `users` AS g WHERE g.`team_id` = l.`team_id` AND g.`role` = 'agent' AND g.`active` = 1
    ORDER BY g.`created_at`, g.`id` LIMIT 1),
  l.`assigned_agent_id`
);
