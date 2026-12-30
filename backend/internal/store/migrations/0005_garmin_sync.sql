-- Who wants new runs from Garmin imported by themselves, and from which day on: the day they turned it on.
CREATE TABLE garmin_sync (
    "UserId" uuid NOT NULL,
    "Since" date NOT NULL,
    CONSTRAINT "PK_garmin_sync" PRIMARY KEY ("UserId"),
    CONSTRAINT "FK_garmin_sync_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);
