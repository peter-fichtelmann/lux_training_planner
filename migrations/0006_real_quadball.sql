-- Marks the real game, which the planner prefers as the last game of a training.
ALTER TABLE exercises ADD COLUMN real_quadball INTEGER NOT NULL DEFAULT 0;
UPDATE exercises SET real_quadball = 1, version = version + 1 WHERE id = 'starter-23';
