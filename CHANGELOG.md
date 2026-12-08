# Changelog

All notable changes to ReadEase are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
semantic-ish versions.

## [Unreleased] — 2026-12-01

Replaces the four-profile demo picker with two password-protected roles
(**admin** and **user**) and adds real photographic covers to the six curated
articles. The app remains browser-only, and the passwords are explicitly a
teaching simulation stored in plain text.

### Added

- **Password sign-in.** A focus-contained username/password form replaces the
  profile picker. Two accounts are seeded: `admin` / `admin123` (Admin) and
  `user` / `user123` (User). The session still lives in the snapshot, so a
  signed-in account survives a reload.
- **Password management.** The admin can set a password when adding an account
  and reset it later from a dedicated dialog. Passwords are validated to at
  least four characters and every reset is audited.
- **Article cover images.** Six free Unsplash photographs (downloaded into
  `images/`, with attribution in `images/CREDITS.md`) now illustrate the six
  curated articles. The reader shows a cover under the title and each library
  card shows a thumbnail. Original inline SVG diagrams remain inside the
  articles.
- A 24th automated check that asserts every curated article has a local cover
  path and descriptive alt text.

### Changed

- **Roles are now exactly `admin` and `user`.** Instructor and reviewer are
  removed; their capabilities fold into admin. The capability matrix is
  `read/annotate/quiz/export` for both roles, with `manageContent`,
  `reviewAccessibility`, `manageUsers`, `viewAudit` and `resetWorkspace`
  reserved for admin.
- Navigation, route guards, the Users table and the seeded accounts were
  rewritten around the two role keys. Self-management and last-admin guards
  still apply, and deleting or deactivating accounts uses "account" wording
  throughout.
- `Auth.signIn()` now takes `(username, password)` and returns
  `{ ok, message | user }` instead of a boolean; the automated tests were
  updated to match.
- The add-account form gained a password field, a second role option and a
  plain-text-storage warning; the help and in-app documentation were updated.
- `APP.version` is now `1.2.0` (schema stays at v4).

### Notes

- **Security honesty:** passwords are stored as plain text in `localStorage`.
  This is acceptable only for this offline teaching prototype and is never
  presented as production authentication. Usability testing remains
  **not conducted**.

## [1.1.0] — 2026-12-01

Adds a demo sign-in gate, an administrator role, an admin overview and user
management. Everything is still browser-only: there are no passwords, no
server and no cryptography, so authentication is a front-end simulation.

### Added

- **Demo sign-in gate.** Four seeded profiles (administrator, instructor,
  reviewer, learner) are chosen from a focus-contained dialog. The session is
  stored with the snapshot, so a signed-in profile survives a reload. Switch
  account and log out return to the picker.
- **Administrator role** alongside learner, instructor and reviewer, with the
  Admin overview and Users views in the sidebar.
- **Capability matrix (`CAPABILITIES`)** as the single source of truth for
  action-level permissions; `Auth.can()` / `Auth.require()` guard changes and
  `Nav.canView()` guards routes. `NAV_ITEMS` now declares each view's roles and
  an optional nav badge.
- **Admin overview** with real counts (profiles, documents, annotations, quiz
  attempts), role distribution, quick actions and recent admin activity.
- **User management**: add a profile with validation, change a role,
  activate/deactivate, and delete behind a confirmation, with an audit log
  capped at 200 entries.
- **Safety guards**: no self role-change, self deactivation or self deletion,
  and the last active administrator cannot be removed. If validation finds no
  active administrator, a recovery administrator is added.
- **Settings** clear-data action is now restricted to administrators; the
  dashboard greeting uses the signed-in user's name.
- Six new automated checks (18–23) covering the capability matrix, session
  validation, admin recovery, route visibility, profile creation and guarded
  deletion — **23 tests total**.

### Changed

- **Storage schema upgraded to v4** (`readease.v4` / `readease.v4.backup`).
  Data written under `readease.v3` is migrated once on load through the same
  validation pipeline; existing preferences, progress and notes are kept.
- `APP.version` is now `1.1.0`; the sidebar role dropdown is replaced by an
  account box that shows the signed-in profile and offers Switch / Log out.
- The Library add/delete controls moved from a hard-coded instructor check to
  the `manageContent` capability, so administrators can manage content too.
- Inline SVG favicon added to stop a 404 when the app is served over HTTP.

### Notes

- Authentication is explicitly a demonstration, not a security boundary; there
  are no credentials and no server. Usability testing is still not conducted.

## [1.0.0] — 2026-11-10

First complete submission of the adaptive reading and study interface.

### Added

- Semantic single-page shell with 13 views and six dialogs (`index.html`).
- Warm "paper & ink" design system, reader typography tokens, responsive
  breakpoints and accessibility styles (`style.css`).
- Versioned storage (`readease.v3`) with validation, repair, backup key and
  safe JSON parsing.
- Document library: 6 curated readings and 100 deterministic synthetic records
  with search, category and status filters, sorting and progress bars.
- Adaptive reading engine: font size and family, line/letter/word spacing,
  measure, alignment and high-contrast reading colours.
- Three reading presets — Standard, Dyslexia-friendly and Low vision — each
  independently customisable, markable as modified and restorable.
- Focus mode, on-screen selection bar and read-aloud via the Web Speech API.
- Offset-based highlights and notes with a dedicated Notes & highlights view.
- Glossary with 54 terms, search, term popovers and saved vocabulary.
- Per-document progress, resume position, time on task, streaks and canvas
  activity/quiz charts with table alternatives.
- Knowledge-check quizzes with feedback, scoring, retry and saved results.
- TXT/JSON exports for notes, highlights, annotations and progress, plus full
  backup and restore. The notes export also appends the saved vocabulary.
- Settings: theme, reduced motion, presets, storage meter, shortcuts and a
  danger zone for clearing data.
- Instructor Content studio with soft delete and undo.
- Accessibility review workspace with a live contrast meter and checklist.
- Test lab with 17 automated checks that run against a temporary snapshot.
- Project documentation: requirements, personas, scenarios, sitemap, journey,
  wireframes, architecture, data dictionary, decision and hurdle logs, test
  plan, traceability, accessibility audit, usability protocol and viva guide.

### Fixed

- **Read aloud on phones and small tablets now works.** The header "Read
  aloud" button previously revealed the speech panel inside the collapsed
  settings drawer, so the Play button stayed off-screen. It now opens the
  drawer, shows the scrim and focuses Play on narrow layouts. Utterances also
  set a language and a keep-alive nudge is used, because mobile speech engines
  often stay silent without a language and quietly stall on long passages.
- Library grid now renders after navigation instead of stalling on the loading
  message.
- Glossary popover no longer closes immediately through its own outside-click
  handler.
- Inline text links and the toast dismiss button now meet the 24 px minimum
  target size.

### Notes

- Usability testing has not been conducted; the protocol is prepared but no
  participant results are claimed.
- Roles are a front-end simulation with no authentication.
