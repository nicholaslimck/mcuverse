/**
 * Fast search over the subtitle corpus.
 *
 * Replaces Fuse.js's full-corpus fuzzy scan (hundreds of ms per keystroke on
 * 60k cues) with an inverted index:
 *
 *   - one pass at startup tokenizes every cue into postings (token -> cue ids)
 *   - a query is tokenized; unknown tokens resolve by prefix, then by splitting
 *     the token in two ("ironman"), then by a bounded typo (Levenshtein) scan
 *   - candidates are counted per cue into typed-array scratch buffers (no Sets,
 *     no per-query sort): phrase > all tokens > partial, partial ranked by IDF
 *   - top-K is found with a bounded insertion, so a 40k-doc match stays ~O(n)
 *
 * Character offsets for highlighting are computed against the same lower-cased
 * text the UI renders (exactly the same length), so indices stay correct.
 */

export interface SearchMovie {
  id: string;
  title: string;
  subs: { sub: string[] }[];
}

export interface SearchIndex {
  /** lower-cased cue text, one entry per cue (same length as the displayed text) */
  texts: string[];
  /** first cue id of each movie (length = movies + 1); cues of a movie are contiguous */
  movieStart: Uint32Array;
  /** token -> ascending cue ids */
  postings: Record<string, number[]>;
  vocab: string[];
  /** letter bitmask per vocab word (0 when the word contains a digit) */
  vocabMask: Uint32Array;
  /** scratch buffers reused across queries */
  counts: Uint8Array;
  weights: Float32Array;
}

export interface SearchHit {
  movieIndex: number;
  cueIndex: number;
  highlight: [number, number];
  score: number;
}

const MAX_EXPANSIONS = 64;

/** Lower-case only: keeps length identical so offsets map back to the text. */
export function lower(text: string): string {
  return text.toLowerCase();
}

/**
 * Split a lower-cased string into search tokens.
 *
 * A token starts on a letter or digit. An apostrophe stays inside a word only
 * when a letter/digit follows ("don't"); a comma stays inside a word only
 * between digits, and is then dropped ("3,000" -> "3000").
 */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  const n = text.length;
  const hasComma = text.indexOf(",") >= 0;
  let start = -1;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    let word = (c >= 97 && c <= 122) || (c >= 48 && c <= 57);
    if (!word) {
      if (c === 39) {
        if (start >= 0 && i + 1 < n) {
          const nx = text.charCodeAt(i + 1);
          word = (nx >= 97 && nx <= 122) || (nx >= 48 && nx <= 57);
        }
      } else if (c === 44 && hasComma && start >= 0 && i + 1 < n) {
        const p = text.charCodeAt(i - 1);
        const q = text.charCodeAt(i + 1);
        if (p >= 48 && p <= 57 && q >= 48 && q <= 57) word = true;
      }
    }
    if (word) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      let w = text.slice(start, i);
      if (hasComma && w.indexOf(",") >= 0) w = w.split(",").join("");
      out.push(w);
      start = -1;
    }
  }
  if (start >= 0) {
    let w = text.slice(start);
    if (hasComma && w.indexOf(",") >= 0) w = w.split(",").join("");
    out.push(w);
  }
  return out;
}

export function buildIndex(movies: SearchMovie[]): SearchIndex {
  const texts: string[] = [];
  const movieStart = new Uint32Array(movies.length + 1);
  const postings = Object.create(null) as Record<string, number[]>;

  for (let mi = 0; mi < movies.length; mi++) {
    movieStart[mi] = texts.length;
    const subs = movies[mi].subs;
    for (let ci = 0; ci < subs.length; ci++) {
      const text = lower(subs[ci].sub.join(" "));
      const id = texts.length;
      texts.push(text);

      const words = tokenize(text);
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const list = postings[w];
        // ids arrive in increasing order, so a repeat in the same cue is the
        // last element already being this id
        if (list) {
          if (list[list.length - 1] !== id) list.push(id);
        } else {
          postings[w] = [id];
        }
      }
    }
  }
  movieStart[movies.length] = texts.length;

  const vocab = Object.keys(postings).sort();
  const vocabMask = new Uint32Array(vocab.length);
  for (let i = 0; i < vocab.length; i++) vocabMask[i] = letterMask(vocab[i]);
  return {
    texts,
    movieStart,
    postings,
    vocab,
    vocabMask,
    counts: new Uint8Array(texts.length),
    weights: new Float32Array(texts.length),
  };
}

/** Bitmask of the letters in `s`; 0 when the string contains a digit. */
function letterMask(s: string): number {
  let m = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 97 && c <= 122) m |= 1 << (c - 97);
    else if (c >= 48 && c <= 57) return 0;
  }
  return m;
}

function popcount(x: number): number {
  x = x - ((x >> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >> 2) & 0x33333333);
  return (((x + (x >> 4)) & 0x0f0f0f0f) * 0x01010101) >> 24;
}

/** cue id -> [movie index, cue index] by binary search over movieStart. */
function locate(starts: Uint32Array, id: number): [number, number] {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >>> 1;
    if (starts[mid] <= id) lo = mid;
    else hi = mid;
  }
  return [lo, id - starts[lo]];
}

interface Resolved {
  token: string;
  /** vocabulary words this token matched (exact, prefix-expanded, fuzzy, or split) */
  words: string[];
  /** ids of cues containing any of `words` (or all, for a split) */
  docs: number[];
  /** inverse document frequency of the query token */
  idf: number;
  exact: boolean;
}

function lowerBound(vocab: string[], target: string): number {
  let lo = 0;
  let hi = vocab.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (vocab[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Shared DP rows for the bounded Levenshtein scan: one allocation per call
// showed up as the slowest path ("maximim effort" ~7 ms); reuse two buffers.
let dpPrev = new Int16Array(64);
let dpCur = new Int16Array(64);

function levenshteinWithin(a: string, b: string, max: number): boolean {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return false;
  if (lb + 1 > dpPrev.length) {
    const size = Math.max(lb + 1, dpPrev.length * 2);
    dpPrev = new Int16Array(size);
    dpCur = new Int16Array(size);
  }
  for (let j = 0; j <= lb; j++) dpPrev[j] = j;
  for (let i = 1; i <= la; i++) {
    dpCur[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      let v = dpPrev[j] + 1;
      const ins = dpCur[j - 1] + 1;
      if (ins < v) v = ins;
      const sub = dpPrev[j - 1] + cost;
      if (sub < v) v = sub;
      dpCur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return false;
    const tmp = dpPrev;
    dpPrev = dpCur;
    dpCur = tmp;
  }
  return dpPrev[lb] <= max;
}

function unionLists(lists: number[][], cap: number): number[] {
  if (lists.length === 1) return lists[0];
  const out: number[] = [];
  const heads = lists.map(() => 0);
  while (out.length < cap) {
    let best = -1;
    let bestVal = Infinity;
    for (let i = 0; i < lists.length; i++) {
      const h = heads[i];
      if (h >= lists[i].length) continue;
      const v = lists[i][h];
      if (v < bestVal) {
        bestVal = v;
        best = i;
      }
    }
    if (best < 0) break;
    heads[best] += 1;
    const list = lists[best];
    while (heads[best] < list.length && list[heads[best]] === bestVal) heads[best] += 1;
    if (out.length === 0 || out[out.length - 1] !== bestVal) out.push(bestVal);
  }
  return out;
}

function intersect(a: number[], b: number[]): number[] {
  const out: number[] = [];
  let i = 0;
  let j = 0;
  const la = a.length;
  const lb = b.length;
  while (i < la && j < lb) {
    const x = a[i];
    const y = b[j];
    if (x === y) {
      out.push(x);
      i++;
      j++;
    } else if (x < y) i++;
    else j++;
  }
  return out;
}

function idfOf(index: SearchIndex, n: number): number {
  return Math.log(index.texts.length / (1 + n));
}

function resolveToken(token: string, index: SearchIndex): Resolved {
  const postings = index.postings;

  const exact = postings[token];
  if (exact) return { token, words: [token], docs: exact, idf: idfOf(index, exact.length), exact: true };

  // 1. prefix expansion ("maxim" -> maximum, maximize, ...)
  const start = lowerBound(index.vocab, token);
  const words: string[] = [];
  for (let i = start; i < index.vocab.length && words.length < MAX_EXPANSIONS; i++) {
    const w = index.vocab[i];
    if (!w.startsWith(token)) break;
    words.push(w);
  }
  if (words.length) {
    const lists: number[][] = [];
    for (const w of words) {
      const p = postings[w];
      if (p) lists.push(p);
    }
    const docs = unionLists(lists, 200000);
    return { token, words, docs, idf: idfOf(index, docs.length), exact: false };
  }

  // 2. run-together words: "ironman" -> "iron" + "man"
  for (let cut = 2; cut <= token.length - 2; cut++) {
    const a = token.slice(0, cut);
    const b = token.slice(cut);
    const pa = postings[a];
    const pb = postings[b];
    if (pa && pb) {
      const docs = intersect(pa, pb);
      if (docs.length) {
        return {
          token,
          words: [a, b],
          docs,
          idf: Math.max(idfOf(index, pa.length), idfOf(index, pb.length)),
          exact: false,
        };
      }
    }
  }

  // 3. typo tolerance: bounded Levenshtein over the vocabulary, pruned by a
  //    character-set filter (a candidate may not drop more than `max` letters
  //    of the token) and a cheap first-two-characters filter
  const max = token.length <= 4 ? 1 : token.length <= 8 ? 2 : 3;
  const fuzzy: string[] = [];
  const t0 = token.charCodeAt(0);
  const t1 = token.charCodeAt(1);
  const tMask = letterMask(token);
  for (let i = 0; i < index.vocab.length && fuzzy.length < MAX_EXPANSIONS; i++) {
    const w = index.vocab[i];
    if (Math.abs(w.length - token.length) > max) continue;
    if (w.charCodeAt(0) !== t0 && w.charCodeAt(1) !== t1) continue;
    const wMask = index.vocabMask[i];
    if (tMask !== 0 && wMask !== 0 && popcount(tMask & ~wMask) > max) continue;
    if (levenshteinWithin(token, w, max)) fuzzy.push(w);
  }
  if (fuzzy.length) {
    const lists: number[][] = [];
    for (const w of fuzzy) {
      const p = postings[w];
      if (p) lists.push(p);
    }
    const docs = unionLists(lists, 200000);
    return { token, words: fuzzy, docs, idf: idfOf(index, docs.length), exact: false };
  }

  return { token, words: [], docs: [], idf: 0, exact: false };
}

function highlightFor(text: string, query: string, resolved: Resolved[]): [number, number] {
  const phraseAt = text.indexOf(query);
  if (phraseAt >= 0) return [phraseAt, phraseAt + query.length];
  let bestLen = 0;
  let bestAt = -1;
  for (const r of resolved) {
    for (const w of r.words) {
      if (w.length <= bestLen) continue;
      const at = text.indexOf(w);
      if (at >= 0) {
        bestAt = at;
        bestLen = w.length;
      }
    }
  }
  if (bestAt >= 0) return [bestAt, bestAt + bestLen];
  for (const r of resolved) {
    const at = text.indexOf(r.token);
    if (at >= 0) return [at, at + r.token.length];
  }
  return [0, 0];
}

export function search(index: SearchIndex, rawQuery: string, limit = 50): SearchHit[] {
  const query = lower(rawQuery).replace(/\s+/g, " ").trim();
  if (query.length < 3) return [];

  const rawTokens = tokenize(query);
  if (rawTokens.length === 0) return [];
  const tokens: string[] = [];
  for (const t of rawTokens) if (tokens.indexOf(t) < 0) tokens.push(t);

  const resolved = tokens.map((t) => resolveToken(t, index));
  const usable = resolved.filter((r) => r.docs.length > 0).length;
  if (usable === 0) return [];

  // Single exact token: every doc in the list matches; take the shortest cues.
  if (tokens.length === 1 && resolved[0].exact) {
    const r = resolved[0];
    const word = r.words[0];
    const docs = r.docs;
    const bestIds: number[] = [];
    const bestLen: number[] = [];
    for (let i = 0; i < docs.length; i++) {
      const id = docs[i];
      const len = index.texts[id].length;
      if (bestIds.length < limit || len < bestLen[bestIds.length - 1]) {
        let pos = bestIds.length < limit ? bestIds.length : limit - 1;
        if (bestIds.length < limit) {
          bestIds.push(id);
          bestLen.push(len);
        } else {
          bestIds[pos] = id;
          bestLen[pos] = len;
        }
        while (pos > 0 && bestLen[pos - 1] > len) {
          bestIds[pos] = bestIds[pos - 1];
          bestLen[pos] = bestLen[pos - 1];
          pos -= 1;
        }
        bestIds[pos] = id;
        bestLen[pos] = len;
      }
    }
    const out: SearchHit[] = [];
    for (let i = 0; i < bestIds.length; i++) {
      const id = bestIds[i];
      const text = index.texts[id];
      const at = text.indexOf(word);
      const [movieIndex, cueIndex] = locate(index.movieStart, id);
      out.push({
        movieIndex,
        cueIndex,
        highlight: at >= 0 ? [at, at + word.length] : [0, 0],
        score: 2_000_000 - bestLen[i],
      });
    }
    return out;
  }

  const total = index.texts.length;
  const counts = index.counts;
  const weights = index.weights;
  counts.fill(0);
  weights.fill(0);

  for (let ri = 0; ri < resolved.length; ri++) {
    const r = resolved[ri];
    const docs = r.docs;
    const idf = r.idf;
    for (let i = 0; i < docs.length; i++) {
      const id = docs[i];
      counts[id] += 1;
      weights[id] += idf;
    }
  }

  const topIds = new Int32Array(limit);
  const topScores = new Float64Array(limit);
  let k = 0;

  for (let id = 0; id < total; id++) {
    const m = counts[id];
    if (m === 0) continue;
    const text = index.texts[id];
    let base: number;
    if (m === usable) {
      base = 2_000_000;
      if (tokens.length > 1) {
        const at = text.indexOf(query);
        if (at >= 0) base = 4_000_000 - at;
      }
    } else {
      base = weights[id] * 1000;
    }
    const score = base - text.length - id / 1e6;
    if (k < limit || score > topScores[k - 1]) {
      let pos = k < limit ? k : limit - 1;
      if (k < limit) k += 1;
      while (pos > 0 && topScores[pos - 1] < score) {
        topScores[pos] = topScores[pos - 1];
        topIds[pos] = topIds[pos - 1];
        pos -= 1;
      }
      topScores[pos] = score;
      topIds[pos] = id;
    }
  }

  const out: SearchHit[] = [];
  for (let i = 0; i < k; i++) {
    const id = topIds[i];
    const [movieIndex, cueIndex] = locate(index.movieStart, id);
    out.push({
      movieIndex,
      cueIndex,
      highlight: highlightFor(index.texts[id], query, resolved),
      score: topScores[i],
    });
  }
  return out;
}
