-- The tags trainers can use. Cards store the key, so a renamed tag changes everywhere.
CREATE TABLE tags (
  key        TEXT PRIMARY KEY,
  label      TEXT UNIQUE COLLATE NOCASE, -- NULL: built-in name, translated by the app
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
INSERT INTO tags (key, label, created_by, created_at)
SELECT value, NULL, 'Startliste', '2026-12-27T00:00:00.000Z'
FROM json_each('["chaser","beater","seeker","beginner","throwing","longshots","physical","body_contact_with_ground","warmup","agility_ladder","relay","game","finisher"]');
