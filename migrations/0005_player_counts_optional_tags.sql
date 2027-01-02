-- players_step: every n-th number from players_min on (4, 8, 12 …); 1 = every number.
-- players_list: only these numbers, e.g. [8,10,11]; empty = the range applies.
ALTER TABLE exercises ADD COLUMN players_step INTEGER NOT NULL DEFAULT 1;
ALTER TABLE exercises ADD COLUMN players_list TEXT NOT NULL DEFAULT '[]';
-- Tags an exercise can have, but does not need to have.
ALTER TABLE exercises ADD COLUMN optional_tags TEXT NOT NULL DEFAULT '[]';
