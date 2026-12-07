-- A NULL override means the workspace uses the built-in coaching rubric.
ALTER TABLE orgs ADD COLUMN scorecard_weights JSONB;
