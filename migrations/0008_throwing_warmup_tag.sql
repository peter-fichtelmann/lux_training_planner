-- The throwing warm-up only uses cards with this tag, no longer everything tagged "throwing".
INSERT INTO tags (key, label, created_by, created_at)
VALUES ('throwing_warmup', NULL, 'Startliste', '2027-01-02T00:00:00.000Z');

UPDATE exercises
SET tags = json_insert(tags, '$[#]', 'throwing_warmup'), version = version + 1
WHERE lower(trim(name)) = 'einwerfen';

-- Variants such as "Durch Hoops Einwerfen" can still be used in the main part as well.
UPDATE exercises
SET optional_tags = json_insert(optional_tags, '$[#]', 'throwing_warmup'), version = version + 1
WHERE lower(name) LIKE '%einwerfen%' AND lower(trim(name)) <> 'einwerfen';
