#!/usr/bin/env python3
"""Download English subtitles for MCU films and write them into src/movies/.

Source: yts-subs.com (mirrors OpenSubtitles user uploads; no credentials
needed). For each film it:
  1. lists every English subtitle page for the film's IMDb id,
  2. downloads and parses each candidate SRT,
  3. scores candidates (no credit lines, last cue close to runtime, low
     SDH/bracket density, dialogue count, BluRay preferred) and keeps the best,
  4. writes src/movies/<file>.json in the app's
     `[{ "index", "time": "m:ss", "sub": ["line", "line"] }]` shape, plus a
     provenance record in scripts/subtitles-provenance.json.

Usage:
    python3 scripts/fetch_subtitles.py                # fetch films missing their json
    python3 scripts/fetch_subtitles.py --film deadpool3
    python3 scripts/fetch_subtitles.py --refresh      # re-fetch everything
    python3 scripts/fetch_subtitles.py --dry-run
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import re
import sys
import time
import urllib.error
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MOVIES = ROOT / "src" / "movies"
PROVENANCE = Path(__file__).resolve().parent / "subtitles-provenance.json"
UA = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0 Safari/537.36"
)
BASE = "https://yts-subs.com"

# runtime = theatrical minutes; used to reject truncated/looping subs.
FILMS = [
    # Phase 3 (the one film the original dataset never had)
    {"id": "spiderman2", "title": "Spider-Man: Far From Home", "imdb": "tt6320628", "file": "2 Spider-Man.json", "phase": "3_2", "runtime": 129},
    # Phase 4
    {"id": "blackwidow", "title": "Black Widow", "imdb": "tt3480822", "file": "Black Widow.json", "phase": "4", "runtime": 134},
    {"id": "shangchi", "title": "Shang-Chi and the Legend of the Ten Rings", "imdb": "tt9376612", "file": "Shang-Chi.json", "phase": "4", "runtime": 132},
    {"id": "eternals", "title": "Eternals", "imdb": "tt9032400", "file": "Eternals.json", "phase": "4", "runtime": 156},
    {"id": "spiderman3", "title": "Spider-Man: No Way Home", "imdb": "tt10872600", "file": "3 Spider-Man.json", "phase": "4", "runtime": 148},
    {"id": "doctorstrange2", "title": "Doctor Strange in the Multiverse of Madness", "imdb": "tt9419884", "file": "2 Doctor Strange.json", "phase": "4", "runtime": 126},
    {"id": "thor4", "title": "Thor: Love and Thunder", "imdb": "tt10648342", "file": "4 Thor.json", "phase": "4", "runtime": 119},
    {"id": "blackpanther2", "title": "Black Panther: Wakanda Forever", "imdb": "tt9114286", "file": "2 Black Panther.json", "phase": "4", "runtime": 161},
    # Phase 5
    {"id": "antman3", "title": "Ant-Man and the Wasp: Quantumania", "imdb": "tt10954600", "file": "3 Ant-Man.json", "phase": "5", "runtime": 124},
    {"id": "guardians3", "title": "Guardians of the Galaxy Vol. 3", "imdb": "tt6791350", "file": "3 Guardians of the Galaxy.json", "phase": "5", "runtime": 150},
    {"id": "marvels", "title": "The Marvels", "imdb": "tt10676048", "file": "Marvels.json", "phase": "5", "runtime": 105, "dialogue_end": 98},
    {"id": "deadpool3", "title": "Deadpool & Wolverine", "imdb": "tt6263850", "file": "3 Deadpool.json", "phase": "5", "runtime": 128},
    # Phase 6
    {"id": "captainamerica4", "title": "Captain America: Brave New World", "imdb": "tt14513804", "file": "4 Captain America.json", "phase": "6", "runtime": 118},
    {"id": "thunderbolts", "title": "Thunderbolts*", "imdb": "tt20969586", "file": "Thunderbolts.json", "phase": "6", "runtime": 127},
    {"id": "fantasticfour", "title": "The Fantastic Four: First Steps", "imdb": "tt10676052", "file": "Fantastic Four.json", "phase": "6", "runtime": 115},
]

TAG = re.compile(r"<[^>]+>|\{\\[^}]*\}")
CREDIT = re.compile(
    r"(?i)\b(subtitles?\s+by|opensubtitles\.|synced?\s+by|sync\s+by|subs\s+by)\b"
    r"|https?://|\bwww\.\S+\.(?:com|org|net)"
)
BRACKET = re.compile(r"^\s*[\[(]|♪")


def get(url: str, binary: bool = False, retries: int = 3):
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": BASE + "/"})
            with urllib.request.urlopen(req, timeout=45) as resp:
                data = resp.read()
            return data if binary else data.decode("utf-8", "replace")
        except Exception as exc:  # noqa: BLE001 - network flake, retry
            last = exc
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"GET failed {url}: {last}")


def english_slugs(imdb: str) -> list[str]:
    html = get(f"{BASE}/movie-imdb/{imdb}")
    return list(dict.fromkeys(re.findall(r"/subtitles/([a-z0-9\-]+-english-yify-\d+)", html)))


def release_name(html: str) -> str:
    txt = re.sub(r"<script.*?</script>", " ", html, flags=re.S)
    txt = re.sub(r"<[^>]+>", " ", txt)
    txt = re.sub(r"\s+", " ", txt)
    m = re.search(r"Uploader:\s*(\S.*?)\s*DOWNLOAD", txt)
    return m.group(1).strip() if m else ""


def parse_srt(text: str) -> list[dict]:
    text = text.replace("\r\n", "\n").replace("\r", "\n").lstrip("\ufeff")
    out: list[dict] = []
    for block in re.split(r"\n\s*\n", text):
        lines = [l.strip() for l in block.split("\n") if l.strip()]
        ti = next((i for i, l in enumerate(lines) if "-->" in l), None)
        if ti is None:
            continue
        m = re.search(r"(\d{2}):(\d{2}):(\d{2})[,.]\d{3}\s*-->", lines[ti])
        if not m:
            continue
        total = int(m.group(1)) * 3600 + int(m.group(2)) * 60 + int(m.group(3))
        body = [TAG.sub("", l).strip() for l in lines[ti + 1:]]
        body = [l for l in body if l]
        if not body:
            continue
        out.append({"index": len(out), "time": f"{total // 60}:{total % 60:02d}", "sub": body})
    return out


def decode_srt(raw: bytes) -> str:
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff") or b"\x00" in raw[:400]:
        return raw.decode("utf-16", "replace")
    return raw.decode("utf-8-sig", "replace")


def fetch_candidate(slug: str) -> dict | None:
    """Download one subtitle page, decode its zip, parse the SRT."""
    try:
        html = get(f"{BASE}/subtitles/{slug}")
        m = re.search(r'data-link="([^"]+)"', html)
        if not m:
            return None
        raw = get(base64.b64decode(m.group(1)).decode(), binary=True)
        if raw[:2] == b"PK":
            z = zipfile.ZipFile(io.BytesIO(raw))
            srt_names = [n for n in z.namelist() if n.lower().endswith((".srt", ".ass", ".ssa"))]
            if not srt_names:
                return None
            raw = z.read(srt_names[0])
        cues = parse_srt(decode_srt(raw))
        if len(cues) < 50:
            return None
        texts = [" ".join(c["sub"]) for c in cues]
        creds = sum(1 for t in texts if CREDIT.match(t))
        brackets = sum(1 for t in texts if BRACKET.match(t))
        m2 = re.search(r"(\d+):(\d+)$", cues[-1]["time"])
        last = int(m2.group(1)) * 60 + int(m2.group(2)) if m2 else 0
        return {
            "slug": slug,
            "release": release_name(html),
            "cues": cues,
            "n": len(cues),
            "creds": creds,
            "bracket_ratio": brackets / len(cues),
            "last_sec": last,
        }
    except Exception as exc:  # noqa: BLE001
        print(f"    skip {slug}: {type(exc).__name__}: {exc}", flush=True)
        return None


def score(cand: dict, center_min: float) -> float | None:
    """Higher is better; None = reject.

    center_min is where the last dialogue cue should land. It defaults to the
    theatrical runtime, but for films whose credits start earlier it can be
    overridden with the `dialogue_end` field on the FILMS entry.
    """
    if cand["creds"] > 0:
        return None
    if abs(cand["last_sec"] - center_min * 60) > 180:
        return None
    if cand["bracket_ratio"] > 0.05:  # heavy SDH: [music] / speaker tags everywhere
        return None
    s = float(cand["n"])
    rel = cand["release"].lower()
    if "bluray" in rel or "bdrip" in rel:
        s += 200
    elif "web" in rel:
        s += 50
    return s


def pick(film: dict) -> dict | None:
    slugs = english_slugs(film["imdb"])
    if not slugs:
        print(f"  ! {film['id']}: no English subtitle pages", flush=True)
        return None
    print(f"  {film['id']}: {len(slugs)} English candidates", flush=True)
    with ThreadPoolExecutor(max_workers=5) as pool:
        cands = [c for c in pool.map(fetch_candidate, slugs) if c]
    if not cands:
        print(f"  ! {film['id']}: downloaded none", flush=True)
        return None

    center = film.get("dialogue_end", film["runtime"])
    strict = [(score(c, center), c) for c in cands]
    viable = [(s, c) for s, c in strict if s is not None]
    if not viable:  # relax: keep only candidates synced to the runtime window
        viable = [
            (c["n"] * (1 - c["bracket_ratio"]), c)
            for c in cands
            if abs(c["last_sec"] - center * 60) <= 240
        ]
        if not viable:
            print(f"  ! {film['id']}: no candidate matched the runtime window", flush=True)
            return None
        print(f"  ~ {film['id']}: relaxed (no credit-free match)", flush=True)
    viable.sort(key=lambda sc: sc[0], reverse=True)
    return viable[0][1]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--film", help="only this film id")
    ap.add_argument("--refresh", action="store_true", help="re-fetch even if json exists")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    existing = json.loads(PROVENANCE.read_text()) if PROVENANCE.exists() else []
    by_id = {r["id"]: r for r in existing}

    films = [f for f in FILMS if not args.film or f["id"] == args.film]
    if not args.film and not args.refresh:
        films = [f for f in films if not (MOVIES / f["file"]).exists()]

    if not films:
        print("nothing to do")
        return 0

    failed = 0
    for film in films:
        print(f"[{film['id']}] {film['title']}", flush=True)
        best = pick(film)
        if not best:
            failed += 1
            continue
        print(
            f"  -> {best['n']} cues, last {best['last_sec'] // 60}:{best['last_sec'] % 60:02d}, "
            f"bracket {best['bracket_ratio']:.1%}, creds {best['creds']}, {best['slug']}",
            flush=True,
        )
        if args.dry_run:
            continue
        cues = [c for c in best["cues"] if not CREDIT.search(" ".join(c["sub"]))]
        for i, c in enumerate(cues):
            c["index"] = i
        (MOVIES / film["file"]).write_text(
            json.dumps(cues, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
        by_id[film["id"]] = {
            "id": film["id"],
            "title": film["title"],
            "imdb": film["imdb"],
            "phase": film["phase"],
            "file": film["file"],
            "slug": best["slug"],
            "release": best["release"],
            "cues": best["n"],
            "last_cue_sec": best["last_sec"],
            "source": f"{BASE}/subtitles/{best['slug']}",
            "fetched": time.strftime("%Y-%m-%d"),
        }
        print(f"  wrote src/movies/{film['file']}", flush=True)

    if not args.dry_run:
        PROVENANCE.write_text(
            json.dumps(sorted(by_id.values(), key=lambda r: r["title"]), indent=2) + "\n",
            encoding="utf-8",
        )
    print(f"done, {failed} failed", flush=True)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
