-- What you did with each activity from Garmin, so none is imported twice. Without a workout it was skipped; deleting
-- the workout has the same effect. "Imported": the workout was made from the activity, not linked to it.
CREATE TABLE garmin_activities (
    "UserId" uuid NOT NULL,
    "ActivityId" bigint NOT NULL,
    "WorkoutId" uuid,
    "Imported" boolean NOT NULL,
    "CreatedAt" timestamptz NOT NULL,
    CONSTRAINT "PK_garmin_activities" PRIMARY KEY ("UserId", "ActivityId"),
    CONSTRAINT "FK_garmin_activities_users_UserId" FOREIGN KEY ("UserId") REFERENCES users("Id") ON DELETE CASCADE,
    CONSTRAINT "FK_garmin_activities_workout_sessions_WorkoutId" FOREIGN KEY ("WorkoutId") REFERENCES workout_sessions("Id") ON DELETE SET NULL
);
CREATE UNIQUE INDEX "IX_garmin_activities_WorkoutId" ON garmin_activities ("WorkoutId");
