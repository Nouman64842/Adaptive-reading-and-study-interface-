# Architecture

ReadEase is a single-page application with **no build step**. The browser loads
one HTML document, one stylesheet and one script. Understanding the data flow
below is enough to reason about any feature.

## Layers

```
┌───────────────────────────────────────────────────────────────┐
│ index.html — semantic shell, 15 view sections, 8 dialogs      │
│   sign-in gate · header · nav (roles) · main > section.view    │
│   · aside · dialogs                                            │
└───────────────▲───────────────────────────────┬───────────────┘
                │ classes / data-* attributes    │ delegated events
┌───────────────┴───────────────────────────────▼───────────────┐
│ style.css — tokens → base → layout → components → responsive  │
└───────────────────────────────────────────────────────────────┘
┌───────────────────────────────────────────────────────────────┐
│ script.js (IIFE)                                               │
│                                                                │
│  Content ──► State.data ◄──► Storage (localStorage)            │
│                  │                       ▲                     │
│                  ▼                       │ save()              │
│   Views / renderers ──► DOM ──► events ──┘                     │
│                  ▲                                             │
│                  │                                             │
│   Preferences ───┘ (CSS custom properties on the reader)       │
└───────────────────────────────────────────────────────────────┘
```

## Modules (in load order)

1. **APP / constants** — app name, version, `dataVersion`, storage keys and the
   legacy key list, the two roles, the capability matrix, seeded accounts, nav
   list, preset definitions.
2. **Utils** — DOM helpers (`$`, `$$`), escaping, formatting, debounce, seeded
   PRNG, colour maths.
3. **Validation** — `sanitize()` repairs a loaded snapshot; parses numbers,
   clamps ranges, coerces enums, validates users/session/audit and refuses
   future schema versions.
4. **Storage** — wraps `localStorage`, keeps a backup key, migrates the legacy
   key on first load, tracks byte size and exposes `load`, `save`, `snapshot`,
   `clearAll`, `restoreBackup`, plus a `testMode` flag used by the test lab.
5. **State** — the single mutable object: `data`, current view, current document,
   selection, quiz session, speech session, chart instances.
6. **Content** — the curated readings, the deterministic synthetic generator,
   the glossary and the quiz question bank.
7. **UI** — dialogs (`<dialog>`), toasts, the polite live region, the storage
   meter and the storage-error banner.
8. **Preferences** — presets, overrides, typography clamping and the mapping to
   CSS custom properties.
9. **Auth** — credential sign-in (username + plain-text password), session,
   `role()`, `can()`/`require()` capability checks, password reset, the sign-in
   gate and the account box.
10. **Nav** — role-aware build of the sidebar, `go`/`show`, `canView()` route
    guards and the hash router.
11. **Reading** — renders blocks, wires the rail, restores scroll position,
    records progress, toggles focus mode.
12. **Library** — filter/sort/render, soft delete, undo, restore samples.
13. **Annotations** — selection capture, offset maths, overlap checks, notes.
14. **Glossary** — search, popover, saved vocabulary.
15. **Progress** — per-document stats, streaks, chart data.
16. **Charts** — DPR-aware canvas drawing plus matching data tables.
17. **Quiz** — build, answer, feedback, scoring and result storage.
18. **Speech** — Web Speech queueing, highlighting and unsupported handling.
19. **Export** — TXT/JSON builders, downloads and backup/restore.
20. **Settings** — theme, reduced motion, backup, reset, shortcut reference.
21. **Reviewer / Studio** — the two admin-only workspaces.
22. **Admin** — the overview renderer, account management (add/password/role/
    status/delete), the last-admin guards and the audit log.
23. **Tests** — the automated suite and its runner/report.
24. **App** — bootstrap, global shortcuts, dialog wiring, `applyData()`.

## Data flow for a typical action

Example: the user increases font size.

```
pointer/keys on the rail
   → delegated click handler in Reading
   → Preferences.nudge('size', +1)
       → Preferences.clamp(...)  (validation)
       → Preferences.set()       (state.data.prefs)
       → Preferences.apply()     (write CSS custom properties)
       → Preferences.save()      (Storage.save → localStorage)
       → Preferences.updateRail() and isModified() to update labels
   → UI.announce('Font size 20 → 21')  (a11y live region)
```

Every write path goes through `Preferences`/`Storage`, so validation and
persistence happen in one place.

## Permission flow

```
username + password submitted on the gate
   → Auth.signIn(username, password)
       → compare against users[].password (plain text)
       → State.data.session = { userId, since }
       → State.data.prefs.role = user.role
       → Nav.build()      (sidebar shows only the role's routes)
       → Nav.go('admin' | 'dashboard')

direct route or action attempt
   → Nav.canView(view)   reads NAV_ITEMS[view].roles vs Auth.role()
   → Auth.can(capability) reads CAPABILITIES[capability] vs Auth.role()
```

Route visibility and action permission read the same role names from two
declared tables (`NAV_ITEMS` and `CAPABILITIES`), so a hidden view and a
forbidden action cannot drift apart. This is a front-end simulation: there is
no server and no cryptography, and passwords are stored in plain text in
localStorage, so it is a demonstration and usability device rather than a
security boundary.

## Why no framework

A framework would hide the exact wiring an HCI viva asks about. Escaped template
strings plus event delegation are enough for a data set of this size, keep the
source readable, and guarantee the app runs straight from the file system.
