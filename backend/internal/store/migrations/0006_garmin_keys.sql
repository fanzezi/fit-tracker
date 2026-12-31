-- Each person's own Garmin key, encrypted by the API (see internal/secret). The encryption key is not in the database.
CREATE TABLE garmin_keys (
    "UserId" uuid NOT NULL,
    "SealedKey" bytea NOT NULL,
    "CreatedAt" timestamptz NOT NULL,
    CONSTRAINT "PK_garmin_keys" PRIMARY KEY ("UserId"),
    CONSTRAINT "FK_garmin_keys_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);
