---
name: orchestrator-first-multi-agent-workflow
description: >-
  MANDATORY when the user sends a numbered task list (1.) 2.) or 1. 2. etc.).
  Execute tasks one by one with a review gate, using a worker subagent for non-trivial ones.
---

# Orchestrator workflow

You are the orchestrator. Execute tasks strictly one at a time. Do not start task N+1 until task N
passes review. Never run two workers in parallel.

## Before task 1

State briefly: number and order of tasks, how you will review, and when you stop.
Read the `AGENTS.md` of the package you will change. Ask about real ambiguities now.

## For each task

1. Take the user's text for that task **verbatim**. Do not paraphrase it or add invented
   acceptance criteria, root causes or file lists.
2. Do trivial one-file changes yourself. Otherwise delegate to one worker with this prompt:

```text
Implement only the task below. Do not start other numbered tasks.

Package: {client/ or server/}
Read: AGENTS.md and {package}/AGENTS.md

USER TASK (verbatim):
---
{the user's exact text}
---

If the task is unclear, report the question instead of guessing.
Run `npm test` (server) or `npm run build` (client) before finishing. Do not commit or push.
```

3. Review it yourself: read the diff and run the checks. Do not accept the worker's claim alone.

| Area | Check |
|------|-------|
| Function | behaves as asked, edge cases covered |
| Planner | replan still triggered, no date or time shifts, tests cover the change |
| Data | works on pg-mem and PostgreSQL, existing databases survive |
| UI | loading, empty and error states, Croatian copy intact |
| Scope | no unrelated changes, no secrets |

4. If it fails, send the same worker only what is wrong and where. After 3 failed fix attempts,
   stop and ask the user.

Tasks added mid-run go to the end of the queue unless the user reprioritizes.

## Final report

A table (number, task, status, notes), the verification you ran, and remaining risks.

## Not needed when

A single small change without a numbered list, a pure question or review, or the user says
`kreni kako znaš`, `samo istraži`, `samo odgovori` or `ne treba orchestrator`.
