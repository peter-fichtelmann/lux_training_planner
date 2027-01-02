ALTER TABLE exercises ADD COLUMN created_by TEXT NOT NULL DEFAULT '';
-- Up to now only the last editor was stored; so far one person has saved all cards.
UPDATE exercises SET created_by = CASE WHEN id LIKE 'starter-%' THEN 'Startkarten' ELSE updated_by END;
