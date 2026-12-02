# AGENTS.md - client (React + Vite)

## Mission

One page for a student: a calendar with study sessions and deadlines, plus buttons that open pop-up windows.

## Scope

- In: calendar, day plan, pop-up forms, progress view, FER calendar import UI.
- Out: planning rules and validation authority (they belong to `server/`).

## Conventions

- Plain JavaScript and JSX, plain CSS in `src/styles.css`. Do not add TypeScript, a router, a state
  library or a UI framework unless asked.
- All requests go through `src/api.js`; reads use `src/useApi.js`.
- A new pop-up uses `components/Modal.jsx` and is registered in `MODALS` in `App.jsx`.
- After a write, call `onChange` so open views reload (the `version` counter).
- Shared labels, activity colors and the `Loading`, `ErrorMessage`, `Empty` components are in
  `components/common.jsx`. Reuse them.
- Free and busy time share one window and one weekly form. Keep them behaving the same way.

## UI rules

- Every view that loads data handles loading, empty and error states.
- Server warnings (not enough time before a deadline) must stay visible to the student.
- Lists that can grow scroll inside their pop-up instead of stretching it.
- Keep accessibility: labelled buttons and fields, keyboard use, `Escape` closes a pop-up.
- Croatian copy with proper diacritics.

## Verify

`npm run build`, then check the changed screen in a browser with `npm run dev` (port 5174),
including a narrow viewport for layout changes. There are no frontend tests.
