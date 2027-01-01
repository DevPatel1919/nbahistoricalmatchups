import type { IndexTeam } from "../types";
import type { HomeSide } from "../lib/homeCourt";

interface Props {
  teamA: IndexTeam;
  teamB: IndexTeam;
  home: HomeSide;
  onChange: (home: HomeSide) => void;
}

export default function VenuePicker({ teamA, teamB, home, onChange }: Props) {
  const choices: { side: HomeSide; label: string }[] = [
    { side: "a", label: `${teamA.season} ${teamA.name} home` },
    { side: null, label: "Neutral court" },
    { side: "b", label: `${teamB.season} ${teamB.name} home` },
  ];
  return (
    <div className="venue" role="group" aria-label="Where is the game?">
      {choices.map(({ side, label }) => (
        <button
          key={side ?? "neutral"}
          type="button"
          className={`venue__choice${side ? ` venue__choice--${side}` : ""}`}
          aria-pressed={home === side}
          onClick={() => onChange(side)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
