-- Preparation that only makes sense directly before an exercise with body contact (tag "physical").
ALTER TABLE exercises ADD COLUMN before_contact INTEGER NOT NULL DEFAULT 0;
UPDATE exercises SET before_contact = 1, version = version + 1 WHERE id = 'starter-11';
