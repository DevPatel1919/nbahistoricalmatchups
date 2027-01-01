import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { IndexTeam } from "../types";
import { searchTeams } from "../lib/search";

interface Props {
  teams: IndexTeam[];
  onSelect: (team: IndexTeam) => void;
  placeholder?: string;
  excludeKey?: string;
  autoFocus?: boolean;
}

export default function SearchPicker({ teams, onSelect, placeholder, excludeKey, autoFocus }: Props) {
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);

  const results = useMemo(() => {
    if (query.trim().length === 0) return [];
    return searchTeams(excludeKey ? teams.filter((t) => t.key !== excludeKey) : teams, query);
  }, [teams, query, excludeKey]);

  // A new query starts at the top of the list.
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [query]);

  const highlight = (i: number) => {
    setHighlighted(i);
    listRef.current?.children[i]?.scrollIntoView({ block: "nearest" });
  };

  const handleSelect = (team: IndexTeam) => {
    onSelect(team);
    setQuery("");
    setHighlighted(0);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") setQuery("");
    if (results.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      highlight((highlighted + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      highlight((highlighted - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      handleSelect(results[highlighted]);
    }
  };

  return (
    <div className="search-box" role="combobox" aria-expanded={results.length > 0} aria-haspopup="listbox" aria-owns={listId}>
      <input
        type="text"
        value={query}
        placeholder={placeholder ?? "Try \"98 bulls\" or \"2017 warriors\""}
        aria-label={placeholder ?? "Search for a team and season"}
        aria-autocomplete="list"
        aria-controls={listId}
        aria-activedescendant={results.length > 0 ? `${listId}-opt-${highlighted}` : undefined}
        autoFocus={autoFocus}
        onChange={(e) => {
          setQuery(e.target.value);
          setHighlighted(0);
        }}
        onKeyDown={handleKeyDown}
      />
      {results.length > 0 && (
        <ul className="search-results" ref={listRef} id={listId} role="listbox">
          {results.map((team, i) => (
            <li key={team.key} role="presentation">
              <button
                type="button"
                tabIndex={-1}
                role="option"
                id={`${listId}-opt-${i}`}
                aria-selected={i === highlighted}
                className="search-results__item"
                onMouseMove={() => setHighlighted(i)}
                onClick={() => handleSelect(team)}
              >
                <span>
                  {team.city} {team.name}
                  {!team.madePlayoffs && " (missed playoffs)"}
                </span>
                <span className="search-results__season tabular">{team.season}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {query.trim().length > 0 && results.length === 0 && (
        <p className="search-box__empty" role="status">
          No team matches that. Try a team name, a city, or a year.
        </p>
      )}
    </div>
  );
}
