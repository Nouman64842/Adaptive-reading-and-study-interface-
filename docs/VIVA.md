# Viva quick-reference

A one-page sheet for the oral defence. Everything here maps to code you can
open on screen. Pair it with **Project documentation → 14. Viva guide** inside
the app.

## Thirty-second pitch

"ReadEase is a browser-only adaptive reading workspace. It lets a reader
reshape the page — type, spacing, colour and reading mode — without losing
their place, then annotate, check understanding and export their study data.
An admin signs in with a password to manage accounts, content and the
accessibility review, and everything is built with HTML5, CSS3 and vanilla
JavaScript and runs offline."

## The three questions you will be asked

**1. How is data persisted?**
One versioned key, `readease.v4`, via `localStorage`. `Validation.sanitize()`
runs on every load to repair bad or old data, and the previous snapshot is kept
under `readease.v4.backup` so a corrupt write is recoverable. Data written by
the earlier schema under `readease.v3` is migrated once on load and re-saved.

**2. How do highlights survive a font-size change?**
A highlight is stored as character offsets inside one block
(`blockId` + `start`/`end`), not as pixel positions. Changing typography
re-flows the text but the offsets still point at the same characters. On load
the quoted text is re-validated before the mark is drawn.

**3. Why three presets and not one "accessibility mode"?**
Dyslexia-friendly and low-vision needs overlap but differ. Dyslexia-friendly
wants generous leading, tracking and a short measure. Low vision wants a much
larger size and higher contrast. Keeping them separate means customising one
never silently changes the other.

## Functions to be able to walk through

| Function | One-line purpose |
| --- | --- |
| `Storage.load()` / `Storage.save()` | Read/repair and write the versioned snapshot (+ legacy migration) |
| `Validation.sanitize()` | Repair loaded data without losing valid parts |
| `Auth.signIn()` | Check username + password, store a session, set the role, audit the sign-in, route on |
| `Auth.can()` / `Auth.require()` | Check a capability against the signed-in role |
| `Nav.canView()` | Check a route's roles against the signed-in role |
| `Admin.addUser()` … `Admin.confirmDelete()` | Guarded account management with an audit log |
| `Preferences.apply()` | Push typography onto the reader via CSS custom properties |
| `Preferences.selectPreset()` | Load a preset, merge an override, apply and save |
| `Library.render()` | Filter/sort documents and build accessible cards |
| `Reading.open()` | Render a document, draw marks, restore position |
| `Reading.renderBlock()` | Escape and render one structured block |
| `Annotations.createFromSelection()` | Turn a selection into validated offsets |
| `Progress.recordScroll()` | Compute and save reading percentage |
| `Quiz.score()` | Pure scoring helper used by `Quiz.finish()` |
| `Speech.playFromViewport()` | Queue utterances from the first visible block |
| `Charts.drawActivity()` | Draw real data to a DPR-aware canvas + data table |
| `Tests.run()` | Run checks on a temp snapshot and report real counts |

## Demonstrations to rehearse

1. Search the library, open a document, change font size, reload — position and
   settings are preserved.
2. Switch to the dyslexia-friendly preset, change a value, watch the preset show
   "modified", then restore it.
3. Highlight a sentence, add a note, open Notes & highlights, edit the note.
4. Toggle focus mode (`Alt+F`), start read-aloud (`Alt+R`).
5. Finish the knowledge check and show the saved result in Progress.
6. Export notes as TXT, then take a full backup and restore it.
7. Switch to the admin account, add a document and a cover image, soft-delete
   the document, undo.
8. Sign in as the admin, add an account with a password, reset that password,
   change a role, then try to delete the last admin and show the guard.
9. Run the Test lab and read the live pass/fail totals.

## Honest answers

- "Personas and the usability plan are design work; no participants have been
  tested yet, so I am not claiming SUS scores."
- "Sign-in is a front-end simulation — the accounts and the session live in
  local storage. Passwords are stored in plain text, there is no server and no
  cryptography, so it demonstrates role-based controls but is not a security
  boundary."
- "The Studio's body editor handles headings, paragraphs, lists and quotes;
  tables and images are authored in the content arrays."
