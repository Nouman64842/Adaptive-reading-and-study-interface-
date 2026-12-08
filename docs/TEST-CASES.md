# Manual test cases

Detailed scripts for the manual checks summarised in the README. Record the
result as Pass / Fail and note the browser and version.

| ID | Title | Steps | Expected result |
| --- | --- | --- | --- |
| T-01 | Increase font size | Open a reading → press the "A+" control once | Size rises by one step; the article reflows; the label updates |
| T-02 | Font size upper bound | Press "A+" repeatedly past the maximum | Value stops at 40 px; control disables or ignores further presses |
| T-03 | Line spacing | Move the line-spacing control to both extremes | Value clamps between 1.2 and 2.6; text stays readable |
| T-04 | Dyslexia preset | Choose the dyslexia-friendly preset | Sans-serif font, leading ≥ 2, added letter/word tracking |
| T-05 | Preset restore | Customise a preset, then choose "Restore defaults" | Customisation is removed; the preset label stops saying "modified" |
| T-06 | Preferences persistence | Change three settings, reload the page | All three settings return exactly |
| T-07 | Progress save | Scroll halfway through a reading, reload | Position and percentage are restored |
| T-08 | Create annotation | Select a sentence, pick a colour, add a note | Highlight appears; the note is listed in Notes & highlights |
| T-09 | Delete annotation | Delete the annotation from T-08 | Highlight and note disappear; storage updates; no console error |
| T-10 | Glossary search | Type "memory" in the glossary search | Only matching terms show; search is case-insensitive |
| T-11 | Quiz score | Answer two of four questions correctly and submit | Shows 2/4 and 50%; the result is saved in Progress |
| T-12 | Export build | Export notes as TXT, then as JSON | Files download and contain the real saved records |
| T-13 | Contrast ratio | Open Accessibility review | Ink-on-paper contrast reads 21:1 for black on white (17.4:1 for the default pair) |
| T-14 | Storage validation | Load a snapshot with a missing field via backup restore | Missing field is filled; valid data is kept; a repair notice appears |
| T-15 | Duration format | Read for about 90 seconds, open Progress | Time reads in minutes/seconds, not raw seconds |
| T-16 | Keyboard path | Tab through the reader and rail without a mouse | Focus is always visible; every control is reachable; Esc closes overlays |
| T-17 | Reduced motion | Enable "Reduce motion" in Settings | Transitions and smooth scrolling stop |
| T-18 | Role-based navigation | Sign in as the user, try to open Admin and Users, then switch account to the admin | The user nav hides Admin, Users, Studio and Accessibility review; direct navigation falls back to the dashboard; the admin sees them |
| T-19 | Soft delete + undo | In Studio, delete a document, then undo | Document returns with notes and progress intact |
| T-20 | Error recovery | Corrupt the stored JSON in devtools, reload | App repairs or starts fresh, shows a banner, never crashes |
| T-21 | Sign-in gate | Clear site data, reload, then try a wrong password | A username/password form appears; the workspace behind it is `inert`; a wrong password is refused inline; the seeded credentials open the matching workspace |
| T-22 | Session persistence | Sign in, then reload the page | The same account stays signed in and the gate does not reappear |
| T-23 | Add and validate an account | As admin, add an account with a duplicate username and a short password, then a valid one | Duplicate and short password are refused with inline errors; the valid account appears and the action is written to the audit log |
| T-24 | Admin guards | Try to change your own role, deactivate yourself and delete the last active admin | Each attempt is refused with a message; no change is saved |
| T-25 | Log out | Press Log out and confirm | The session clears and the username/password form returns |

## How to run the automated suite instead

Open **Test lab** and choose **Run all tests**. It executes 24 checks against a
temporary copy of the state and reports the real passed/failed/total counts.
