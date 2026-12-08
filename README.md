# ReadEase — Adaptive Reading & Study Interface

**Student:** Nouman Ahmed · **SAP ID:** 64842 · **Project 28** · **5th Semester BSCS**
**Course:** Human-Computer Interaction & Computer Graphics

ReadEase is a browser-only adaptive reading and study workspace built with **HTML5, CSS3 and vanilla JavaScript**. It runs by opening `index.html` — no server, build step, framework or internet connection is required.

> **Honesty note.** Personas, scenarios and the usability protocol in this document are *design plans* for the assignment, not findings from real participants. No usability sessions have been run, so no observation notes, task times or SUS scores are invented. The accessibility checklist records items that were implemented and manually verified; it is not a formal WCAG certification. All names, readings and statistics in the app are synthetic teaching content.

---

## 1. Run it

1. Open the `ReadEase` folder.
2. Double-click `index.html` (or right-click → *Open with* → your browser).
3. Recommended: a current Chrome, Edge or Firefox.

All data is stored in this browser through `localStorage`. Nothing is uploaded anywhere. To wipe everything, use **Settings → Danger zone → Clear all data** (admin only). On first load a **sign-in form** asks for a username and password. Two accounts are seeded: `admin` / `admin123` and `user` / `user123`. This is a front-end simulation, not real authentication.

---

## 2. Files and conventions

| File | Purpose |
| --- | --- |
| `index.html` | Semantic application shell and all view markup (15 views incl. Admin and Users, 8 dialogs) |
| `style.css` | Design tokens, layout, components, responsive and accessibility styles |
| `script.js` | Modular application logic (storage, reading engine, annotations, quiz, tests…) |
| `README.md` | This document |
| `images/` | Six downloaded Unsplash photographs used as article covers, plus `CREDITS.md` |
| `ReadEase.zip` | Submission archive containing the source files, docs and `images/` |

Rules that were kept throughout:

- **No inline CSS and no inline JavaScript.** `index.html` links `style.css` and `script.js`.
- **No third-party UI libraries.** No React, Vue, Angular, Bootstrap, Tailwind or jQuery. No backend.
- Only browser APIs are used: `localStorage`, Web Speech API, Canvas, SVG, `File`/`Blob`, `<dialog>`.
- Runtime-computed widths (progress bars, chart canvases) are set through `element.style` in JavaScript, never as `style="…"` attributes in the HTML.
- Article photographs are stored locally in `images/` so the app still runs fully offline.

---

## 3. Feature overview

| Module | What it does |
| --- | --- |
| **Password sign-in** | Username/password gate; session persists across reload; switch account / log out |
| **Dashboard** | Greeting (with the signed-in user's name), continue-reading list, focus stats, bookmarks, recent activity |
| **Library** | 106 documents; search, category filter, status filter and sorting |
| **Reader** | Structured article rendering, typography rail, presets, focus mode, read-aloud |
| **Reading engine** | Font size/family, line/letter/word spacing, measure, colours, alignment, themes |
| **Presets** | **Standard**, **Dyslexia-friendly**, **Low vision** — each independently customisable and restorable |
| **Glossary** | 54 terms with definitions and examples; search; saved vocabulary |
| **Annotations** | Highlights and notes anchored to text offsets; list/edit/delete |
| **Progress** | Per-document percentage, time on task, resume position, streaks, completion |
| **Read aloud** | Web Speech API with play/pause/resume/stop, rate and voice selection |
| **Knowledge check** | 4-question quiz per curated reading with feedback, score and saved results |
| **Export centre** | Notes (with saved vocabulary), highlights, annotations, progress as TXT/JSON, plus full backup and restore |
| **Settings** | Theme, reduced motion, presets, storage meter, shortcuts, backup, reset |
| **Accessibility review** | Live contrast ratio, preset comparison, checklist with timestamps |
| **Content studio** | Admin creates/edits/deletes documents, glossary terms and quiz questions |
| **Admin overview** | Admin sees real workspace counts, role distribution, quick actions and recent admin activity |
| **Users** | Admin adds accounts, changes roles, resets passwords, activates/deactivates and deletes, with an audit log |
| **Project documentation** | The in-app version of this document (15 sections) |
| **Test lab** | 24 automated tests with real pass/fail counts |

---

## 4. Password sign-in and the two roles

Sign-in is a **front-end simulation** — there is no server and no cryptography, so it is a demonstration and usability device, not a security boundary. On first load a gate asks for a **username and password**; the successful sign-in is stored as a `session` in the same local snapshot, so it survives a page refresh. **Switch** and **Log out** in the sidebar return you to the sign-in form.

| Account | Username / password | Role | Can do |
| --- | --- | --- | --- |
| Nouman Ahmed | `admin` / `admin123` | **Admin** | Everything a user can do, plus the Admin overview, Users, Content studio and Accessibility review |
| Ayesha Malik | `user` / `user123` | **User** | Read, customise typography and presets, annotate, use the glossary, take quizzes, track progress, export |

The admin can add accounts (with a password), change roles, reset passwords, activate/deactivate and delete them. New accounts are stored with the same plain-text password field as the seeds.

Two layers enforce what each role sees and does, and both read the same role names:

- **`NAV_ITEMS`** declares the `roles` that may open each view, and `Nav.canView()` checks it against the signed-in role. Direct navigation to a hidden route falls back to the dashboard.
- **`CAPABILITIES`** is the action-level matrix. Code calls `Auth.can(capability)` (or `Auth.require()`) before a change, so a user cannot run an admin action even if it is invoked directly.

Admin guards: you cannot change your own role, deactivate yourself, delete yourself, or remove the last active admin. Every sign-in and management action is written to an audit log capped at 200 entries. If validation ever finds no active admin, a recovery admin is added rather than silently reactivating an account that was deliberately switched off.

> **Security honesty.** This build stores passwords as **plain text in `localStorage`**. That is acceptable only because it is an offline teaching prototype with no real accounts; it must never be presented as production authentication.

Destructive document deletion is a **soft delete**: the record moves to `removedDocs` and can be restored with undo, so notes and progress are never destroyed by accident.

---

## 5. Requirements

### 5.1 Functional requirements

| ID | Requirement | Module |
| --- | --- | --- |
| FR-01 | Library search, category/status filters and sorting. | Library |
| FR-02 | Add, edit and delete documents with validation and undo. | Studio |
| FR-03 | Adjust font size, family, line/letter/word spacing and measure. | Reading engine |
| FR-04 | Apply and customise three reading presets; restore defaults. | Presets |
| FR-05 | Highlight text, add/edit/delete notes and list annotations. | Annotations |
| FR-06 | Glossary lookup, search and saved vocabulary. | Glossary |
| FR-07 | Automatic progress, resume position and completion tracking. | Progress |
| FR-08 | Read aloud with pause, resume, stop, rate and voice. | Speech |
| FR-09 | Quiz with feedback, score, retry and saved results. | Knowledge check |
| FR-10 | Export notes, highlights, annotations, progress and full backup. | Export |
| FR-11 | Persist preferences and study data across refresh. | Storage |
| FR-12 | Username and password sign-in, role-specific navigation and a capability matrix for permissions. | Auth / Roles |
| FR-13 | Admin overview with real counts, account management (including password reset) and an audit log. | Admin |

### 5.2 Non-functional requirements

- Runs **offline** from `index.html` with no build step and no backend.
- **WCAG 2.2 AA** target: contrast, focus visibility, labels, semantics, reduced motion, full keyboard path.
- **Responsive** at 360 px, 768 px and 1280 px **without horizontal page scrolling**.
- Predictable feedback for every action; destructive actions are recoverable.
- Data **validation, versioning, backup and safe JSON parsing**.
- Charts expose **text and table alternatives**.

---

## 6. Four user personas

> Design assumptions for the assignment, not interview findings.

| Persona | Background | Goal |
| --- | --- | --- |
| **Hira, 20 — learner** | Reads long PDFs late at night; loses her place often and dislikes visual noise. | Finish assigned readings without eye strain. |
| **Bilal, 23 — dyslexic reader** | Finds dense serif text tiring; prefers generous spacing, short lines, cream background; uses the keyboard. | Read for 30 minutes with fewer breaks. |
| **Mrs. Fatima, 57 — low vision** | Needs large, high-contrast text and clearly visible controls; zooms the browser. | Read and navigate without zooming into hidden controls. |
| **Mr. Danish, 34 — admin** | Prepares reading packs and checks that questions match the text. | Publish a reading and five questions in ten minutes. |

---

## 7. Seven user scenarios

1. **Find and open** — Hira searches "memory", filters to Cognitive Science, opens a document and continues from her saved position.
2. **Adapt the page** — Bilal switches to the dyslexia-friendly preset, increases line spacing, shortens the measure and saves the change to that preset.
3. **Annotate** — Hira selects a sentence, highlights it yellow, adds a note, then finds it later in Notes & highlights.
4. **Check understanding** — After reading she completes the knowledge check, reads the explanation for a wrong answer and retries.
5. **Manage content** — Mr. Danish signs in as the admin, adds a reading with headings and a list, then adds a quiz question and a glossary term.
6. **Review accessibility** — The admin compares preset contrast ratios, tabs through the reading surface and records checklist evidence.
7. **Administer the workspace** — Nouman signs in as the admin, reviews the overview counts, adds an account, resets a password, deactivates a dormant account and checks the audit log.

---

## 8. Sitemap and primary journey

```
Sign-in gate (username + password)
├── Dashboard
├── Library ──► Reader ──► Notes
│                 ├── Knowledge check
│                 ├── Read aloud
│                 └── Document details
├── Glossary
├── Notes & highlights
├── Progress
├── Knowledge check
├── Export centre
├── Admin overview        (admin)
├── Users                 (admin)
├── Settings
├── Accessibility review  (admin)
├── Content studio        (admin)
├── Project documentation
└── Test lab
```

**Primary journey:** Dashboard → Library → open document → adjust preset → read → highlight → add note → complete quiz → Progress → Export. Each step keeps the document reachable through the back button and the reader's saved position.

---

## 9. Wireframes

### Desktop — reader with settings rail

```
┌──────────┬────────────────────────────┬───────────┐
│ header   │ document title · progress   │           │
├──────────┼────────────────────────────┼───────────┤
│          │ H2 heading                  │  preset   │
│ sidebar  │ paragraph …  paragraph …    │  rail     │
│  nav     │ H2 heading                  │  size     │
│          │ [highlighted text]          │  spacing  │
│          │ table with caption          │  theme    │
│          │ figure + alt-text image     │  read     │
│          │                             │  aloud    │
├──────────┴────────────────────────────┴───────────┤
│ reader footer: mark complete · next document       │
└────────────────────────────────────────────────────┘
```

### Tablet — the rail collapses to a top bar

```
┌────────────────────────────────────────────────────┐
│ ☰  ReadEase         account ▾    theme  ?        │
├────────────────────────────────────────────────────┤
│ document title · progress bar                      │
│ [ preset chips: Standard · Dyslexia · Low vision ]  │
├────────────────────────────────────────────────────┤
│ H2 heading                                         │
│ paragraph …  paragraph …  paragraph …               │
│ table with caption (scrolls inside its frame)      │
│ figure + alt-text image                            │
└────────────────────────────────────────────────────┘
```

### Phone — single column, stacked

```
┌────────────────────┐
│ ☰  ReadEase   ?    │
├────────────────────┤
│ title · progress   │
│ [presets ▾]        │
│ H2 heading         │
│ paragraph …        │
│ paragraph …        │
│ H3 heading         │
│ quote block        │
│ table (scroll)     │
│ [mark complete]    │
├────────────────────┤
│ bottom nav (tap)   │
└────────────────────┘
```

The same wireframes are rendered inside the app under **Project documentation → 5. Sitemap, journey and wireframes**.

---

## 10. System architecture

One page, one stylesheet and one script. `script.js` is an IIFE containing small modules that share a single in-memory `State` object and one `Storage` adapter.

```
index.html (semantic shell + 15 view sections + dialogs + sign-in gate)
   │
style.css (tokens → base → layout → components → responsive → a11y → print)
   │
script.js
   ├── Utils / Validation
   ├── Storage            ⇄ localStorage (versioned key + backup key + legacy migration)
   ├── State (data, current document, quiz session, selection, speech)
   ├── Preferences + Reading engine (presets, typography, colours)
   ├── Content (6 curated + 100 synthetic documents, 54 glossary terms, quiz questions)
   ├── Auth (username/password, session, capability matrix, audit log)
   ├── Library / Glossary / Annotations
   ├── Progress / Charts (canvas + SVG)
   ├── Quiz / Speech / Export
   ├── UI (dialogs, toasts, announcements, storage meter)
   ├── Nav + Roles (route visibility)
   ├── Reviewer / Studio (admin workspaces)
   ├── Admin (overview, account management, audit log)
   ├── Tests (runs against a temporary snapshot)
   └── App (bootstrap, global shortcuts, backup/restore pipeline)
```

Rendering is deliberately simple: escaped template strings, event delegation on stable containers, and a re-render of only the affected view after a data change. There is no virtual DOM and no build tool, which keeps the whole system explainable in a viva.

---

## 11. Data dictionary

Everything is stored under one versioned key, `readease.v4`, with the previous snapshot copied to `readease.v4.backup`. Data found under the previous schema key `readease.v3` is migrated once on load and re-saved.

| Key | Type | Purpose |
| --- | --- | --- |
| `version` | number | Schema version (currently `4`) used for migration and recovery. |
| `prefs` | object | Theme, active preset, typography, speech rate/voice, default preset, role. |
| `progress[docId]` | object | `{ percent, seconds, lastOpened, sections }`. |
| `annotations[]` | array | `{ id, docId, blockId, start, end, text, color, note, createdAt }`. |
| `bookmarks[]` | string[] | Bookmarked document IDs. |
| `vocabulary[]` | array | Saved glossary terms with definition snapshots. |
| `quizResults[]` | array | `{ docId, score, total, date }`. |
| `activity` | object | `YYYY-MM-DD → seconds` used by the activity chart. |
| `history[]` | array | Recently opened document IDs and timestamps (capped at 30). |
| `customDocs[]`, `customGlossary[]`, `customQuestions[]` | array | Admin-created content. |
| `removedDocs[]`, `removedGlossary[]` | array | Soft-deleted content kept for undo/restore. |
| `presetOverrides` | object | Customised typography per preset. |
| `reviewChecks` | object | Manual accessibility-review checklist state and timestamps. |
| `users[]` | array | Accounts: `{ id, name, username, password, role, active, createdAt, lastLogin }`. Passwords are plain text for this demo. |
| `session` | object \| null | Signed-in account `{ userId, since }`; cleared on log out. |
| `auditLog[]` | array | Sign-ins and management actions, capped at 200: `{ id, at, actorId, actorName, action, target }`. |

`Validation.sanitize()` runs on load: missing fields are filled with defaults, out-of-range numbers are clamped, unknown enum values fall back, and a newer `version` is refused rather than mis-read. A successful repair is reported to the user instead of failing silently.

---

## 12. Design decision log

| Decision | Rationale | Trade-off |
| --- | --- | --- |
| Warm paper palette with a deep-green accent | Lower glare than pure white; the accent reads as calm rather than clinical. | Requires careful contrast tokens for the dim and contrast themes. |
| Settings rail beside the text | Changes are visible immediately, supporting recognition over recall. | Collapses to a drawer on small screens. |
| Reading colours as combined token sets | Guarantees legible defaults; a live contrast ratio warns on risky pairs. | Users cannot pick arbitrary colours from the reader rail. |
| Offset-based annotations | Fast and dependency-free; marks survive typography changes. | Highlights are limited to paragraphs and quotes, not tables. |
| Soft deletion for documents and glossary entries | Supports undo and protects against accidental loss. | Storage grows slightly until samples are restored. |
| Honest empty states | Charts and statistics show real data only; no fabricated activity. | A fresh install looks quieter. |
| Separate dyslexia and low-vision presets | The needs overlap but are not identical. | Two presets to explain and test. |
| Plain-text passwords stored in `localStorage` | The app must run offline with no backend. A username and password form gives a realistic sign-in flow while still exercising two role levels. | Not secure storage; honestly labelled a teaching simulation and never presented as production authentication. |
| One capability matrix (`CAPABILITIES`) plus per-view role lists | Actions and visible routes read the same role names from a single source of truth. | Adding a role means updating the matrix and the affected `NAV_ITEMS` entries. |

---

## 13. Hurdle log

**Technical hurdle — a persistent reading engine.**
The reading surface must keep typography, spacing, focus, speech and saved profiles consistent. ReadEase applies a single preferences object through CSS custom properties on the reading container, validates and clamps everything on load, anchors annotations to text offsets so they survive typography changes, and restores position from a saved scroll percentage after any layout change.

**Conflict hurdle — dyslexia-friendly vs low vision.**
The two needs overlap but are not identical. Dyslexia-friendly prioritises generous leading, tracking, word spacing and a short measure. Low vision prioritises a much larger size, high contrast and wider control targets. ReadEase keeps **separate presets and separate overrides**, lets either be customised, shows both in a comparison table, and never lets restoring one preset touch the other.

**Week-12 change request — structured documents.**
The block model was extended to headings, paragraphs, quotes, lists, tables and images. Tables use `caption`, `thead`, `th` and `scope`; images require alt text. Because progress is stored per document as a percentage plus section IDs, adding a table or an image does not discard reading position, and annotations re-validate their quoted text before drawing.

**Tooling hurdle — verifying shortcuts.**
Simulated `Alt` key presses through automation did not trigger the app's handlers because the harness intercepts them; dispatching a real `KeyboardEvent` on `document` works. This is a limitation of the test harness, not of ReadEase, and manual keyboard verification was used instead.

---

## 14. Test plan

### 14.1 Manual test cases

| ID | Test | Expected |
| --- | --- | --- |
| T-01 | Increase font size | Value rises by one step and applies to the article. |
| T-02 | Font size upper bound | Value never exceeds 40 px. |
| T-03 | Line spacing | Value changes and clamps between 1.2 and 2.6. |
| T-04 | Dyslexia preset | Applies a sans font, leading ≥ 2 and letter/word tracking. |
| T-05 | Preset restore | Customisation is removed and defaults return. |
| T-06 | Preferences persistence | Serialised preferences validate back to the same values. |
| T-07 | Progress save | Percent and time are restored after reload. |
| T-08 | Create annotation | A valid range creates an annotation with the quoted text. |
| T-09 | Delete annotation | The record disappears and storage updates. |
| T-10 | Glossary search | The query returns matching terms, case-insensitive. |
| T-11 | Quiz score | The correct count and percentage are calculated. |
| T-12 | Export build | TXT/JSON builders include real records. |
| T-13 | Contrast ratio | Black on white returns 21:1. |
| T-14 | Storage validation | Invalid fields are repaired without losing valid data. |
| T-15 | Duration format | Seconds format into readable minutes and hours. |
| T-16 | Keyboard path | Tab through the reader and rail without a mouse. |
| T-17 | Reduced motion | Enable "Reduce motion" in Settings. |
| T-18 | Role-based navigation | A user cannot reach the admin views; an admin can. |
| T-19 | Soft delete + undo | Delete a document in Studio, then undo. |
| T-20 | Error recovery | Corrupt the stored JSON, reload. |
| T-21 | Sign-in gate | The username/password form appears on a fresh load; correct credentials open the matching role. |
| T-22 | Session persistence | A signed-in account survives a reload. |
| T-23 | Add and validate an account | Duplicate usernames and short passwords are refused; the action is audited. |
| T-24 | Admin guards | Self role-change, self deactivation and removing the last admin are refused. |
| T-25 | Log out | Confirming log out clears the session and returns to the sign-in form. |

### 14.2 Automated tests (Test lab)

Open **Test lab** and choose **Run all tests**. The suite runs against a **temporary clone** of application data (`Storage.testMode`), then restores the real data, so running tests can never damage study content. The report shows the **actual** pass/fail/total counts at runtime — no count is hard-coded.

The last executed run reported **24 passed / 0 failed / 24 total**:

1. Clamp keeps numbers inside a limit and handles bad input
2. Rounding and formatting follow the documented steps
3. Safe JSON parsing reports success and failure
4. WCAG contrast-ratio maths matches black on white
5. Typography values are clamped and unknown choices rejected
6. Saved data is repaired and future versions are refused
7. The library contains 100 synthetic and 6 original texts
8. Structured documents have headings, paragraphs, alt text and table captions
9. Glossary has at least 50 unique terms with definitions
10. Every knowledge-check question has four valid options
11. All three presets apply their documented typography
12. Custom changes clamp, mark the preset modified and can be restored
13. Opening a document updates last-opened, history and reading percent
14. A highlight stores exact offsets and overlapping highlights are refused
15. Scoring counts only answers that match the answer key
16. Export builders include saved notes, highlights and progress
17. A JSON round-trip preserves preferences, annotations and progress
18. Curated articles carry a local cover image with descriptive alt text
19. The capability matrix separates users from admins
20. Passwords are checked and a session survives validation
21. Route visibility follows the signed-in role
22. Admins can add an account with a password and duplicates are refused
23. Deactivated accounts cannot sign in and self-management is guarded
24. Account deletion is confirmed, audited and cannot remove the last admin

> These are functional, unit-style checks. They do **not** replace the manual accessibility and usability checks. If a change makes a test fail, the runner displays the failing assertion and remains honest about the result.

---

## 15. Requirements traceability matrix

| Requirement | View | Module | Verification |
| --- | --- | --- | --- |
| FR-01 | Library | `Library` | Manual (search/filter/sort) + test 7 |
| FR-02 | Content studio | `Studio` | Manual (create/edit/soft-delete/undo) |
| FR-03 | Reader | `Preferences` | Tests 5, 11; T-01–T-03 |
| FR-04 | Reader | `Preferences` | Tests 11, 12; T-04–T-05 |
| FR-05 | Reader, Notes | `Annotations` | Test 14; T-08–T-09 |
| FR-06 | Glossary | `Glossary` | Test 9; T-10 |
| FR-07 | Progress | `Progress` | Test 13; T-07 |
| FR-08 | Reader | `Speech` | Manual (play/pause/resume/stop/rate/voice) |
| FR-09 | Knowledge check | `Quiz` | Test 15; T-11 |
| FR-10 | Export centre | `Export` | Test 16; T-12 |
| FR-11 | All | `Storage` | Tests 6, 17; T-06, T-14 |
| FR-12 | Sign-in gate, all | `Auth`, `Nav` | Tests 19, 20, 21; manual (switch account restricts/restores views) |
| FR-13 | Admin, Users | `Admin` | Tests 22, 23, 24; manual (overview counts, audit log, password reset) |
| NFR-a11y | All | `Accessibility review` | Manual checklist + Lighthouse (section 16) |
| NFR-offline | All | — | Open `index.html` with the network disconnected |
| NFR-responsive | All | `style.css` | Manual at 360/768/1280 px (section 17) |

---

## 16. Accessibility checklist and audit

Implemented and manually verified:

- Semantic landmarks: `header`, `nav`, `main`, `aside`, `footer`; one `h1` per view and ordered headings.
- Skip link to main content; a visible 3 px focus ring on every interactive control.
- Full keyboard path for navigation, reading controls, highlight bar and dialogs.
- Form labels tied to inputs; inline errors announced with `role="alert"`; a polite live region announces view changes.
- Colour is never the only signal (badges and text labels accompany status).
- Charts carry a text summary and an optional data table.
- Images have meaningful alt text; decorative SVG is `aria-hidden`.
- Motion respects `prefers-reduced-motion` and the in-app *Reduce motion* toggle.
- Touch targets meet the WCAG 2.2 minimum (24 px) and the project's 44 px goal on mobile; text is resizable to 40 px and 90-character measure.
- Dialogs use the native `<dialog>` element for focus containment and `Escape`.
- The sign-in gate is a focus-contained dialog with `aria-modal`; while it is open the app shell is `inert`, so keyboard focus cannot reach the workspace behind it.

**Lighthouse audit (Chrome, desktop profile).** Audited each view individually at `http://127.0.0.1:8123/`:

| View | Accessibility | Best practices | SEO |
| --- | --- | --- | --- |
| Dashboard, Library, Reader, Glossary, Knowledge check, Progress, Notes, Export, Settings, Accessibility review, Studio, Admin overview, Users, Test lab, Documentation | **100** | **100** | **100** |

No audit failures were reported on any view. This is a tool-based check, not a formal WCAG conformance statement; the in-app **Accessibility review** workspace gives reviewers a live contrast readout (for example 17.4:1 for the default ink-on-paper pair) and a persisted checklist.

---

## 17. Responsive verification

Each of the 15 views was measured at **390 px** (phone) and **1280 px** (desktop):

- No view produces horizontal page overflow at 390 px (`scrollWidth === clientWidth`).
- The sidebar is `fixed` off-canvas on small screens and slides in when the header menu button is pressed; `aria-expanded` toggles to `true` and the button closes it again.
- No interactive control falls below the 24 px target minimum. Checkbox and radio targets measure 313 × 41–64 px through their labels; the only 1 × 1 input is the deliberately visually-hidden file picker behind the *Restore backup* button.

---

## 18. Usability evaluation plan

> **Status: Not yet conducted.** The protocol below is prepared so the study can be run. No participant results, times, quotes or SUS scores are reported, because no sessions have taken place for this submission.

**Participants:** five, recruited to cover a user, a dyslexic reader, a low-vision user and an admin.

**Eight tasks**

1. Find a document about memory using search or filters.
2. Open it and resume from the saved position.
3. Increase font size and line spacing without losing your place.
4. Switch to the dyslexia-friendly preset, then to low vision.
5. Highlight a sentence and add a note.
6. Bookmark a document and find it on the dashboard.
7. Complete a knowledge check and read the explanation for a wrong answer.
8. Restore reading settings to their defaults.

**Procedure**

1. Welcome, consent, and permission to record screen and audio.
2. Think-aloud practice task on a non-study page.
3. Run the eight tasks; record completion, time, errors and assistance.
4. Ask three open questions about comfort, confusion and trust.
5. Administer the ten-item SUS questionnaire.
6. Debrief and thank the participant; store notes without names.

**SUS questionnaire** (5-point scale; odd items score response − 1, even items score 5 − response; sum × 2.5)

1. I think that I would like to use this system frequently.
2. I found the system unnecessarily complex.
3. I thought the system was easy to use.
4. I think that I would need the support of a technical person to use this system.
5. I found the various functions in this system were well integrated.
6. I thought there was too much inconsistency in this system.
7. I would imagine that most people would learn to use this system very quickly.
8. I found the system very cumbersome to use.
9. I felt very confident using the system.
10. I needed to learn a lot of things before I could get going with this system.

**Results table** (intentionally blank until real sessions occur)

| Participant | Tasks completed | Critical errors | SUS score | Notes |
| --- | --- | --- | --- | --- |
| P1 | — | — | — | Not conducted |
| P2 | — | — | — | Not conducted |
| P3 | — | — | — | Not conducted |
| P4 | — | — | — | Not conducted |
| P5 | — | — | — | Not conducted |

---

## 19. Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Alt` + `1`…`9` | Jump to a visible section (in sidebar order) |
| `Alt` + `L` | Library |
| `Alt` + `F` | Toggle focus mode in the reader |
| `Alt` + `A` | Annotate the currently selected text |
| `Alt` + `R` | Read aloud / pause / resume in the reader |
| `?` | Open the help panel |
| `Esc` | Close menus, focus mode and dialogs |

---

## 20. Viva guide — the functions to know

- **`Storage.load()` / `Storage.save()`** — read the versioned JSON key, repair invalid fields through `Validation.sanitize()`, and write with quota handling. A backup key preserves the previous snapshot, and a missing current key triggers a one-time migration from the legacy `readease.v3` key.
- **`Auth.signIn(username, password)`** — match a stored username, check the plain-text password, store a session in the snapshot, set the viewing role, record the sign-in in the audit log, hide the gate, and route to the admin overview or the dashboard. Returns `{ ok, message | user }`.
- **`Auth.setPassword(userId, password)`** — change a stored password (minimum four characters), audit the change and save.
- **`Auth.can(capability)`** — look a capability up in the `CAPABILITIES` matrix and check it against the signed-in role. Action code calls this through `Auth.require()` before making a change.
- **`Nav.canView(view)`** — read the per-view `roles` list on `NAV_ITEMS` and compare it with the current role from `Auth.role()`, so hidden routes cannot be reached directly.
- **`Admin.addUser()` … `Admin.confirmDelete()`** — the admin actions: validate and create an account (with a password), change a role, reset a password, toggle active state, and delete behind a confirmation. Self-management and last-admin guards are enforced, and every change is written to the audit log.
- **`Preferences.apply()`** — copy the active typography into CSS custom properties on the reading surface, toggle colour/font data attributes, and update the control labels.
- **`Preferences.selectPreset(name)`** — load a preset, merge any saved override, apply it, save it, and mark the rail as modified or default.
- **`Library.render()`** — filter and sort the in-memory document list, build accessible cards with progress bars, and wire actions through delegated clicks.
- **`Reading.open(docId)`** — find the document, record history, render blocks, draw saved annotations and glossary links, then restore scroll position.
- **`Reading.renderBlock()`** — escape text and render headings, paragraphs, quotes, lists, tables and images with captions and alt text.
- **`Annotations.createFromSelection()`** — convert a DOM selection into character offsets relative to one block, validate the range and overlap, and store an annotation.
- **`Progress.recordScroll()`** — compute the scroll ratio, update the progress bar, mark passed headings complete, and save a debounced snapshot.
- **`Quiz.score(questions, answers)` / `Quiz.finish()`** — pure scoring helper plus the flow that validates answers, updates feedback and the running score, and saves the result.
- **`Speech.playFromViewport()`** — find the first visible block, queue utterances, highlight the spoken block, and handle unsupported browsers.
- **`Charts.drawActivity()`** — scale real minute data to a device-pixel-ratio canvas, draw axes and bars, and fill the matching data table.
- **`Tests.run()`** — run assertions against a temporary state copy, restore the real data, and report the actual passed/failed counts.

**How to modify safely:** change content arrays at the top of `script.js`; adjust design tokens at the top of `style.css`; add a navigation entry in the nav list plus a matching view section. New capabilities belong in the `CAPABILITIES` matrix, and new roles must be added there and to the affected `NAV_ITEMS` entries. Keep storage keys versioned and never remove the validation step.

---

## 21. Git commit plan

The repository grows in small, reviewable steps. Commit messages follow a light Conventional Commits style (`type(scope): summary`).

| # | Planned commit | Purpose |
| --- | --- | --- |
| 1 | `docs: add project brief and run instructions` | Initial README |
| 2 | `feat(html): semantic app shell, role switcher and all workspace views` | All markup and dialogs |
| 3 | `feat(design): warm paper design system, reader typography and responsive layout` | The full stylesheet |
| 4 | `feat(core): add utilities, data validation and versioned local storage` | Foundation modules |
| 5 | `feat(content): add six curated readings, 100 synthetic records and a 54-term glossary` | Content model |
| 6 | `feat(ui): add toasts, dialogs, theme presets and role-aware hash navigation` | Interaction layer |
| 7 | `feat(reader): add adaptive typography engine, three presets and focus mode` | Reading engine |
| 8 | `feat(annotations): add offset-based highlights, notes and the annotation list` | Annotations |
| 9 | `feat(glossary): add search, term popovers and saved vocabulary` | Glossary |
| 10 | `feat(progress): add per-document progress, streaks and canvas charts` | Progress |
| 11 | `feat(quiz): add the knowledge check with feedback and scoring` | Quiz |
| 12 | `feat(speech): add read-aloud with rate and voice controls` | Speech |
| 13 | `feat(export): add TXT/JSON exports, backup and restore` | Export |
| 14 | `feat(studio): add admin content management with soft delete and undo` | Studio |
| 15 | `feat(review): add the accessibility review workspace and contrast meter` | Accessibility review |
| 16 | `feat(tests): add the 17-check automated test lab` | Tests |
| 17 | `fix(library): render the document grid and keep search focus stable` | Bug fix |
| 18 | `fix(glossary): stop the popover closing on its own outside-click` | Bug fix |
| 19 | `fix(a11y): enlarge inline text links and toast close to meet target sizes` | Accessibility fix |
| 20 | `docs: add wireframes, traceability matrix and viva guide` | Documentation |
| 21 | `docs: finalise README and package ReadEase.zip` | Final packaging |
| 22 | `feat(auth): add username/password sign-in, sessions and a capability matrix` | Auth layer |
| 23 | `feat(storage): migrate the snapshot to schema v4 with a v3 upgrade path` | Storage migration |
| 24 | `feat(admin): add the admin overview, account management and audit log` | Admin panel |
| 25 | `test(auth): add six credential and admin checks (24 total)` | Tests |
| 26 | `feat(images): add six attributed article covers and render them in the library and reader` | Content imagery |
| 27 | `docs: document password sign-in, permissions, image credits and the admin panels` | Documentation |
| 28 | `chore(release): repackage ReadEase.zip with images and docs` | Release |

The real history at the time of writing contains the first six commits plus the follow-ups above; the intent is that a grader can follow the build from shell to content to interaction to polish.

---

## 22. Known limitations

- The Studio document body parser accepts headings, paragraphs, lists and quotes. Tables and images are fully supported in the curated and synthetic readings and in rendering, but are not authored through the Studio's rich-text box.
- Web Speech API availability and voice lists vary by browser and operating system; the UI degrades gracefully with a message when it is unsupported.
- Roles are a UI simulation only; there is no server-side permission model and no cryptography. Passwords are stored as **plain text** in localStorage so the sign-in flow can be demonstrated offline. This is not secure authentication and must not protect real data.
- Data lives in one browser profile. Clearing site data removes it; use **Export centre → Full backup** first.

---

## 23. Credits

All text, questions and glossary definitions are original and written for this assignment. The six article cover photographs are downloaded from Unsplash under the Unsplash License; attribution is recorded in `images/CREDITS.md`. The explanatory diagrams inside the articles remain original inline SVG drawings, so the app stays fully offline.

No frameworks, no libraries, no backend — just HTML5, CSS3 and vanilla JavaScript.
