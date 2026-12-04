-- 0003_accounts: user accounts and sign-in sessions (ARCHITECTURE.md §9.2,
-- §10.6, §16; ticket 21, D18).
--
-- Forward-only. Once merged, this file is never edited.
--
-- `users` holds the only real personal data in the system: each person's name
-- and email address, plus a password hash. It is never seeded: db:seed does
-- not touch these tables, and db:reset drops them with everything else.
--
-- `sessions` stores the SHA-256 hash of each session token, never the token.

CREATE TABLE users (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Stored trimmed and lower-cased (validateSignUp in lib/validation.ts).
  email                 text        NOT NULL,
  name                  text        NOT NULL,
  -- scrypt, with its parameters and salt (lib/auth/password.ts).
  password_hash         text        NOT NULL,
  role                  text        NOT NULL DEFAULT 'user',
  status                text        NOT NULL DEFAULT 'pending',
  must_change_password  boolean     NOT NULL DEFAULT false,
  failed_logins         integer     NOT NULL DEFAULT 0,
  locked_until          timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  activated_at          timestamptz,
  activated_by          uuid        REFERENCES users (id) ON DELETE SET NULL,
  last_sign_in_at       timestamptz,

  CONSTRAINT users_email_unique UNIQUE (email),
  -- The same rules as validateSignUp: no surrounding spaces, no capital
  -- letters, one @ with text either side, at most 254 characters.
  CONSTRAINT users_email_normalised CHECK (
    email ~ '^[^@\s]+@[^@\s]+$' AND email !~ '[A-Z]' AND char_length(email) <= 254
  ),
  CONSTRAINT users_name_length CHECK (char_length(name) BETWEEN 1 AND 100 AND name ~ '\S' AND name = btrim(name)),
  CONSTRAINT users_password_hash_scrypt CHECK (password_hash ~ '^scrypt\$'),
  CONSTRAINT users_role_known CHECK (role IN ('user', 'admin')),
  CONSTRAINT users_status_known CHECK (status IN ('pending', 'active', 'disabled')),
  CONSTRAINT users_failed_logins_range CHECK (failed_logins >= 0)
);

CREATE TABLE sessions (
  token_hash  bytea       PRIMARY KEY,
  user_id     uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,

  CONSTRAINT sessions_token_hash_sha256 CHECK (octet_length(token_hash) = 32),
  CONSTRAINT sessions_expire_after_creation CHECK (expires_at > created_at)
);

-- Signing a user out everywhere (ticket 22) deletes by user.
CREATE INDEX sessions_user_id_idx ON sessions (user_id);

-- ---------------------------------------------------------------------------
-- What the app role may do (§16). Exactly what ticket 21 needs, no more.
-- ---------------------------------------------------------------------------

-- Sign-up inserts the name, email and password hash only. Every other column
-- takes its default, so the app can only ever create a pending `user`:
-- activating an account or making an administrator needs the owner role
-- (npm run user:create-admin, npm run user:activate) until ticket 22.
GRANT SELECT ON users TO dland_app;
GRANT INSERT (email, name, password_hash) ON users TO dland_app;
-- Sign-in records failed attempts, the lock-out and the last sign-in time.
-- The app cannot change anyone's role, status or password.
GRANT UPDATE (failed_logins, locked_until, last_sign_in_at) ON users TO dland_app;

-- Sign-in creates a session, sign-out deletes it. Sessions are never updated.
GRANT SELECT, INSERT, DELETE ON sessions TO dland_app;
