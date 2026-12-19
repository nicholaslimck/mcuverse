import React from "react";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faXmark } from "@fortawesome/free-solid-svg-icons";
import "../styles/Header.scss";

interface HeaderProps {
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

export function Header({ value, onChange, onClear, inputRef }: HeaderProps) {
  return (
    <header className="topbar">
      <h1 className="brand">The MCU Bible</h1>
      <div className="search">
        <input
          ref={inputRef}
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Search verses…"
          aria-label="Search verses"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="search"
        />
        {value ? (
          <button type="button" className="clear" onClick={onClear} aria-label="Clear search">
            <FontAwesomeIcon icon={faXmark} aria-hidden="true" />
          </button>
        ) : (
          <kbd className="hint" aria-hidden="true">
            /
          </kbd>
        )}
      </div>
    </header>
  );
}
