import React, { useEffect, useRef, useState } from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck, faCopy, faLink, faXmark } from "@fortawesome/free-solid-svg-icons";
import { faReddit } from "@fortawesome/free-brands-svg-icons";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import type { Movie } from "../movies/index";
import { quoteUrl } from "../lib/verse";
import "../styles/Reader.scss";

const SCENE_BREAK_SECONDS = 30;
const CONTEXT_LINES = 6;

type CopyKind = "text" | "link" | "reddit";

interface ReaderProps {
  movie: Movie;
  cueIndex: number;
  onClose: () => void;
}

function toSeconds(time: string): number {
  const [minutes = "0", seconds = "0"] = time.split(":");
  return (parseInt(minutes, 10) || 0) * 60 + (parseInt(seconds, 10) || 0);
}

/** Subtitle cues sometimes carry a speaker, e.g. "IRON MAN: I got heat signatures.". */
function splitSpeaker(text: string): { who?: string; text: string } {
  const match = /^([A-Z][A-Z0-9 .'-]{1,30}):\s+/.exec(text);
  if (!match) return { text };
  return { who: match[1], text: text.slice(match[0].length) };
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the execCommand path */
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(area);
  return ok;
}

export function Reader({ movie, cueIndex, onClose }: ReaderProps) {
  const cue = movie.subs[cueIndex];
  const [copied, setCopied] = useState<CopyKind | null>(null);
  const timer = useRef<number | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => {
      previous?.focus?.();
    };
  }, []);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );

  if (!cue) return null;

  const line = cue.sub.join(" ").trim();
  const verse = splitSpeaker(line);
  const before = movie.subs.slice(Math.max(0, cueIndex - CONTEXT_LINES), cueIndex);
  const after = movie.subs.slice(cueIndex + 1, cueIndex + CONTEXT_LINES + 1);
  const afterBreak =
    after.length > 0 && toSeconds(after[0].time) - toSeconds(cue.time) > SCENE_BREAK_SECONDS;

  const copy = (kind: CopyKind) => () => {
    const url = quoteUrl(movie.id, cueIndex);
    const text =
      kind === "link"
        ? url
        : kind === "reddit"
          ? `${line} [(*${movie.title} ${cue.time}*)](${url})`
          : `${line} (${movie.title} ${cue.time})`;
    void copyText(text).then((ok) => {
      if (!ok) return;
      setCopied(kind);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(null), 1600);
    });
  };

  const trapFocus = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || !panelRef.current) return;
    const buttons = Array.from(panelRef.current.querySelectorAll<HTMLElement>("button"));
    if (buttons.length === 0) return;
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const renderLine = (time: string, sub: string[], key: string) => {
    const parsed = splitSpeaker(sub.join(" ").trim());
    return (
      <li key={key} className="cline">
        {parsed.who && <span className="who">{parsed.who}</span>}
        <span className="txt">{parsed.text}</span>
        <span className="t">{time}</span>
      </li>
    );
  };

  const shareButton = (kind: CopyKind, icon: IconDefinition, label: string) => (
    <button
      type="button"
      className={copied === kind ? "sbtn copied" : "sbtn"}
      onClick={copy(kind)}
    >
      <FontAwesomeIcon icon={copied === kind ? faCheck : icon} aria-hidden="true" />
      {copied === kind ? "Copied" : label}
    </button>
  );

  return (
    <div className="reader-layer">
      <button
        type="button"
        className="backdrop"
        onClick={onClose}
        aria-label="Close verse"
        tabIndex={-1}
      />
      <div
        className="panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reader-title"
        ref={panelRef}
        onKeyDown={trapFocus}
      >
        <div className="head">
          <div>
            <span className="label">verse</span>
            <h2 id="reader-title">{movie.title}</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="close"
            onClick={onClose}
            aria-label="Close"
          >
            <FontAwesomeIcon icon={faXmark} aria-hidden="true" />
          </button>
        </div>

        <div className="panel-body">
          <div className="pverse">
            {verse.who && <span className="who">{verse.who}</span>}
            <p className="v">{verse.text}</p>
            <p className="vc">
              <span className="book">{movie.title}</span>
              <span className="ref">{cue.time}</span>
            </p>
          </div>

          <div className="ctx">
            {before.length > 0 && <h3 className="ctx-label">Before</h3>}
            <ul className="clines">
              {before.map((item, offset) =>
                renderLine(item.time, item.sub, `b-${cueIndex - before.length + offset}`)
              )}
            </ul>
            {after.length > 0 && <h3 className="ctx-label">After</h3>}
            {afterBreak && <p className="break">scene break</p>}
            <ul className="clines">
              {after.map((item, offset) =>
                renderLine(item.time, item.sub, `a-${cueIndex + 1 + offset}`)
              )}
            </ul>
          </div>
        </div>

        <div className="foot">
          {shareButton("text", faCopy, "Copy text")}
          {shareButton("link", faLink, "Link")}
          {shareButton("reddit", faReddit, "Reddit")}
        </div>
      </div>
    </div>
  );
}
