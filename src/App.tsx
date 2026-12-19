import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Header, Home, Reader, Results } from "./components";
import "./App.scss";
import {
  Phase1,
  Phase2,
  Phase3_1,
  Phase3_2,
  Phase4,
  Phase5,
  Phase6,
  type Movie,
} from "./movies/index";
import { buildIndex, search as runSearch, type SearchIndex } from "./search";
import { quoteUrl } from "./lib/verse";

interface OpenVerse {
  movieIndex: number;
  cueIndex: number;
}

export default function App() {
  const [movies, setMovies] = useState<Movie[]>([]);
  const [index, setIndex] = useState<SearchIndex | null>(null);
  const [query, setQuery] = useState("");
  const [filmFilter, setFilmFilter] = useState<number | null>(null);
  const [openVerse, setOpenVerse] = useState<OpenVerse | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const deepLinkPending = useRef(true);

  useEffect(() => {
    // Load async the subs
    console.log("Loading...");
    Promise.all([Phase1, Phase2, Phase3_1, Phase3_2, Phase4, Phase5, Phase6])
      .then(([s1, s2, s3_1, s3_2, s4, s5, s6]) => {
        console.log("Loaded!");
        const all = s1.concat(s2, s3_1, s3_2, s4, s5, s6);
        setMovies(all);
        // Build the inverted index after the first paint so the page becomes
        // usable right away; a query typed sooner triggers a synchronous build.
        requestAnimationFrame(() => {
          setTimeout(() => setIndex(buildIndex(all)), 0);
        });
      })
      .catch(console.error);
  }, []);

  const search = query.trim().toLowerCase();
  const hits = useMemo(
    () => (index && search.length >= 3 ? runSearch(index, search, 50) : []),
    [index, search]
  );

  const parseDeepLink = useCallback((allMovies: Movie[]): OpenVerse | null => {
    try {
      const params = new URLSearchParams(document.location.search);
      const movieId = params.get("movie");
      const quoteIndex = Number.parseInt(params.get("quoteIndex") ?? "", 10);
      if (!movieId || !Number.isFinite(quoteIndex) || quoteIndex < 0) return null;
      const movieIndex = allMovies.findIndex((movie) => movie.id === movieId);
      if (movieIndex < 0 || !allMovies[movieIndex].subs[quoteIndex]) return null;
      return { movieIndex, cueIndex: quoteIndex };
    } catch (error) {
      console.log(error);
      return null;
    }
  }, []);

  useEffect(() => {
    if (movies.length === 0 || !deepLinkPending.current) return;
    deepLinkPending.current = false;
    setOpenVerse(parseDeepLink(movies));
  }, [movies, parseDeepLink]);

  useEffect(() => {
    const onPopState = () => setOpenVerse(parseDeepLink(movies));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [movies, parseDeepLink]);

  const openAt = useCallback(
    (movieIndex: number, cueIndex: number) => {
      setOpenVerse({ movieIndex, cueIndex });
      const movie = movies[movieIndex];
      if (movie) window.history.pushState({}, "", quoteUrl(movie.id, cueIndex));
    },
    [movies]
  );

  const closeReader = useCallback(() => {
    setOpenVerse(null);
    window.history.pushState({}, "", quoteUrl());
  }, []);

  const handleQueryChange = useCallback(
    (value: string) => {
      if (!index && movies.length > 0) setIndex(buildIndex(movies));
      setQuery(value);
      setFilmFilter(null);
    },
    [index, movies]
  );

  const clearQuery = useCallback(() => {
    setQuery("");
    setFilmFilter(null);
    searchRef.current?.focus();
  }, []);

  const applySuggestion = useCallback(
    (value: string) => {
      if (!index && movies.length > 0) setIndex(buildIndex(movies));
      setQuery(value);
      setFilmFilter(null);
    },
    [index, movies]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (event.key === "Escape") {
        if (openVerse) {
          closeReader();
          return;
        }
        if (query) {
          setQuery("");
          setFilmFilter(null);
        }
        return;
      }
      if (event.key === "/" && !typing && !openVerse) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openVerse, query, closeReader]);

  let body: React.ReactNode;
  if (movies.length === 0) {
    body = <p className="loading">Loading…</p>;
  } else if (search.length >= 3) {
    body = index ? (
      <Results
        hits={hits}
        movies={movies}
        query={query.trim()}
        filter={filmFilter}
        onFilter={setFilmFilter}
        onOpen={openAt}
        onSuggestion={applySuggestion}
      />
    ) : (
      <p className="loading">Loading…</p>
    );
  } else if (query.trim().length > 0) {
    body = (
      <section className="typing-state" aria-live="polite">
        <p>
          <strong>Keep typing.</strong> Search starts at 3 letters.
        </p>
      </section>
    );
  } else {
    body = <Home movies={movies} onOpen={openAt} />;
  }

  const readerMovie = openVerse ? movies[openVerse.movieIndex] : undefined;

  return (
    <div className="app">
      <Header
        value={query}
        onChange={handleQueryChange}
        onClear={clearQuery}
        inputRef={searchRef}
      />
      <main className="body">{body}</main>
      {openVerse && readerMovie ? (
        <Reader movie={readerMovie} cueIndex={openVerse.cueIndex} onClose={closeReader} />
      ) : null}
    </div>
  );
}
