# FitTrack

Track workout routines (gym, yoga, running…) and a daily mood check-in.

| Part | Tech | Folder |
|---|---|---|
| Frontend | Angular 22 (signals, standalone components) | `frontend/` |
| Backend | Go, with the standard library's web server | `backend/` |
| Database | PostgreSQL 16 in Docker, plain SQL through pgx | `docker-compose.yml` |
| Login | Passkeys (WebAuthn), session cookie | `backend/internal/api/auth.go`, `passkeys.go` |

## Prerequisites

- Go (the version is in `backend/go.mod`)
- Node.js 20+ and npm (only for Angular's tooling)
- Docker Desktop

## The backend

| Folder in `backend/` | What it holds |
|---|---|
| `main.go` | Starts everything |
| `internal/fit/` | What FitTrack is about: workouts, goals, records… and every calculation and check. No web, no database, so it is easy to test |
| `internal/store/` | The database: all SQL, and `migrations/` |
| `internal/api/` | The web API: every address is listed in `api.go` |
| `internal/config/` | Settings from environment variables |
| `programs/` | The built-in training programs (`.csv`) |

**Settings.** With `-dev` everything has a default except the database password. Without it (a deployed site):

| Variable | Example |
|---|---|
| `DATABASE_URL` | `postgres://user:password@host/fittrack` |
| `FITTRACK_DOMAIN` | `fittrack.example.com` |
| `FITTRACK_ORIGINS` | `https://fittrack.example.com` (more than one: separate with commas) |
| `FITTRACK_INVITE_CODE` | What new people need to make an account: at least 16 characters. Without it nobody can join |
| `FITTRACK_ENCRYPTION_KEY` | Optional: encrypts the Garmin keys people save (see Garmin import) |
| `PORT` | `8080` (the default) |

**Changing the database.** Add a file to `internal/store/migrations/`, such as `0006_add_water.sql`. The API runs
new files in order when it starts and remembers them in `schema_migrations`. Never change a file that has already run.

**Sessions.** Signing in puts a random token in an HttpOnly cookie. The database only keeps its hash
(`login_sessions`), so logging out really ends the session, and restarting the API doesn't sign you out. A session
lasts 14 days, and starts again when you keep coming back.

The backend used to be written in .NET. Go took over its database: the first start sees the tables are already there and
only adds its own tables.

## How login works: passkeys

There are no passwords and no Google. You sign in with a **passkey**: a key pair your device
makes for this site. The private key stays on the device (or in iCloud Keychain, Google Password
Manager, 1Password…) and is unlocked with Face ID, fingerprint or PIN. The server only keeps the
public key (`passkeys` table), so a database leak gives nobody a way in.

- **Create an account**: on the login page choose *Create an account*, enter your name, and let
  your device save a passkey.
- **Sign in**: *Sign in with a passkey*. The browser offers the passkeys it has for this site;
  no user name needed.
- **More devices**: open *Account* (your initial in the top bar) and choose *Add a passkey* on each
  device, or use a synced passkey. The last passkey can't be removed, so you can't lock yourself out.

Under the hood (WebAuthn, using the [go-webauthn](https://github.com/go-webauthn/webauthn)
library), every step is two calls:

1. `POST …/options`: the API makes a random challenge and keeps it for 5 minutes in the database
   (`passkey_requests`), under a token in an HttpOnly cookie. Each challenge can be answered once.
2. Angular passes the options to `navigator.credentials.create()` or `.get()`
   (`frontend/src/app/core/webauthn.ts`), and sends the signed answer back. The API checks it
   against the challenge, the site's address and the stored public key, then sets the session cookie.

| Endpoint | What it does |
|---|---|
| `POST /api/auth/passkeys/signup/options` (`{displayName, inviteCode}`), `POST /api/auth/passkeys/signup` | New account + its first passkey |
| `POST /api/auth/passkeys/login/options`, `POST /api/auth/passkeys/login` | Sign in |
| `GET /api/account/passkeys`, `POST /api/account/passkeys/options`, `POST /api/account/passkeys`, `DELETE /api/account/passkeys/{id}` | List, add and remove your passkeys |

**Where passkeys work.** A passkey belongs to one domain, and browsers only allow them on
`https://` or `http://localhost`. `FITTRACK_DOMAIN` is the domain, without `https://` or a port, and
`FITTRACK_ORIGINS` the exact address in the browser. In development they are `localhost` and
`http://localhost:4200`. Without them the login page says passkeys aren't set up. Passkeys made on
`localhost` only work on `localhost`.

Backend tests use a pretend authenticator (`device` in `internal/api/passkeys_test.go`) that
signs like a real device, so the whole flow is tested without a browser.

In development, the Angular dev server (`localhost:4200`) passes `/api` through to the API
(`localhost:5080`); see `frontend/proxy.conf.json`. The browser only ever talks to
`localhost:4200`, so the cookies just work.

## Test-user login (development only)

To try the app quickly, the login page also shows **Continue as test user**, which signs you in
as "Test User" without a passkey. You can add a passkey to the test user on the Account page.

- It only exists when the API is started with `-dev`, and then the API only listens on this computer.
  Without `-dev` the `/api/auth/dev-login` address doesn't exist at all;
  `TestProductionHasNoDevLogin` in `internal/api/passkeys_test.go` checks this.

## Running it

The first time, copy `.env.example` to `.env` and set `FITTRACK_DB_PASSWORD` to a password of your own.
Docker, the API and the tests all read it from there. Git ignores `.env`, so it never reaches GitHub.

```powershell
Copy-Item .env.example .env
```

Docker only uses the password when it first creates the database. To change it later, also run
`ALTER USER fittrack PASSWORD '...'` in the database (see Useful commands).

Three terminals, from the project root:

```powershell
docker compose up -d                                   # database (port 5433)
cd backend; go run . -dev                              # API on http://localhost:5080
cd frontend; npm start                                 # app on http://localhost:4200
```

Open <http://localhost:4200>. The API creates and updates the database tables when it
starts.

## Hosting: Vercel and Neon

Vercel runs the frontend and the API (`vercel.json`), and Neon the database. The browser only sees one address.
Vercel's support for Go and for two parts in one project ("Services") is still in beta.

1. **Neon:** make a project in Frankfurt with Postgres 16 (the version used here) and copy its *pooled* connection string (the host has `-pooler` in it).
2. **Vercel:** import the GitHub repository with the root folder as the project's folder, and add these environment
   variables for *Production* only, so test deploys of branches can't reach the real data:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | Neon's connection string |
   | `FITTRACK_DOMAIN` | `your-app.vercel.app` |
   | `FITTRACK_ORIGINS` | `https://your-app.vercel.app` |
   | `FITTRACK_INVITE_CODE` | A long random code. Send it privately to the people who may join |
   | `FITTRACK_ENCRYPTION_KEY` | Optional: see [Garmin import](#garmin-import) |

3. Deploy. The API makes the database tables when it starts.

Choose the domain before people sign up, because their passkeys only work there. Once everyone has an account, remove
`FITTRACK_INVITE_CODE` and deploy again: then nobody new can join, and the people who have an account keep it.

Neon's free plan only goes back 6 hours, so make your own backup regularly. Use the connection string without `-pooler`:

```powershell
pg_dump "<connection string>" --format=custom --file=fittrack.backup
```

## Useful commands

```powershell
# Backend tests
cd backend; go test ./...

# Frontend tests
cd frontend; npx ng test --watch=false

# Look inside the database
docker exec -it fittrack-db psql -U fittrack -d fittrack
```

## Routines

Each user has their own routines: a name, a type (Gym, Yoga, Running, Other), optional notes,
and an ordered list of exercises. What an exercise's *target* holds depends on the type:

| Type | Target fields | Required |
|---|---|---|
| Gym | sets, reps, weight (kg) | sets and reps |
| Yoga | duration (min) | duration |
| Running | distance (km), duration (min) | at least one of them |
| Other | any of the above | nothing |

- **API:** `GET/POST /api/routines`, `GET/PUT/DELETE /api/routines/{id}`
  (`internal/api/workouts.go`). Every query filters on the signed-in user, so
  another user's routine is a plain 404.
- **Storage:** `routines` and `routine_items` tables; each item's target is a `jsonb`
  column.
- **Rules** live in `internal/fit/validate.go` (backend) and are mirrored in
  `frontend/src/app/routines/routine.models.ts`. Change both together.
- **Backend tests** use a separate `fittrack_test` database in the same Docker container,
  so Docker must be running for `go test`. The tests empty that database when they start.
- **On GitHub**, `.github/workflows/tests.yml` runs the backend tests, the frontend tests and the
  frontend build on every pull request, and on `main` after a merge.

## Mood tracker

One entry per user per day: a score from 1 (😞 Awful) to 5 (😄 Great) and an optional note.

- **Daily prompt:** the first time you open the app on a day you haven't logged, a
  "How are you feeling today?" card appears (`frontend/src/app/mood/mood-prompt/`).
  "Not now" hides it until tomorrow in that browser (stored in `localStorage`).
- **Mood page** (`/mood`): log or edit any past day (date picker, or click a day in the
  30-day strip), see a 7-day average, and edit/delete entries in the history.
- **API:** `GET /api/mood?from=&to=` (default: last 30 days, max 366),
  `GET/PUT/DELETE /api/mood/{yyyy-MM-dd}`. `PUT` creates (201) or replaces (200).
- **Dates are the user's local day**, sent by the browser. The server accepts up to one
  day past today's UTC date so time zones ahead of UTC work, but no further.
- **One per day** is guaranteed by a unique index on `(UserId, Date)`; two simultaneous
  saves for the same new day are retried as an update instead of failing.

## Workouts, home and stats

A **routine** is a plan; a **workout** is what you actually did on a given day.

- **Start page** (`/workouts/start`, behind "+ Workout", or + on phones): continue the workout in progress or start
  your program's next day, start or log a routine, or log a past workout.
- **Log a workout** (`/workouts/new`): from the start page's "Log a past workout", the "Log" button
  on a routine (prefills its exercises and planned numbers so you only change what differed),
  or "+ Log on this day" in the calendar. Several workouts per day are fine.
  Today and Yesterday set the day, and one tap fills in the rest: the next program day, a workout from the last 30
  days (with the numbers you did then) or a routine. Program days and routines get the weight you used last time,
  the same one focus mode suggests. Without a name it is called after its type ("Gym workout").
  Gym exercises have a row per set, so reps and weight can differ; "+ Add set" copies the last row. Sets that are all the
  same are saved as one line (`actual`: 4 × 8 × 60 kg), others one by one (`sets`, with `actual` as the summary).
- **Number boxes** take a comma or a point (`shared/decimal-input.ts`), whatever the browser's language.
- **Time** is stored in minutes and shown as minutes and seconds (13:10 min). Its boxes take 13:10 as well as 13.5 (13:30).
- **A workout keeps its own copy** of names and numbers (`session_entries`, jsonb `actual`),
  so editing or deleting the routine later never rewrites history (the link just becomes empty).
- **Home** (`/dashboard`, the start page) keeps to what's next and what keeps you going:
  - the workout in progress, or the next day of the program you follow;
  - a "This week" ring: days since Monday with at least one workout, out of 7, beside the monthly challenge;
  - your weekly goals, and your last workout (its first four exercises; the rest one click away).
- **Stats** (`/stats`, Progress → Overview) is for looking back:
  - totals: workouts, sets, reps, weight lifted (sets × reps × kg), distance and time;
  - a month calendar with each day's workouts and mood (click a day to list them);
  - workouts per week for 12 weeks (hover a bar, or "Show table" for the numbers);
  - workouts per type, and per-exercise progress (last result, best weight, total lifted).
    Exercises are matched by name, ignoring upper/lower case.
  - `/stats?date=yyyy-MM-dd` opens the calendar on that day; saving a workout goes there.
- **"Good job!"** (`workouts/workout-done/`): logging a new workout or finishing one in focus mode opens a
  screen with a drawn checkmark and confetti, then what the workout did: new records, and each weekly goal and
  the monthly challenge it moved, as a bar growing from before to after ("+30 min", "Goal reached this week!",
  the streak). Goals it adds nothing to are left out. Editing a workout later doesn't open it. With "Reduce
  animations" (or the device's setting) it shows everything at once. The numbers come from
  `GET /api/workouts/{id}/impact?today=` (`internal/fit/impact.go`, a pure function with its own tests),
  which measures the goal's week and the challenge's month with and without the workout. The mood question
  and achievement banner wait until it is closed.
- **Navigation:** five places: Home, Train, Progress, Goals and Mood. Train, Progress and Goals are sections, listed
  in `layout/sections.ts`, whose pages show as tabs above them: Train has Routines and Programs, Progress has
  Overview (`/stats`), Exercises and Records, Goals has Weekly goals, Challenge (`/challenge`) and Achievements.
  Each section opens on the tab you were last on. Pages below a tab (an editor, one exercise) show no tabs. Your
  picture opens a menu with Profile, Appearance (`/account#appearance`), the light/dark switch and Log out.
  Below 60rem (where the bar no longer fits with large text) the phone tab bar takes over: Home, Train, +,
  Progress and More (Goals, Mood, Profile).
- **API:** `GET /api/workouts?from=&to=` (default last 30 days, max 366), `POST /api/workouts`,
  `GET/PUT/DELETE /api/workouts/{id}`, and `GET /api/stats?today=yyyy-MM-dd` (the browser's day).
  The numbers are computed in `internal/fit/workouts.go`, a pure function with its own tests.
- Workout types use fixed chart colours (Gym blue, Yoga orange, Running aqua, Other yellow),
  always shown next to the type's icon or name.

## Garmin import

**+ Workout → Import from Garmin** (`/garmin`) is where you connect your own Garmin. Then it lists your latest activities, and for
each one you choose:

- **Import** makes a workout of it, on the day you did it, with the distance and time. Runs become Running, yoga becomes
  Yoga and the rest Other. It counts for goals, records and achievements like any other workout.
- **Yes, it's "…"** says it is a workout you had already logged that day. That workout doesn't change.
- **Skip** leaves it out. Skipping and linking can be undone.

Strength training can't be imported: Garmin only gives totals per exercise, not the sets. Log it here and link it.

**Import new runs automatically** (a switch on that page, off at first, per account) adds runs when FitTrack opens, and when
you come back to it after 15 minutes or more. It takes runs from the day you turned it on, among your latest 50
activities; other activities stay for you to choose. When you logged a workout that day, it doesn't import the run but asks
whether it is the same one. A banner says what came in, and also when Garmin no longer accepts the key. FitTrack has to be
open: nothing happens in the background.

`garmin_sync` has who turned that on, and since when. `garmin_activities` remembers what you did with each activity, so
nothing is imported twice. Deleting an imported workout makes its activity "Skipped". Nothing is ever sent to Garmin
except the key and the question.

**Connecting.** Everyone uses their own key for Garmin's
[personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/), which is for your own data and not
for commercial use. Create one in [Garmin Connect](https://connect.garmin.com/app/settings/personalApiToken) and paste it on
the page. It lasts at most a year; then choose **Use a new key**. **Disconnect Garmin** deletes the key from FitTrack (delete
it at Garmin too) and keeps your workouts.

**How keys are kept safe:**

- The API tries a key at Garmin and stores it encrypted (AES-256-GCM, `internal/secret/`) in `garmin_keys`. The encryption key
  is not in the database, so a leaked database or backup doesn't give away anyone's Garmin key.
- Each one is tied to its account: copied to another account it doesn't open.
- No answer or log has the key, and it only ever goes to Garmin's own address.
- Whoever runs FitTrack has both the database and the encryption key, so they could decrypt the keys. Only connect to a
  FitTrack run by someone you trust.

**Setting it up.** Set `FITTRACK_ENCRYPTION_KEY` to 32 random bytes in base64: in `.env` on your computer, and as a *sensitive*
variable for *Production* only on the live site. Use a different one for each. To make one in PowerShell:

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

Keep a copy of the live one in a password manager, not with the database backups. When it is lost or changed, everyone
connects Garmin again; nothing else is lost. Without it the import isn't there.

**API:** `GET /api/garmin`, `PUT /api/garmin/key` (`{key}`), `DELETE /api/garmin/key`, `PUT /api/garmin/sync` (`{automatic}`), `POST /api/garmin/sync` (import new runs now),
`GET /api/garmin/activities?skip=`, and for one activity `POST …/{id}/import` (`{date}`), `POST …/{id}/link`
(`{workoutId}`), `PUT …/{id}/skip` and `DELETE …/{id}` (undo). The code that talks to Garmin is in `internal/garmin/`;
tests use a pretend Garmin, so they never need a key.

## Programs

A **program** is a multi-week plan of numbered days (`/programs`). You follow one at a time.

- **Next in line:** there are no dates. The next day is always the first day you haven't logged
  yet, whenever you train. Rest days (gaps in the numbering) are simply skipped, and
  deleting a program workout puts that day back in line.
- **Another day:** you can start or log any day you haven't done (start page, workout form, or the program's own
  page). The day you skipped stays next in line.
- **Start workout** (on Programs or the dashboard's "Up next" card) opens the logger with
  the day's exercises filled in. Change them to what you actually did; saving the workout
  completes the day ("Not a program day" logs it as an ordinary workout instead).
- **Starting again** (or switching program) starts from day 1. **Stopping** or deleting a
  program keeps your logged workouts; they just stop counting towards it.
- **Built-in programs** live in `backend/programs/*.csv` and are added to
  the database on startup (once per file name). "Shape & Tone" is a cleaned copy of
  `workout Shape and tone.csv`.
- **Import CSV:** your own programs, visible only to you. The format (`,` or `;` separated):

  ```csv
  Program:,,
  My plan,,
  Day 1 - Legs,,
  Squat,4 set,10 rep
  Leg press (wide stance),4 superset,10 rep
  Leg press (narrow stance),,10 rep
  Leg extensions,3 set,dropset
  20min Cardio,,
  ```

  - `4 superset` starts a superset; the following rows with an empty sets cell join it.
  - `dropset` in the reps cell marks a drop set (you log the reps you managed).
  - `20min …` with empty sets and reps is a timed exercise. Gym workouts accept a
    duration instead of sets and reps.
  - Without a `Program:` row the file name is used. A file with mistakes is refused, with the
    line numbers of every problem. Parser: `internal/fit/programcsv.go`.
- **API:** `GET /api/programs`, `GET/DELETE /api/programs/{id}`, `POST /api/programs/import`
  (`{fileName, content}`), `POST /api/programs/{id}/start`, `GET/DELETE /api/programs/active`,
  `GET /api/programs/days/{dayId}`. A workout links a day with `programDayId`.

## Focus mode

**Start workout** (a program day, or "▶ Start" on a gym routine) opens focus mode
(`/workouts/{id}/focus`): one exercise at a time, logged set by set.

- Each exercise shows **Last time** (your best set in the most recent workout with that
  exercise) and **Best** (heaviest set ever), then today's sets. The next set is prefilled
  with the planned reps and the weight you used last; press **Log set**.
- **Supersets** alternate automatically: after a set of A1 you're taken to A2. **Drop sets**
  and **cardio** (minutes instead of reps) are marked.
- The segments at the top and the ☰ overview jump between exercises; "+ Add set" goes beyond
  the plan.
- **Every set is saved right away on the server**, so you can close the browser and resume on
  any device from the dashboard's "Ongoing workout" banner. You can have one at a time.
- An unfinished workout counts nowhere (stats, calendar, program progress) until you press
  **Finish workout**; exercises without sets are left out then. **Discard** deletes it.
- Workouts logged set by set open in focus mode when you edit them (the form only knows one
  line per exercise). Stats count each set: volume is the sum of reps × kg per set.
- Data: `session_entries.sets` (jsonb list of reps/kg/minutes) and `plan`, plus
  `workout_sessions.InProgress` (one per user, enforced by a unique filtered index).
- **API:** `GET/POST /api/workouts/live` (`{programDayId}` or `{routineId}`, plus `today`;
  409 with `workoutId` if one is already in progress), `GET/PUT /api/workouts/{id}/focus`,
  `POST /api/workouts/{id}/finish` (`{date}`). Code: `internal/api/focus.go`.

## Goals

Weekly goals per user, on the *Goals* page and as a dashboard card: train a number of days, or reach a
number of workouts, km or minutes, for all workouts or one type, with an optional end date.

- Only the goal is stored (`goals` table). Progress comes from the logged workouts each time, so adding
  or deleting a workout updates it. Rules: `internal/fit/goals.go`, tested in `goals_test.go`.
- Weeks run Monday to Sunday. The running week adds to a streak but can't break it. A week the goal
  covers only partly counts if it was reached and is left out if it wasn't.
- Changing a goal re-judges its earlier weeks.
- API: `GET/POST /api/goals`, `PUT/DELETE /api/goals/{id}`, with `?today=` set to the browser's local day.

## Personal records

The *Records* page (from Exercise progress on Stats) shows your best per exercise. Saving a workout
that beats one lists it on the "Good job!" screen, and the last workout gets a 🏆 PR mark.

- Kinds: heaviest weight, estimated 1-rep max (Epley, from sets of up to 12 reps), most weight in one
  workout, most reps in a set (bodyweight exercises only), longest distance, fastest pace (1 km or more),
  longest time.
- Worked out from the finished workouts each time, in the order they were done, so edits and deletes
  keep them right. Your first time doing something is not a record. Ties don't count.
- Rules: `internal/fit/records.go`, tested in `records_test.go`. API: `GET /api/records`;
  workout responses include the `records` that workout set.

## Exercise history

*Exercises* (from Exercise progress on Stats, or More on phones) lists everything you've logged.
Each exercise has its own page at `/exercises/<name>`: your records, a chart over time (heaviest set,
estimated 1-rep max, volume, reps, distance, pace or time, whichever it has, or as a table), and every
workout it was in, with 🏆 where you set a record.

- Same matching and numbers as personal records (`internal/fit/exercises.go`).
- API: `GET /api/exercises` and `GET /api/exercises/history?name=…` (a query parameter, since names can hold `/`).

## Profile

The *Profile* page (avatar in the top bar, or More on phones) has:

- **Photo and name.** The browser crops the picture to a square and shrinks it to 256 px (JPEG) before uploading, so phone photos stay tiny. The server only accepts JPEG, PNG or WebP up to 512 KB, and checks the file really is one. Photos live in their own table (`user_photos`), and only you can load yours.
- **Your training.** All-time totals, current and longest streak (days in a row), favourite type and exercise, plus 22 badges (workouts, streaks, distance, weight lifted, time). Each badge remembers the day you reached it. `internal/fit/lifetime.go` is pure and tested like the dashboard stats.
- **Body.** Weight, body fat, waist, chest, hips, arm and thigh, on any day. Logging the same thing twice on one day replaces it. Each shows its latest value and change, with a chart (the exercise chart, reused).
- **Details and units.** Height and birthday give age and BMI. You can choose kg or lb, and km/cm or miles/inches.
- **Download.** `GET /api/profile/export` returns all your data as one JSON file.

**First sign-in:** a short welcome setup (`/welcome`) asks for photo and name, units, then height, weight and birthday. Every field and every step is optional, and "Skip setup" leaves at once. Until it is finished or skipped, `users.SetupDoneAt` is empty and the route guard sends you there first. Accounts made before this feature also see it once. Afterwards it comes back to the page you were opening.

**Feature tour:** after the setup comes an 11-step tour of the app (`layout/tour/`): logging, focus mode, routines, programs, dashboard, goals, records and history, mood, and profile. Each step says where the feature is, with different wording for phone and desktop. It can be skipped on any step (or with Esc), and the last step offers "Log a workout". It shows once (`users.TourDoneAt`), and the daily mood question waits until it is closed.

**Achievements:** 47 of them in five groups (milestones, consistency, variety, progress, wellbeing), worked out from your history by `internal/fit/achievements.go`. It replays each metric in date order, so every achievement knows the day it was reached. Only which ones you have *seen* is stored (`achievements_seen`). After a page change, a mood check-in, or saving a goal, the app asks for new ones and shows an "Achievement unlocked" banner (not over the tour or the mood question). Closing it, or opening the Achievements page, marks them seen. The profile shows the latest four and the three closest.

**Monthly challenge:** each month you pick one challenge (`internal/fit/challenges.go`, `monthly_challenges`): workouts, active days, distance, minutes, weight lifted or mood check-ins. Six are suggested from your recent pace: the last three full months plus this one so far, from the day you started, as a month, +10% and rounded. With under two weeks of history you get starter targets instead. You can also set your own. It can be picked again or removed until the 7th; a pick after that is final. The home page card shows progress (three suggestions first, "More options" for the rest), whether you are on pace, how far behind you are and what it takes per week. A completed challenge becomes an achievement (`Challenge:2026-12`), so it gets the banner too. It has its own page (Goals → Challenge), where earlier months show as badges.

**Appearance:** Profile → Appearance lets each person pick the theme (device, light, dark), one of seven accent colours, a background (decorated, plain, aurora, dots, grid or ripples, all drawn in CSS in the accent colour, with previews from the same mixins in `styles.scss`), text size, corner shape and fewer animations. Changes show at once. They are saved on the account (`PUT /api/profile/appearance`, returned in `/api/auth/me`) so they follow you to other devices, and kept in this browser (`fittrack.appearance`) so the script in `index.html` can apply them before the first paint. `ThemeService` puts them on `<html>` as `data-theme`, `data-accent`, `data-background`, `data-text-size`, `data-corners` and `data-motion`; the colours are in `styles.scss`. In the light theme the accent also tints the background, surfaces, grey text, shadows, the dashboard banner and the leaves: `frontend/scripts/tint-light-theme.mjs` turns the green originals to each accent's hue, checks text contrast, writes recoloured artwork to `public/theme/<accent>/`. The banner art has no sun of its own: the home page draws the sun over it by day and a crescent moon with stars from 18:00 to 06:00 (`isNight` in `dashboard.ts`) and the colours into a generated block in `styles.scss` (run it with `node scripts/tint-light-theme.mjs` from `frontend` after changing a light colour). Every accent was checked for contrast (white on the gradient and accent text on cards at 4.5:1 or more). Use `var(--radius)`, `var(--radius-sm)` and `var(--radius-pill)` for corners so the corner setting reaches them.

**Icons:** no emojis in the app. Icons are line drawings in `shared/icon.ts` (`<app-icon name="trophy" />`, 1em square in the text colour, 2px rounded strokes like the navigation). Models store icon names (`IconName`), so a misspelled name fails the build. Moods are drawn faces in their mood colour (`<app-mood-face [score]="4" />`, `mood/mood-face.ts`). To add an icon, add its paths (24×24 grid) to `ICONS`.

**Units:** the database and API always use kg, km and cm. `shared/units.ts` holds the chosen units as a signal, and every formatter and form converts through it. If a form shows a stored value and you don't change it, the exact stored number is kept. So opening a 62.5 kg workout in lb and saving it can't turn it into 62.49 kg, or into a fake record.

API: `PUT /api/profile`, `PUT|GET|DELETE /api/profile/photo`, `GET /api/profile/stats?today=`, `GET /api/profile/export`, `GET|POST /api/measurements`, `DELETE /api/measurements/{id}`.

## Light and dark theme

The app follows the device's light or dark setting until you choose one: with the sun/moon button
in the top bar, or under *Account → Appearance* (Device, Light, Dark). The choice is saved per browser.

- Every colour is a CSS variable in `frontend/src/styles.scss`, with one block per theme.
  Use the variables in components, not raw colours.
- The light theme's artwork (leaf sprigs, dashboard banner) is in `frontend/public/theme/` as SVG files.
- `core/theme.service.ts` sets `<html data-theme="light|dark">`. A small script in `index.html`
  does the same before the first paint, so the page doesn't flash the wrong theme.

## Next up

- Phone access: a tunnel (Cloudflare Tunnel / ngrok) or deploy, since passkeys need https
  (or localhost) and won't work on a `192.168.x.x` address.
