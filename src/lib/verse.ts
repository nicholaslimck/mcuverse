import type { Movie } from "../movies/index";

export interface VersePick {
  movieIndex: number;
  cueIndex: number;
}

function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Seed for the verse of the day: stable for a whole local calendar day. */
export function daySeed(date = new Date()): number {
  return hashString(`${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`);
}

/** Lines worth showing on the home page: a sentence of 4+ words starting with a capital. */
function isPresentable(line: string): boolean {
  const words = line.split(/\s+/).filter(Boolean).length;
  return words >= 4 && /^[A-Z]/.test(line);
}

/**
 * Deterministic pick from a 32-bit seed (LCG): the same seed always returns
 * the same verse. Returns null only on an empty corpus.
 */
export function pickVerse(movies: Movie[], seed: number): VersePick | null {
  if (movies.length === 0) return null;
  let state = seed >>> 0;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let attempt = 0; attempt < 200; attempt++) {
    const movieIndex = Math.floor(next() * movies.length);
    const movie = movies[movieIndex];
    if (!movie || movie.subs.length === 0) continue;
    const cueIndex = Math.floor(next() * movie.subs.length);
    const cue = movie.subs[cueIndex];
    const line = cue.sub.join(" ").trim();
    if (!line || !isPresentable(line)) continue;
    return { movieIndex, cueIndex };
  }
  return null;
}

export function randomSeed(): number {
  return Math.floor(Math.random() * 4294967296) >>> 0;
}

export function quoteUrl(movieId?: string, cueIndex?: number): string {
  const base = `${window.location.protocol}//${window.location.host}${window.location.pathname}`;
  if (movieId !== undefined && cueIndex !== undefined) {
    return `${base}?movie=${encodeURIComponent(movieId)}&quoteIndex=${cueIndex}`;
  }
  return base;
}
