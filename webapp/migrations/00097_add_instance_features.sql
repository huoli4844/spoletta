-- The experimental features super admins have turned on for the whole
-- instance (experimental.go), a row each: a row means the feature is on,
-- and turning it off deletes it. enabled_by is who turned it on, NULL
-- without sign-in, keeping no key, as instance_events' user_id keeps none.
-- These are above the projects, so they name none.

-- +goose Up
CREATE TABLE instance_features (
  feature VARCHAR(64) NOT NULL,
  enabled_by BIGINT DEFAULT NULL,
  enabled_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (feature)
);

-- Going down loses which experimental features were on, so every one is
-- off again.
-- +goose Down
-- As every migration since projects came in, going down is refused while a
-- project but Legacy is left, as going further down would lose which
-- project everything was in: the row inserted fails its check, which says
-- so.
DROP TEMPORARY TABLE IF EXISTS projects_down;
CREATE TEMPORARY TABLE projects_down (others BIGINT NOT NULL,
  CONSTRAINT `delete every project but Legacy before migrating down` CHECK (others = 0));
INSERT INTO projects_down SELECT COUNT(*) FROM projects WHERE id <> 1;
DROP TEMPORARY TABLE projects_down;

DROP TABLE instance_features;
