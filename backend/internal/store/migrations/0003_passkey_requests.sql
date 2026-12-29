-- What the server asked a browser to sign, kept for a few minutes until the answer comes back. It is in the
-- database because the answer may reach another copy of the API. Like a session, only the token's hash is kept.
CREATE TABLE passkey_requests (
    "TokenHash" bytea NOT NULL,
    "Kind" text NOT NULL,
    "Session" jsonb NOT NULL,
    "UserId" uuid NOT NULL,
    "UserName" text NOT NULL,
    "ExpiresAt" timestamptz NOT NULL,
    CONSTRAINT "PK_passkey_requests" PRIMARY KEY ("TokenHash")
);
