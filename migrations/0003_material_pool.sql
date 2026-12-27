-- The materials trainers can choose from. Names are keys from shared/materials.ts or free text.
CREATE TABLE materials (
  name       TEXT PRIMARY KEY COLLATE NOCASE,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Headbands, bibs, mats and stopwatch are no longer tracked; snitch is now called flagset.
UPDATE exercises
SET version = version + 1,
    materials = (
      SELECT json_group_array(json(
        CASE WHEN json_extract(m.value, '$.name') = 'snitch'
          THEN json_set(m.value, '$.name', 'flagset') ELSE m.value END))
      FROM json_each(exercises.materials) AS m
      WHERE json_extract(m.value, '$.name') NOT IN ('headbands', 'bibs', 'mats', 'stopwatch'))
WHERE EXISTS (
  SELECT 1 FROM json_each(exercises.materials) AS m
  WHERE json_extract(m.value, '$.name') IN ('headbands', 'bibs', 'mats', 'stopwatch', 'snitch'));

INSERT INTO materials (name, created_by, created_at)
SELECT value, 'Startliste', '2026-12-27T00:00:00.000Z'
FROM json_each('["sticks","hoop","hoopset","volleyball","dodgeball","flagset","cones","agility_ladder","tackle_pad"]');

-- Free text that trainers already used on cards becomes available to everyone.
INSERT OR IGNORE INTO materials (name, created_by, created_at)
SELECT DISTINCT json_extract(m.value, '$.name'), 'Startliste', '2026-12-27T00:00:00.000Z'
FROM exercises, json_each(exercises.materials) AS m;
