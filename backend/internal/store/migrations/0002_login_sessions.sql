-- Who is signed in. The browser holds a random token; only its hash is kept here, so someone who can read
-- the database can't sign in with it. Signed-in people stay signed in when the server restarts.
CREATE TABLE login_sessions (
    "TokenHash" bytea NOT NULL,
    "UserId" uuid NOT NULL,
    "ExpiresAt" timestamptz NOT NULL,
    CONSTRAINT "PK_login_sessions" PRIMARY KEY ("TokenHash"),
    CONSTRAINT "FK_login_sessions_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);
CREATE INDEX "IX_login_sessions_UserId" ON login_sessions ("UserId");
