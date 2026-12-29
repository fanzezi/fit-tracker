-- The database as it was when the backend moved from .NET to Go. A database made by the .NET version already
-- has all of this, so there this file is only marked as done.

CREATE TABLE users (
    "Id" uuid NOT NULL,
    "DisplayName" varchar(100) NOT NULL,
    "CreatedAt" timestamptz NOT NULL,
    "LastLoginAt" timestamptz NOT NULL,
    "DevKey" varchar(100),
    "BirthDate" date,
    "DistanceUnit" varchar(10) DEFAULT 'Km' NOT NULL,
    "HeightCm" numeric(5,1),
    "PhotoUpdatedAt" timestamptz,
    "WeightUnit" varchar(10) DEFAULT 'Kg' NOT NULL,
    "SetupDoneAt" timestamptz,
    "TourDoneAt" timestamptz,
    "Accent" varchar(10) DEFAULT 'Default' NOT NULL,
    "Background" varchar(10) DEFAULT 'Decorated' NOT NULL,
    "Corners" varchar(10) DEFAULT 'Rounded' NOT NULL,
    "ReduceMotion" boolean DEFAULT false NOT NULL,
    "TextSize" varchar(10) DEFAULT 'Medium' NOT NULL,
    "Theme" varchar(10) DEFAULT 'System' NOT NULL,
    CONSTRAINT "PK_users" PRIMARY KEY ("Id")
);
CREATE UNIQUE INDEX "IX_users_DevKey" ON users ("DevKey");

CREATE TABLE passkeys (
    "Id" uuid NOT NULL,
    "UserId" uuid NOT NULL,
    "CredentialId" bytea NOT NULL,
    "PublicKey" bytea NOT NULL,
    "SignCount" bigint NOT NULL,
    "Transports" text[] NOT NULL,
    "Name" varchar(100) NOT NULL,
    "IsBackedUp" boolean NOT NULL,
    "CreatedAt" timestamptz NOT NULL,
    "LastUsedAt" timestamptz,
    CONSTRAINT "PK_passkeys" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_passkeys_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "IX_passkeys_CredentialId" ON passkeys ("CredentialId");
CREATE INDEX "IX_passkeys_UserId" ON passkeys ("UserId");

CREATE TABLE user_photos (
    "UserId" uuid NOT NULL,
    "Data" bytea NOT NULL,
    "ContentType" varchar(50) NOT NULL,
    CONSTRAINT "PK_user_photos" PRIMARY KEY ("UserId"),
    CONSTRAINT "FK_user_photos_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);

CREATE TABLE mood_entries (
    "Id" uuid NOT NULL,
    "UserId" uuid NOT NULL,
    "Date" date NOT NULL,
    "Score" integer NOT NULL,
    "Note" varchar(500),
    "CreatedAt" timestamptz NOT NULL,
    "UpdatedAt" timestamptz NOT NULL,
    CONSTRAINT "CK_mood_entries_score" CHECK ((("Score" >= 1) AND ("Score" <= 5))),
    CONSTRAINT "PK_mood_entries" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_mood_entries_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "IX_mood_entries_UserId_Date" ON mood_entries ("UserId", "Date");

CREATE TABLE body_measurements (
    "Id" uuid NOT NULL,
    "UserId" uuid NOT NULL,
    "Date" date NOT NULL,
    "Kind" varchar(20) NOT NULL,
    "Value" numeric(7,2) NOT NULL,
    "CreatedAt" timestamptz NOT NULL,
    CONSTRAINT "CK_body_measurements_value" CHECK (("Value" > (0))),
    CONSTRAINT "PK_body_measurements" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_body_measurements_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "IX_body_measurements_UserId_Kind_Date" ON body_measurements ("UserId", "Kind", "Date");

CREATE TABLE goals (
    "Id" uuid NOT NULL,
    "UserId" uuid NOT NULL,
    "Metric" varchar(20) NOT NULL,
    "Type" varchar(20),
    "Target" numeric(8,2) NOT NULL,
    "StartDate" date NOT NULL,
    "EndDate" date,
    "CreatedAt" timestamptz NOT NULL,
    "UpdatedAt" timestamptz NOT NULL,
    CONSTRAINT "CK_goals_target" CHECK (("Target" > (0))),
    CONSTRAINT "PK_goals" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_goals_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);
CREATE INDEX "IX_goals_UserId" ON goals ("UserId");

CREATE TABLE monthly_challenges (
    "Id" uuid NOT NULL,
    "UserId" uuid NOT NULL,
    "Month" date NOT NULL,
    "Metric" varchar(20) NOT NULL,
    "Target" numeric(12,2) NOT NULL,
    "CreatedAt" timestamptz NOT NULL,
    "UpdatedAt" timestamptz NOT NULL,
    CONSTRAINT "CK_monthly_challenges_target" CHECK (("Target" > (0))),
    CONSTRAINT "PK_monthly_challenges" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_monthly_challenges_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "IX_monthly_challenges_UserId_Month" ON monthly_challenges ("UserId", "Month");

CREATE TABLE achievements_seen (
    "UserId" uuid NOT NULL,
    "Key" varchar(50) NOT NULL,
    "SeenAt" timestamptz NOT NULL,
    CONSTRAINT "PK_achievements_seen" PRIMARY KEY ("UserId", "Key"),
    CONSTRAINT "FK_achievements_seen_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);

CREATE TABLE routines (
    "Id" uuid NOT NULL,
    "UserId" uuid NOT NULL,
    "Name" varchar(100) NOT NULL,
    "Type" varchar(20) NOT NULL,
    "Notes" varchar(2000),
    "CreatedAt" timestamptz NOT NULL,
    "UpdatedAt" timestamptz NOT NULL,
    CONSTRAINT "PK_routines" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_routines_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);
CREATE INDEX "IX_routines_UserId_UpdatedAt" ON routines ("UserId", "UpdatedAt");

CREATE TABLE routine_items (
    "Id" uuid NOT NULL,
    "RoutineId" uuid NOT NULL,
    "Position" integer NOT NULL,
    "Name" varchar(100) NOT NULL,
    target jsonb NOT NULL,
    CONSTRAINT "PK_routine_items" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_routine_items_routines_RoutineId" FOREIGN KEY ("RoutineId") REFERENCES routines("Id") ON DELETE CASCADE
);
CREATE INDEX "IX_routine_items_RoutineId_Position" ON routine_items ("RoutineId", "Position");

CREATE TABLE programs (
    "Id" uuid NOT NULL,
    "OwnerId" uuid,
    "BuiltInKey" varchar(50),
    "Name" varchar(100) NOT NULL,
    "CreatedAt" timestamptz NOT NULL,
    CONSTRAINT "PK_programs" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_programs_users_OwnerId" FOREIGN KEY ("OwnerId") REFERENCES users("Id") ON DELETE CASCADE
);
CREATE UNIQUE INDEX "IX_programs_BuiltInKey" ON programs ("BuiltInKey");
CREATE INDEX "IX_programs_OwnerId" ON programs ("OwnerId");

CREATE TABLE program_days (
    "Id" uuid NOT NULL,
    "ProgramId" uuid NOT NULL,
    "Position" integer NOT NULL,
    "DayNumber" integer NOT NULL,
    "Name" varchar(100) NOT NULL,
    CONSTRAINT "PK_program_days" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_program_days_programs_ProgramId" FOREIGN KEY ("ProgramId") REFERENCES programs("Id") ON DELETE CASCADE
);
CREATE INDEX "IX_program_days_ProgramId_Position" ON program_days ("ProgramId", "Position");

CREATE TABLE program_items (
    "Id" uuid NOT NULL,
    "DayId" uuid NOT NULL,
    "Position" integer NOT NULL,
    "Name" varchar(100) NOT NULL,
    "Sets" integer,
    "Reps" integer,
    "DurationMinutes" numeric(6,1),
    "Dropset" boolean NOT NULL,
    "SupersetGroup" integer,
    CONSTRAINT "PK_program_items" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_program_items_program_days_DayId" FOREIGN KEY ("DayId") REFERENCES program_days("Id") ON DELETE CASCADE
);
CREATE INDEX "IX_program_items_DayId_Position" ON program_items ("DayId", "Position");

CREATE TABLE program_enrollments (
    "Id" uuid NOT NULL,
    "UserId" uuid NOT NULL,
    "ProgramId" uuid NOT NULL,
    "StartedAt" timestamptz NOT NULL,
    CONSTRAINT "PK_program_enrollments" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_program_enrollments_programs_ProgramId" FOREIGN KEY ("ProgramId") REFERENCES programs("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_program_enrollments_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);
CREATE INDEX "IX_program_enrollments_ProgramId" ON program_enrollments ("ProgramId");
CREATE UNIQUE INDEX "IX_program_enrollments_UserId" ON program_enrollments ("UserId");

CREATE TABLE workout_sessions (
    "Id" uuid NOT NULL,
    "UserId" uuid NOT NULL,
    "RoutineId" uuid,
    "Name" varchar(100) NOT NULL,
    "Type" varchar(20) NOT NULL,
    "Date" date NOT NULL,
    "Notes" varchar(2000),
    "CreatedAt" timestamptz NOT NULL,
    "UpdatedAt" timestamptz NOT NULL,
    "EnrollmentId" uuid,
    "ProgramDayId" uuid,
    "CurrentEntry" integer DEFAULT 0 NOT NULL,
    "InProgress" boolean DEFAULT false NOT NULL,
    CONSTRAINT "PK_workout_sessions" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_workout_sessions_program_days_ProgramDayId" FOREIGN KEY ("ProgramDayId") REFERENCES program_days("Id") ON DELETE SET NULL,
    CONSTRAINT "FK_workout_sessions_program_enrollments_EnrollmentId" FOREIGN KEY ("EnrollmentId") REFERENCES program_enrollments("Id") ON DELETE SET NULL,
    CONSTRAINT "FK_workout_sessions_routines_RoutineId" FOREIGN KEY ("RoutineId") REFERENCES routines("Id") ON DELETE SET NULL,
    CONSTRAINT "FK_workout_sessions_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE
);
CREATE INDEX "IX_workout_sessions_EnrollmentId" ON workout_sessions ("EnrollmentId");
CREATE INDEX "IX_workout_sessions_ProgramDayId" ON workout_sessions ("ProgramDayId");
CREATE INDEX "IX_workout_sessions_RoutineId" ON workout_sessions ("RoutineId");
CREATE INDEX "IX_workout_sessions_UserId_Date" ON workout_sessions ("UserId", "Date");
CREATE UNIQUE INDEX "IX_workout_sessions_UserId_in_progress" ON workout_sessions ("UserId") WHERE "InProgress";

CREATE TABLE session_entries (
    "Id" uuid NOT NULL,
    "SessionId" uuid NOT NULL,
    "Position" integer NOT NULL,
    "Name" varchar(100) NOT NULL,
    actual jsonb NOT NULL,
    "Dropset" boolean DEFAULT false NOT NULL,
    "SupersetGroup" integer,
    plan jsonb DEFAULT '{}' NOT NULL,
    sets jsonb DEFAULT '[]' NOT NULL,
    CONSTRAINT "PK_session_entries" PRIMARY KEY ("Id"),
    CONSTRAINT "FK_session_entries_workout_sessions_SessionId" FOREIGN KEY ("SessionId") REFERENCES workout_sessions("Id") ON DELETE CASCADE
);
CREATE INDEX "IX_session_entries_SessionId_Position" ON session_entries ("SessionId", "Position");
