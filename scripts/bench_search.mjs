#!/usr/bin/env node
/**
 * Benchmark search: the old Fuse.js scan (baseline) vs the inverted index.
 *
 *   node scripts/bench_search.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Fuse from "fuse.js";
import { buildIndex, search } from "../src/search.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, "..", "src", "movies");

const QUERIES = [
  "maximum effort",
  "i am iron man",
  "part of the journey is the end",
  "maximum",
  "thanos",
  "we are the thunderbolts",
  "wakanda forever",
  "maximim effort",
  "thundos",
  "m",
  "ma",
  "max",
  "maxi",
  "maxim",
  "the",
  "avengers",
  "i love you 3000",
  "kang",
];

const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
const movies = files.map((f) => ({ id: f.replace(/\.json$/, ""), title: f, subs: JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")) }));
const cueCount = movies.reduce((n, m) => n + m.subs.length, 0);

// --- Fuse baseline (what the app did) -------------------------------------
const entries = [];
for (const m of movies) m.subs.forEach((c, i) => entries.push({ id: m.id, sub: c.sub.join(" "), i }));
const tF = performance.now();
const fuse = new Fuse(entries, {
  keys: ["sub"],
  includeMatches: true,
  threshold: 0.3,
  ignoreLocation: true,
  minMatchCharLength: 3,
  ignoreFieldNorm: true,
});
const fuseBuildMs = performance.now() - tF;

// --- New index ------------------------------------------------------------
const tI = performance.now();
const index = buildIndex(movies);
const indexBuildMs = performance.now() - tI;

console.log(`corpus: ${movies.length} films, ${cueCount} cues`);
console.log(`index build: fuse ${fuseBuildMs.toFixed(1)} ms -> inverted index ${indexBuildMs.toFixed(1)} ms`);
console.log(`vocab: ${index.vocab.length} tokens`);

function bench(run, reps = 5) {
  const out = [];
  for (const q of QUERIES) {
    const times = [];
    let n = 0;
    for (let r = 0; r < reps; r++) {
      const s = performance.now();
      n = run(q).length;
      times.push(performance.now() - s);
    }
    times.sort((a, b) => a - b);
    out.push({ q, med: times[Math.floor(reps / 2)], hits: n });
  }
  return out;
}

const fuseRows = bench((q) => fuse.search(q, { limit: 50 }));
const newRows = bench((q) => (q.length < 3 ? [] : search(index, q, 50)));

console.log("\nquery                                 fuse ms    new ms  speedup  hits(fuse/new)");
let totalF = 0;
let totalN = 0;
for (let i = 0; i < QUERIES.length; i++) {
  const f = fuseRows[i];
  const n = newRows[i];
  totalF += f.med;
  totalN += n.med;
  console.log(
    `${JSON.stringify(f.q).padEnd(36)} ${f.med.toFixed(1).padStart(9)} ${n.med.toFixed(2).padStart(9)}  ${(f.med / Math.max(n.med, 0.001)).toFixed(0).padStart(6)}x  ${String(f.hits).padStart(4)} /${String(n.hits).padStart(4)}`
  );
}
console.log(`\nmean: fuse ${(totalF / QUERIES.length).toFixed(1)} ms -> new ${(totalN / QUERIES.length).toFixed(2)} ms  (${(totalF / totalN).toFixed(0)}x)`);

let typeF = 0;
let typeN = 0;
const typing = "maximum";
for (let i = 1; i <= typing.length; i++) {
  const q = typing.slice(0, i);
  let s = performance.now();
  fuse.search(q, { limit: 50 });
  typeF += performance.now() - s;
  s = performance.now();
  if (q.length >= 3) search(index, q, 50);
  typeN += performance.now() - s;
}
console.log(`typing "${typing}": fuse ${typeF.toFixed(1)} ms -> new ${typeN.toFixed(2)} ms (${(typeF / typeN).toFixed(0)}x)`);
