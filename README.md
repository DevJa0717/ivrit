# עברית

Personal Modern Hebrew course (static site, no build step), built on the engine and design of the
[Ελληνικά course](https://github.com/DevJa0717/ellinika). Served by GitHub Pages from `main`
(`.github/workflows/pages.yml` deploys every push).

| Path | What it is |
|---|---|
| `index.html`, `app.js`, `app.css`, `design-refresh.*` | the app: course map, Learn pages, Practice sessions, word lookup, Hebrew keypad |
| `lessons/course.json` | the course map (units → lessons; a lesson without `file` shows as "coming") |
| `lessons/*.json` | one lesson each: `blocks` render the Learn tab, `practice` specs are expanded by the generators in `app.js` |
| `data/grammar/alefbet.json` | letters (name, sound, final form) and vowel points |
| `data/lexicon/core.json` | core words: `lemma` with niqqud, `plain` everyday spelling, `translit` with stress marked, `gloss`, `pos`, `gender`, `tags` |

## Hebrew-specific behaviour

- Hebrew runs are tappable for lookup; prefixes ו ה ב ל מ ש כ are stripped when a word is not found as written.
- Typed answers: unpointed answers count as right (everyday Hebrew has no niqqud) unless an item sets `"points": true`;
  wrong points or a wrong final-letter shape count as "almost".
- Practice generators: `letter-sound`, `letter-name`, `name-letter`, `look-alike`, `final-form`, `niqqud-sound`,
  `read-word` (`plain: true` for unpointed), `write-word`, `vocab-recall`, `review`, `mc`, `type`, plus comprehension
  questions on `dialogue`/`reading` blocks.
- Learn blocks: `text`, `callout`, `culture`, `table`, `examples`, `rules`, `dialogue`, `reading`, `alphabet`, `niqqud`, `vocab`.
- Anything with `data-say` is read aloud by the device's Hebrew voice (he-IL) when tapped.

Run locally: `python3 -m http.server` in this folder, then open http://localhost:8000.
