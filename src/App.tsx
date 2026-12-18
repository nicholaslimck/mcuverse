import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Home, Quote, Searchbar } from "./components";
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

export default function App() {
  const [movies, setMovies] = useState<Movie[]>([]);
  const [index, setIndex] = useState<SearchIndex | null>(null);

  const [linkQuote, setlinkQuote] =
    useState<ReturnType<typeof matchQuoteFromLocation>>(undefined);
  const [search, setSearch] = useState("");
  const [copyAlert, setCopyAlert] = useState(false);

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

  const matchQuoteFromLocation = useCallback(() => {
    // Function to search quote from URL
    try {
      const queryParams = new URLSearchParams(document.location.search);
      let indexFromUrl = -1;
      if (queryParams) {
        indexFromUrl = parseInt(String(queryParams.get("quoteIndex")), 10);
      }
      const movieFromUrl = queryParams.get("movie");
      if (movieFromUrl && indexFromUrl >= 0) {
        const movie = movies.find((movie) => movie.id === movieFromUrl);
        if (movie) {
          return {
            movie: movie,
            sub: movie.subs[indexFromUrl],
            index: indexFromUrl,
          };
        }
      }
    } catch (e) {
      console.log(e);
    }
  }, [movies]);
  useEffect(() => {
    // Search quote from URL
    setlinkQuote(matchQuoteFromLocation());
  }, [movies, matchQuoteFromLocation]);

  const handleSearchChange: React.ChangeEventHandler<HTMLInputElement> = (
    event
  ) => {
    if (!index && movies.length > 0) setIndex(buildIndex(movies));
    setSearch(event.target.value.toLowerCase());
    setlinkQuote(undefined);
  };

  // Search results are recomputed only when the query or the index changes
  // (typing, or the index finishing its build), not on unrelated re-renders.
  const hits = useMemo(
    () => (index && search.length >= 3 ? runSearch(index, search, 50) : []),
    [index, search]
  );

  const showSubs = () =>
    hits.map((h) => {
      const movie = movies[h.movieIndex];
      return (
        <Quote
          key={movie.id + h.cueIndex}
          subIndex={h.cueIndex}
          highlight={h.highlight}
          movie={movie}
          handle={setCopyAlert}
          startingShowModal={false}
        />
      );
    });
  let body: React.ReactNode = <div />;
  if (linkQuote) {
    body = (
      <Quote
        key={linkQuote.movie.id + linkQuote.index}
        subIndex={linkQuote.index}
        highlight={[0, 0]}
        movie={linkQuote.movie}
        handle={setCopyAlert}
        startingShowModal={true}
      />
    );
  } else if (search.length >= 3) {
    body = showSubs();
  } else if (movies.length > 0) {
    body = <Home movies={movies} />;
  } else {
    return (
      <div className="home">
        <div className="credits">Loading...</div>
      </div>
    );
  }
  return (
    <div className="App">
      <Searchbar value={search} onSearchChange={handleSearchChange} />
      <div className={`alert ${copyAlert ? "alert-show" : "alert-hide"}`}>
        Copied to clipboard
      </div>
      <div className="body">{body}</div>
    </div>
  );
}
