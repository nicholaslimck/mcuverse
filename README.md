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
| **this fork** | Timendum's rewrite with the English subtitle data restored from the original repo, plus Phase 1–3 film titles |

Both upstream repos carry no LICENSE file. Attribution is recorded in
[`NOTICE`](./NOTICE); if you are an upstream author and want this handled
differently, open an issue.

## Coverage

22 films, Phase 1 to Phase 3 — every film the original dataset had:

- **Phase 1**: Iron Man · The Incredible Hulk · Iron Man 2 · Thor · Captain America: The First Avenger · The Avengers
- **Phase 2**: Iron Man 3 · Thor: The Dark World · Captain America: The Winter Soldier · Guardians of the Galaxy · Avengers: Age of Ultron · Ant-Man
- **Phase 3**: Captain America: Civil War · Doctor Strange · Guardians of the Galaxy Vol. 2 · Spider-Man: Homecoming · Thor: Ragnarok · Black Panther · Avengers: Infinity War · Ant-Man and the Wasp · Captain Marvel · Avengers: Endgame

**Not yet in English** (the original dataset never had them): Spider-Man: Far
From Home, and the whole of Phase 4 and Phase 5 — Black Widow, Shang-Chi,
Eternals, Spider-Man: No Way Home, Doctor Strange in the Multiverse of Madness,
Thor: Love and Thunder, Black Panther: Wakanda Forever, Ant-Man and the Wasp:
Quantumania, Guardians of the Galaxy Vol. 3, The Marvels, Deadpool & Wolverine.
The Italian versions live in timendum's fork. Phase 4/5 slots are wired up as
empty arrays in `src/movies/phase4.ts` / `phase5.ts`, so adding them is a data
drop, not a code change.

## Development

```sh
npm install
npm run dev        # local dev server
npm run build      # tsc -b && vite build -> build/
npm run deploy     # publish build/ to the gh-pages branch
```

## Adding a film

1. Produce a subtitle JSON in `src/movies/`: an array of
   `{ "index": 0, "time": "1:27", "sub": ["line one", "line two"] }`, where
   `index` is sequential and `time` is the film timestamp in `m:ss`.
2. Import it in the matching phase module (`phase1.ts` … `phase5.ts`) and add an
   entry `{ id, title, subs }`. `id` is the URL slug used by share links
   (`?movie=<id>&quoteIndex=<n>`), so don't rename a shipped one.

Bundled content is lazy-loaded per phase, so adding films doesn't slow the
initial paint beyond the phase chunk it lands in.
