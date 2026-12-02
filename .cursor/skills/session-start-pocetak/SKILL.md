---
name: session-start-pocetak
description: >-
  MANDATORY when the user says POCETAK or asks to continue StudyFlow work. Read the handoff,
  git state and package AGENTS.md before any implementation.
---

# Session start (POCETAK)

When the user says **POCETAK** (or "Nastavi StudyFlow rad"), do this first, before coding:

1. Read `docs/HANDOFF_CURRENT.md`, if it exists.
2. Read the newest file in `local/handoffs/` (by date in the filename), if any.
3. Check `git status` and `git log --oneline -5`: uncommitted work is part of where things stopped.
4. Read `AGENTS.md` in the package you will touch (`client/` or `server/`).

If there is no handoff, say so and report from git instead.

Then briefly confirm where work stopped and ask only if the next task is unclear.
Do not invent tasks from the handoff "Next" list unless the user asks for them.
