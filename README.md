# The MCU Bible

MCU dialogue, searchable and citable like scripture: every film is a book, every
line is a verse, and the "chapter and verse" is the timestamp it appears at.

    "I am Iron Man." (Iron Man 2:17)

Live at **https://nicholaslimck.github.io/mcuverse/**

## Where this came from

| Project | State |
|---|---|
| `/u/shonnyboymushi` on Reddit, then [seanlennaerts/mcuverse](https://github.com/seanlennaerts/mcuverse) (2019) | Original app, English subtitles, 22 films. Marked **deprecated** in 2020; last commit June 2020; the domain `searchmoviequotes.com` has lapsed to a parking page |
| [timendum/mcuverse](https://github.com/timendum/mcuverse) (2020–2025) | Full rewrite (React 19 + Vite + TypeScript) with **Italian** subtitles, extended to Phase 5. Last commit January 2025 |
| **this fork** | Timendum's rewrite, English subtitles for **37 films** (Phase 1 to Phase 6), English UI |

Both upstream repos carry no LICENSE file. Attribution is recorded in
[`NOTICE`](./NOTICE); if you are an upstream author and want this handled
differently, open an issue.

## Coverage

37 films: Phases 1–3 come from the original dataset; the rest were fetched with
[`scripts/fetch_subtitles.py`](#fetching-subtitles) and are recorded in
[`scripts/subtitles-provenance.json`](./scripts/subtitles-provenance.json).

- **Phase 1**: Iron Man · The Incredible Hulk · Iron Man 2 · Thor · Captain America: The First Avenger · The Avengers
- **Phase 2**: Iron Man 3 · Thor: The Dark World · Captain America: The Winter Soldier · Guardians of the Galaxy · Avengers: Age of Ultron · Ant-Man
- **Phase 3**: Captain America: Civil War · Doctor Strange · Guardians of the Galaxy Vol. 2 · Spider-Man: Homecoming · Thor: Ragnarok · Black Panther · Avengers: Infinity War · Ant-Man and the Wasp · Captain Marvel · Avengers: Endgame · Spider-Man: Far From Home
- **Phase 4**: Black Widow · Shang-Chi and the Legend of the Ten Rings · Eternals · Spider-Man: No Way Home · Doctor Strange in the Multiverse of Madness · Thor: Love and Thunder · Black Panther: Wakanda Forever
- **Phase 5**: Ant-Man and the Wasp: Quantumania · Guardians of the Galaxy Vol. 3 · The Marvels · Deadpool & Wolverine
- **Phase 6**: Captain America: Brave New World · Thunderbolts* · The Fantastic Four: First Steps

## Development

```sh
npm install
npm run dev        # local dev server
npm run build      # tsc -b && vite build -> build/
npm run deploy     # publish build/ to the gh-pages branch
npm run subs       # fetch any missing subtitle files (Python 3, stdlib only)
npm run test:search   # 15 correctness checks for the search engine
npm run bench:search  # Fuse baseline vs inverted index, node
```

## Search performance

The original app answered every keystroke by running Fuse.js over the whole
corpus — **346 ms mean, 1.3 s worst** per keystroke at 59,541 cues, on the main
thread. This fork replaces that with an inverted index (`src/search.ts`):

- one tokenising pass at startup builds `token -> cue ids` postings
  (~15k tokens, 337k postings), scheduled after the first paint
- a query token resolves by exact match, then prefix, then run-together split
  (`ironman` -> `iron` + `man`), then bounded-Levenshtein typo search pruned by
  a letter-mask filter
- matching cues are counted into reusable typed arrays; the top 50 come from an
  insertion pass — no per-query Sets, no sort
- ranking: exact phrase > all tokens > partial (IDF-weighted), ties broken by
  shorter cue

Measured with `npm run bench:search` (Node 22) and by driving the same 18
queries through the real React input in Chromium:

| | Fuse (before) | inverted index (after) |
|---|---:|---:|
| mean per keystroke | 346 ms | 1.4 ms |
| worst keystroke | 1,302 ms | 3.6 ms |
| typing "maximum" (7 keystrokes) | 1,218 ms | 4 ms |
| startup index build | ~0.1 s | ~0.1 s (after first paint) |

Fuse.js stays in `devDependencies` only, for the baseline benchmark and the
parity check in `scripts/test_search.mjs`. Home-page paint and time-to-ready are
unchanged (measured 322 ms vs 330 ms side by side).

## Interface

- **Home** — the verse of the day, seeded from the local date so everyone opens
  on the same verse, with a link into its context and an explicit `Shuffle`
  button. The credits moved to the footer.
- **Search** — `/` focuses the field. Results show a count plus one filter chip
  per film that matched (`All 50` · `Iron Man 2 16` · …); every row is a
  button, `↑↓` moves between them, `↵` opens, `esc` clears. A 1–2 character
  query says to keep typing; zero hits shows example queries instead of a blank
  page.
- **Reader** — a slide-over on desktop, a bottom sheet on mobile, so the results
  you came from stay visible. Shows the verse, six cues either side, a
  "scene break" rule when the timestamp jumps more than 30 s (e.g. Iron Man's
  post-credits scene), speaker labels where the subtitle has them
  (`IRON MAN: …`), and Copy text / Link / Reddit buttons that confirm in place.
  `?movie=<id>&quoteIndex=<n>` deep links open the reader directly; `esc` or the
  close button returns to the list and browser back steps through both.
- The design exploration behind this pass is published at `/design/` and its
  source is `public/design/index.html`.

## Adding a film

1. Produce a subtitle JSON in `src/movies/`: an array of
   `{ "index": 0, "time": "1:27", "sub": ["line one", "line two"] }`, where
   `index` is sequential and `time` is the film timestamp in `m:ss`.
2. Import it in the matching phase module (`phase1.ts` … `phase6.ts`) and add an
   entry `{ id, title, subs }`. `id` is the URL slug used by share links
   (`?movie=<id>&quoteIndex=<n>`), so don't rename a shipped one.

Or let the fetcher do step 1: add the film to the `FILMS` table at the top of
`scripts/fetch_subtitles.py` and run `npm run subs`.

## Fetching subtitles

`scripts/fetch_subtitles.py` pulls English subtitles from
[yts-subs.com](https://yts-subs.com) (a mirror of OpenSubtitles user uploads; no
credentials needed) and picks the best candidate per film:

- rejects candidates with credit lines or a last cue more than 3 minutes off the
  film's theatrical runtime (truncated/looping files),
- rejects heavy SDH versions (more than 5% of cues are `[music]`-style brackets,
  which the original dataset barely had),
- then prefers the most dialogue, with a bonus for BluRay releases.

Output JSON is written to `src/movies/` and the chosen source (slug, release
name, cue count, fetch date) to `scripts/subtitles-provenance.json`.

```sh
python3 scripts/fetch_subtitles.py            # films whose json is missing
python3 scripts/fetch_subtitles.py --refresh  # re-fetch all 15
python3 scripts/fetch_subtitles.py --film deadpool3 --dry-run
```

Subtitles are user uploads and remain the property of their uploaders; the same
licensing caveat applies to the original Phase 1–3 dataset.

Bundled content is lazy-loaded per phase, so adding films doesn't slow the
initial paint beyond the phase chunk it lands in.
