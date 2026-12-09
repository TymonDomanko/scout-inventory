-- Every account has an email address (asked at sign-up; existing accounts are asked on next visit).
ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX users_email ON users (lower(email)) WHERE email <> '';
