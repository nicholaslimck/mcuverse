import React, { useMemo } from "react";
import type { SearchHit } from "../search";
import type { Movie } from "../movies/index";
import "../styles/Results.scss";

const SUGGESTIONS = ["iron man", "maximum effort", "wakanda forever"];

interface ResultsProps {
  hits: SearchHit[];
  movies: Movie[];
  query: string;
  filter: number | null;
  onFilter: (movieIndex: number | null) => void;
  onOpen: (movieIndex: number, cueIndex: number) => void;
  onSuggestion: (query: string) => void;
}

export function Results({
  hits,
  movies,
  query,
  filter,
  onFilter,
  onOpen,
  onSuggestion,
}: ResultsProps) {
  const facets = useMemo(() => {
    const counts = new Map<number, number>();
    for (const hit of hits) {
      counts.set(hit.movieIndex, (counts.get(hit.movieIndex) ?? 0) + 1);
    }
    return [...counts.entries()].sort(
      (a, b) => b[1] - a[1] || movies[a[0]].title.localeCompare(movies[b[0]].title)
    );
  }, [hits, movies]);

  if (hits.length === 0) {
    return (
      <section className="empty" aria-live="polite">
        <h2>No verses for “{query}”</h2>
        <p>Check the spelling — or try one of these:</p>
        <div className="suggestions">
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              className="chip"
              onClick={() => onSuggestion(suggestion)}
            >
              {suggestion}
            </button>
          ))}
        </div>
      </section>
    );
  }

  const visible = filter === null ? hits : hits.filter((hit) => hit.movieIndex === filter);
  const shownFacets = facets.slice(0, 6);

  const moveFocus = (event: React.KeyboardEvent<HTMLUListElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const rows = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button.row"));
    const active = rows.indexOf(document.activeElement as HTMLButtonElement);
    if (active < 0) return;
    event.preventDefault();
    const next = event.key === "ArrowDown" ? active + 1 : active - 1;
    rows[next]?.focus();
  };

  return (
    <section className="results" aria-label="Search results">
      <div className="resbar">
        <p className="count">
          <strong>{hits.length}</strong> {hits.length === 1 ? "verse" : "verses"} for “{query}”
        </p>
        <p className="sort">best match first</p>
      </div>

      <div className="chips" role="group" aria-label="Filter by film">
        <button
          type="button"
          className={filter === null ? "chip on" : "chip"}
          aria-pressed={filter === null}
          onClick={() => onFilter(null)}
        >
          All <span className="n">{hits.length}</span>
        </button>
        {shownFacets.map(([movieIndex, count]) => (
          <button
            key={movieIndex}
            type="button"
            className={filter === movieIndex ? "chip on" : "chip"}
            aria-pressed={filter === movieIndex}
            onClick={() => onFilter(filter === movieIndex ? null : movieIndex)}
          >
            {movies[movieIndex].title} <span className="n">{count}</span>
          </button>
        ))}
      </div>

      <ul className="list" onKeyDown={moveFocus}>
        {visible.map((hit) => {
          const movie = movies[hit.movieIndex];
          const cue = movie.subs[hit.cueIndex];
          const text = cue.sub.join(" ");
          const [start, end] = hit.highlight;
          return (
            <li key={`${movie.id}-${hit.cueIndex}`}>
              <button
                type="button"
                className="row"
                onClick={() => onOpen(hit.movieIndex, hit.cueIndex)}
              >
                <span className="verse-text">
                  {start < end ? (
                    <>
                      {text.slice(0, start)}
                      <mark>{text.slice(start, end)}</mark>
                      {text.slice(end)}
                    </>
                  ) : (
                    text
                  )}
                </span>
                <span className="cite">
                  <span className="book">{movie.title}</span>
                  <span className="ref">{cue.time}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <p className="kbdhint">
        <span>
          <kbd className="k">↑↓</kbd> move
        </span>
        <span>
          <kbd className="k">↵</kbd> open
        </span>
        <span>
          <kbd className="k">/</kbd> search
        </span>
        <span>
          <kbd className="k">esc</kbd> clear
        </span>
      </p>
    </section>
  );
}
