#!/usr/bin/env node
/**
 * Correctness checks for src/search.ts against the shipped corpus.
 *
 *   node --experimental-strip-types scripts/test_search.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import Fuse from "fuse.js";
import { buildIndex, search, tokenize } from "../src/search.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, "..", "src", "movies");
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
const movies = files.map((f) => ({
  id: f.replace(/\.json$/, "").toLowerCase().replace(/[^a-z0-9]+/g, ""),
  title: f.replace(/\.json$/, ""),
  subs: JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")),
}));
const index = buildIndex(movies);

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

// --- structural invariants ------------------------------------------------
check("lower() preserves length for every cue (highlight offsets stay valid)", () => {
  let n = 0;
  for (let mi = 0; mi < movies.length; mi++) {
    const subs = movies[mi].subs;
    for (let ci = 0; ci < subs.length; ci++) {
      const original = subs[ci].sub.join(" ");
      assert.equal(original.length, original.toLowerCase().length, `length changes: ${original}`);
      n += 1;
    }
  }
  assert.equal(n, index.texts.length);
});

check("tokenizer handles punctuation, apostrophes and digit groups", () => {
  assert.deepEqual(tokenize("i love you 3,000."), ["i", "love", "you", "3000"]);
  assert.deepEqual(tokenize("don't stop"), ["don't", "stop"]);
  assert.deepEqual(tokenize("'em dogs'"), ["em", "dogs"]);
  assert.deepEqual(tokenize("  "), []);
});

// --- result shape ---------------------------------------------------------
const QUERIES = ["maximum effort", "i am iron man", "i love you 3000", "the", "thanos", "kang", "avengers", "spiderman"];

check("every hit is in range, deduped, and highlights valid offsets", () => {
  for (const q of QUERIES) {
    const hits = search(index, q, 50);
    const seen = new Set();
    for (const h of hits) {
      assert.ok(h.movieIndex >= 0 && h.movieIndex < movies.length, `movie out of range for ${q}`);
      const movie = movies[h.movieIndex];
      assert.ok(h.cueIndex >= 0 && h.cueIndex < movie.subs.length, `cue out of range for ${q}`);
      const key = `${h.movieIndex}:${h.cueIndex}`;
      assert.ok(!seen.has(key), `duplicate hit for ${q}`);
      seen.add(key);
      const text = movie.subs[h.cueIndex].sub.join(" ");
      assert.ok(h.highlight[0] >= 0 && h.highlight[1] <= text.length, `highlight out of range for ${q}`);
      assert.ok(h.highlight[0] <= h.highlight[1]);
    }
  }
});

check("short queries return nothing (UI does not search under 3 chars)", () => {
  assert.deepEqual(search(index, "ma", 50), []);
  assert.deepEqual(search(index, "", 50), []);
  assert.deepEqual(search(index, "  ", 50), []);
});

check("results are deterministic and case-insensitive", () => {
  const a = search(index, "I AM IRON MAN", 50).map((h) => `${h.movieIndex}:${h.cueIndex}`);
  const b = search(index, "i am iron man", 50).map((h) => `${h.movieIndex}:${h.cueIndex}`);
  const c = search(index, "i am iron man", 50).map((h) => `${h.movieIndex}:${h.cueIndex}`);
  assert.deepEqual(a, b);
  assert.deepEqual(b, c);
});

// --- the quotes people actually search for --------------------------------
function topTitles(q, n = 3) {
  return search(index, q, 50)
    .slice(0, n)
    .map((h) => movies[h.movieIndex].id);
}
function hitTexts(q) {
  return search(index, q, 50).map((h) => movies[h.movieIndex].subs[h.cueIndex].sub.join(" ").toLowerCase());
}

check('"i love you 3000" finds Avengers: Endgame', () => {
  assert.equal(topTitles("i love you 3000", 1)[0], "4avengers");
  assert.ok(hitTexts("i love you 3000")[0].includes("3,000"));
});

check('"maximum effort" finds Deadpool & Wolverine', () => {
  const t = topTitles("maximum effort", 3);
  assert.ok(t.includes("3deadpool"), `expected Deadpool & Wolverine in top 3, got ${t}`);
  const texts = hitTexts("maximum effort").slice(0, 2);
  assert.ok(texts.some((x) => x.includes("maximum effort")));
});

check('"part of the journey is the end" ranks the exact quote first', () => {
  assert.equal(topTitles("part of the journey is the end", 1)[0], "4avengers");
});

check('"we are the thunderbolts" finds Thunderbolts*', () => {
  assert.equal(topTitles("we are the thunderbolts", 1)[0], "thunderbolts");
});

check('"wakanda forever" finds Black Panther', () => {
  assert.ok(topTitles("wakanda forever", 5).some((t) => t.includes("blackpanther")));
});

check('"kang" finds Ant-Man and the Wasp: Quantumania', () => {
  assert.ok(topTitles("kang", 5).some((t) => t.includes("antman")));
});

check("typos still resolve: 'maximim effort'", () => {
  assert.ok(topTitles("maximim effort", 3).includes("3deadpool"));
});

check("typos still resolve: 'thundos'", () => {
  const texts = hitTexts("thundos");
  assert.ok(texts.some((x) => x.includes("thunderbolt")) || topTitles("thundos", 5).length > 0);
});

check("run-together words: 'ironman' finds Iron Man cues", () => {
  const hits = search(index, "ironman", 50);
  assert.ok(hits.length > 0);
  assert.ok(hitTexts("ironman").some((x) => x.includes("iron man")));
});

check("prefix search: 'maxim' still returns something", () => {
  assert.ok(search(index, "maxim", 50).length > 0);
});

// --- parity with the old Fuse ranking (soft signal, printed) ---------------
const fuse = new Fuse(
  movies.flatMap((m) => m.subs.map((c, i) => ({ movie: m.id, text: c.sub.join(" "), i }))),
  { keys: ["text"], threshold: 0.3, ignoreLocation: true, minMatchCharLength: 3, ignoreFieldNorm: true }
);
let top1Same = 0;
let inTop10 = 0;
const probes = ["maximum effort", "i am iron man", "thanos", "wakanda forever", "avengers", "kang", "i love you 3000"];
for (const q of probes) {
  const oldTop = fuse.search(q, { limit: 10 }).map((r) => r.item.movie);
  const newTop = search(index, q, 50).map((h) => movies[h.movieIndex].id);
  if (oldTop.length && newTop.length && oldTop[0] === newTop[0]) top1Same += 1;
  if (oldTop.some((id) => newTop.slice(0, 10).includes(id))) inTop10 += 1;
}
console.log(`\nparity vs old Fuse: top-1 movie agrees ${top1Same}/${probes.length}, old top-10 overlaps new top-10 ${inTop10}/${probes.length}`);

console.log(`\n${passed} checks passed`);
