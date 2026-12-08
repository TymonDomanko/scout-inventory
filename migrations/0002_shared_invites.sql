-- Shared invite links: one link, several sign-ups (leader or viewer only), with an expiry and a cap.
ALTER TABLE invites ADD COLUMN multi INTEGER NOT NULL DEFAULT 0;
ALTER TABLE invites ADD COLUMN max_uses INTEGER NOT NULL DEFAULT 1;
ALTER TABLE invites ADD COLUMN uses INTEGER NOT NULL DEFAULT 0;
