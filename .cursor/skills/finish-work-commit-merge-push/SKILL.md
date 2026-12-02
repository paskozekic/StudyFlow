---
name: finish-work-commit-merge-push
description: >-
  MANDATORY when the user says GOTOVO, "Gotov sam s ovim radom", or asks to finish work:
  test, build, commit, integrate origin/main, push and write a handoff.
---

# Finish work (GOTOVO)

Do the steps in order. If a step fails, stop there, fix it or report it.

1. **Check** - `git status` and read the diff. No `server/.env`, secrets, calendar URLs,
   `.claude/` or `local/` in the commit. If `local/` is not in `.gitignore`, add it.
2. **Verify** - `npm test` and `npm run build` must pass. For schema or SQL changes also run the
   PostgreSQL tests (see `server/AGENTS.md`). There is no CI, so this is the only gate.
3. **Docs** - update `README.md` if features, commands, structure or API changed.
4. **Commit** - on `main`, short Croatian message that says why. No AI attribution lines.
5. **Integrate** - `git pull --rebase origin main`. If a conflict is not obvious, stop, show it and ask.
   If anything new came in, repeat step 2.
6. **Push** - `git push origin main`. Never force-push.
7. **Handoff** - write `local/handoffs/YYYY-MM-DD.md` and update `docs/HANDOFF_CURRENT.md`
   (Done / Next / Decisions / Key files / Test results). Commit and push `docs/HANDOFF_CURRENT.md`;
   never commit `local/`.
8. **Restore local app** - `npm run db:up`, then `npm run dev`, and check that
   `http://localhost:3001/api/courses` and `http://localhost:5174` respond.

Final report: commit SHA, what was pushed, test and build results, handoff path.
Say plainly which checks were skipped and why.
