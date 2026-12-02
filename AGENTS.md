# AGENTS.md - StudyFlow workspace

Study planner for FER students. The student enters courses, exams, deadlines and estimated study
hours; StudyFlow builds a daily schedule from free time and replans when a session is missed.
Product overview, features and API table: [README.md](README.md).

One git repo, npm workspaces:

| Package | Path | Stack | AGENTS.md |
|---------|------|-------|-----------|
| Frontend | `client/` | React 19 + Vite | [client/AGENTS.md](client/AGENTS.md) |
| API and planner | `server/` | Node 22+, Express 5, PostgreSQL / pg-mem | [server/AGENTS.md](server/AGENTS.md) |

The prototype is single-user with no login. Do not add auth, accounts or multi-user data unless asked.

## Commands

| Command | What it does |
|---------|--------------|
| `npm install` | install both workspaces |
| `npm run db:up` | PostgreSQL in Docker on port 5433 |
| `npm run dev` | API on `localhost:3001` + frontend on `localhost:5174` |
| `npm test` | planner and API tests (in-memory database) |
| `npm run build` | production frontend build |

In Windows PowerShell with script execution disabled, use `npm.cmd`.

## Session shortcuts (mandatory)

| User says | Agent does |
|-----------|------------|
| **POCETAK** | Read the handoff and package AGENTS, then continue. Follow [session-start-pocetak](.agents/skills/session-start-pocetak/SKILL.md). |
| **GOTOVO** (or **Gotov sam s ovim radom**) | Test, build, commit, integrate `origin/main`, push, handoff. Follow [finish-work-commit-merge-push](.agents/skills/finish-work-commit-merge-push/SKILL.md). |

## Numbered task lists

A numbered task list means one task at a time with a review gate between tasks. Follow
[orchestrator-first-multi-agent-workflow](.agents/skills/orchestrator-first-multi-agent-workflow/SKILL.md).

## Clarifying questions

When anything important is unclear, ask before implementing, in detailed Croatian sentences:

1. Restate what the user said.
2. Ask what you need to know and why it changes the result.
3. Offer answer options that describe complete outcomes, never short cryptic labels.

## Language

- UI text, API error messages, code comments, README and commit messages are Croatian.
- Follow [.cursor/rules/croatian-utf8-windows.mdc](.cursor/rules/croatian-utf8-windows.mdc) so diacritics are not corrupted.

## Safety rules

- Never commit `server/.env` or any secret. `server/.env.example` is the template.
- A saved FER calendar URL is private to the student: do not log it, put it in tests or commit it.
- Never point `TEST_DATABASE_URL` at a database with real data: tests drop its schema.
- Do not delete the Docker volume `studyflow-data` without the user's explicit approval.

## Git

- Remote `origin`, single branch `main`.
- No `Co-Authored-By` or other AI attribution lines in commits or PRs.
- `.claude/` and `local/` stay untracked.
- Commit and push only when the user asks (GOTOVO counts as asking).

## Keep docs in step

A change to features, commands, project structure or API routes updates `README.md` in the same change.

## Review guidelines

Report serious, actionable findings in three sections. If a section has none, say so.

1. **Architecture / Maintainability** - bypasses existing services or components, duplicated logic,
   planner logic mixed into routes, database access from the planner.
2. **Requirements / Behavior / Regression Risk** - missing requirement or edge case; loading, empty
   and error states; replanning not triggered; date or time shifts; re-import creating duplicates;
   tests that do not check the behavior.
3. **Security / Data Safety** - unvalidated input, SQL built from user input, unsafe fetching of a
   user-supplied URL, secrets or the calendar URL leaking, data loss on existing databases.
