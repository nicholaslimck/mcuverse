import { useMemo, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faShuffle } from "@fortawesome/free-solid-svg-icons";
import type { Movie } from "../movies/index";
import { daySeed, pickVerse, randomSeed } from "../lib/verse";
import "../styles/Home.scss";

interface HomeProps {
  movies: Movie[];
  onOpen: (movieIndex: number, cueIndex: number) => void;
}

export function Home({ movies, onOpen }: HomeProps) {
  const todaySeed = useMemo(() => daySeed(), []);
  const [seed, setSeed] = useState(todaySeed);
  const pick = useMemo(() => pickVerse(movies, seed), [movies, seed]);
  const totalVerses = useMemo(
    () => movies.reduce((sum, movie) => sum + movie.subs.length, 0),
    [movies]
  );

  if (!pick) return null;

  const movie = movies[pick.movieIndex];
  const cue = movie.subs[pick.cueIndex];
  const line = cue.sub.join(" ").trim();
  const isDay = seed === todaySeed;
  const dayLabel = new Date()
    .toLocaleDateString("en-GB", { day: "numeric", month: "short" })
    .toLowerCase();

  const shuffle = () => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const candidate = randomSeed();
      const next = pickVerse(movies, candidate);
      if (next && (next.movieIndex !== pick.movieIndex || next.cueIndex !== pick.cueIndex)) {
        setSeed(candidate);
        return;
      }
    }
    setSeed(randomSeed());
  };

  return (
    <section className="home">
      <p className="kicker">
        {isDay ? "verse of the day" : "random verse"} <span className="sep">·</span> {dayLabel}
      </p>
      <p className="verse">{line}</p>
      <p className="cite">
        <span className="book">{movie.title}</span>
        <span className="ref">{cue.time}</span>
      </p>
      <div className="actions">
        <button
          type="button"
          className="btn primary"
          onClick={() => onOpen(pick.movieIndex, pick.cueIndex)}
        >
          Read in context
        </button>
        <button type="button" className="btn" onClick={shuffle}>
          <FontAwesomeIcon icon={faShuffle} aria-hidden="true" /> Shuffle
        </button>
      </div>
      <p className="stats">
        {movies.length} books <span className="sep">·</span> {totalVerses.toLocaleString("en-US")}{" "}
        verses <span className="sep">·</span> Phase 1–6
      </p>
      <p className="credits">
        originally by /u/shonnyboymushi &amp; seanlennaerts · rebuilt by timendum · English
        restoration by nicholaslimck
      </p>
    </section>
  );
}
