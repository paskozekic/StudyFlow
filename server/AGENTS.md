# AGENTS.md - server (Express API and planner)

## Mission

REST API, validation, free-time calculation, study planning and FER `.ics` import.

## Layout

| File | Responsibility |
|------|----------------|
| `src/app.js` | routes, input validation, error responses |
| `src/planner.js` | hours per day and time slots; pure function, no database or clock |
| `src/freeTime.js` | availability minus busy time minus the past |
| `src/planService.js` | connects planner and database, serialized replanning |
| `src/ics.js` | `.ics` parsing and FER event classification |
| `src/importService.js` | import preview, apply, subscription sync |
| `src/db.js`, `src/schema.sql` | PostgreSQL or pg-mem, schema |

## Planning invariants

- Any write that changes obligations or free/busy time triggers `planner.replan()`.
- Replanning keeps sessions that already started and rebuilds future ones.
- Unfinished sessions from earlier days become `missed`.
- Obligations the student deleted or unchecked are not brought back by calendar sync.
- Re-import replaces future imported blocks and updates exam dates without duplicates.

## Dates and time

- Dates are `YYYY-MM-DD`, times are local `YYYY-MM-DDTHH:MM` strings. Weekday `0` is Sunday.
- Use `src/dates.js`. Do not convert through local `Date` objects in new date arithmetic.
- Time comes from the injected `now` so tests stay deterministic.

## Database

- Queries are parameterized. Table or column names in SQL strings come only from constants in code.
- SQL must work on both pg-mem and real PostgreSQL.
- `schema.sql` is split on `;`, so its comments must not contain one.
- The schema uses `CREATE TABLE IF NOT EXISTS`: editing a table definition does **not** change an
  existing database. For a new column, add an explicit idempotent `ALTER TABLE` step and check it
  against a database created with the old schema.

## API

- Validate input in `app.js`; errors are `{ error }` with a Croatian message.
- Do not expose internal error details in responses.

## Calendar URL

The server fetches a URL supplied by the user. Today it checks the protocol (`http`/`https`), sets a
timeout and limits the text size after download; it does not block private or local addresses.
Do not weaken these checks, and raise this gap before the app is hosted for others.

## Verify

- `npm test` (in-memory). Tests use `node:test`; `fetchText` and `now` are injected, so no network calls.
- For schema or SQL changes also run `npm run test:pg -w server` with `TEST_DATABASE_URL` set to the
  separate `studyflow_test` database (see README).
