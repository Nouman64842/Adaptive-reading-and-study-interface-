# Contributing & extending ReadEase

ReadEase is intentionally small: three source files and no build step. This
guide explains the conventions so a teammate (or future you) can extend it
without breaking the whole.

## Ground rules

- **Only HTML5, CSS3 and vanilla JavaScript.** No frameworks, no bundlers, no
  backend, no CDN. The app must run by opening `index.html`.
- **No inline CSS or JavaScript in `index.html`.** Style through classes in
  `style.css`; behave through delegated listeners in `script.js`.
- **Keep it offline.** Anything that would need the network (fonts, icons,
  images) is inlined as SVG, a data URI or a system font stack.
- **Do not invent data or results.** Charts, statistics and the test lab show
  real values only. Usability testing stays marked "not yet conducted" until it
  actually happens.

## Where things live

| I want to… | Edit |
| --- | --- |
| Change colours, spacing or type | design tokens at the top of `style.css` |
| Add or reword a view | `index.html` (add a `.view` section) + the nav list in `script.js` |
| Add a curated reading, glossary term or quiz question | the content arrays at the top of `script.js` |
| Add a keyboard shortcut | `App.bindGlobalShortcuts()` in `script.js` + the help dialog |
| Add a runtime check | the `Tests` module in `script.js` |

## Adding a view

1. Add a `<section class="view" id="view-<name>" data-view="<name>" hidden>` in
   `index.html` with a single `<h2>` and any controls.
2. Add `{ view: '<name>', label: '…', group: '…', roles: [...] }` to the nav
   list in `script.js`.
3. Add a `Views.<name>()` renderer if the view is dynamic, and call it from the
   router's render step.

## Adding a test

Add a case to `Tests.cases` that returns `true`/`false` (or throws), give it a
human-readable name, and make sure it can run against the temporary snapshot.
Never hard-code a pass count — the runner reports whatever actually happened.

## Style conventions

- Two-space indentation; single quotes in JavaScript; trailing commas where the
  surrounding code uses them.
- Comment the *why*, not the *what*, and keep comments beginner-friendly.
- Prefer accessible markup first: a real `<button>`, a real `<label>`, a real
  `<table>` with `<caption>` and `scope`, before reaching for ARIA.

## Before you commit

1. Open the app and click through the view you changed.
2. Run **Test lab → Run all tests** and confirm the counts are honest.
3. If you touched styles, check the 360 px layout for horizontal overflow and
   confirm interactive targets are at least 24 px.
