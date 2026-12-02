# CLAUDE.md - StudyFlow workspace

Claude Code entry point. The source of truth is `AGENTS.md` (shared with Cursor/Codex); edit that, not this file.

@AGENTS.md

## Always-apply rules (mirrors Cursor `alwaysApply: true`)

@.cursor/rules/session-start-pocetak.mdc
@.cursor/rules/finish-work-commit-merge-push.mdc
@.cursor/rules/orchestrator-numbered-tasks.mdc
@.cursor/rules/detailed-clarifying-questions.mdc
@.cursor/rules/croatian-utf8-windows.mdc

## Claude Code notes

- Skills live in `.agents/skills`. Read the `SKILL.md` files from there; `.cursor/skills` holds copies, so keep them in sync.
- Before changing a package, read its `AGENTS.md` (`client/AGENTS.md` or `server/AGENTS.md`); they are not auto-loaded.
