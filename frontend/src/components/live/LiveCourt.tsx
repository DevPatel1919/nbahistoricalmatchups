import { memo, type CSSProperties } from "react";
import { COURT, playbackAt, quarterOf, type LiveShot } from "../../lib/liveSim";

const FLIGHT_MS = 420;
/** How long a shooter stays on court around the release. */
const WINDUP_MS = 160;
const FOLLOW_MS = 260;
/** SVG units per foot. */
const FT = 10;

const SKIN = ["#8a5636", "#c68a5e", "#5f3a24", "#e0ab82"];

interface Props {
  shots: readonly LiveShot[];
  /** How many shots have landed. */
  landed: number;
  elapsed: number;
  /** Null once the game is over, when every quarter's shots show at full strength. */
  quarter: number | null;
}

/**
 * The court during a live game: a shooter and ball for each shot in the air,
 * then a green ring for a make or a red cross for a miss where it was taken.
 * Hidden from screen readers; the score and live region carry the game.
 */
export default function LiveCourt({ shots, landed, elapsed, quarter }: Props) {
  // Only the next and last few shots can be in the air or just landed.
  const active = [];
  for (let i = Math.max(0, landed - 4); i < Math.min(shots.length, landed + 5); i++) {
    const at = playbackAt(shots[i].t);
    if (quarter !== null && elapsed >= at - FLIGHT_MS - WINDUP_MS && elapsed < at + FOLLOW_MS) active.push({ i, at, shot: shots[i] });
  }

  return (
    <svg className="live-court" viewBox={`0 0 ${COURT.width * FT} ${COURT.height * FT}`} aria-hidden="true">
      <CourtLines />
      <g>
        {shots.slice(0, landed).map((shot, i) => (
          <ShotMark key={i} shot={shot} old={quarter !== null && quarterOf(shot.t) < quarter} />
        ))}
      </g>
      {active.map(({ i, shot }) => (
        <Shooter key={i} shot={shot} index={i} />
      ))}
      {active.map(({ i, at, shot }) =>
        elapsed >= at - FLIGHT_MS && elapsed < at ? <Ball key={i} shot={shot} /> : elapsed >= at && shot.made ? <Swish key={i} side={shot.side} /> : null,
      )}
    </svg>
  );
}

const rimX = (side: 0 | 1) => (side === 0 ? COURT.rimX : COURT.width - COURT.rimX) * FT;

const CourtLines = memo(function CourtLines() {
  return (
    <>
      <rect width="940" height="500" fill="#241640" />
      <g fill="var(--side-a)" opacity=".2">
        <rect y="170" width="190" height="160" />
      </g>
      <g fill="var(--side-b)" opacity=".2">
        <rect x="750" y="170" width="190" height="160" />
      </g>
      <g fill="none" stroke="#7d65a8" strokeWidth="3">
        <rect x="1.5" y="1.5" width="937" height="497" />
        <path d="M470 0V500" />
        <circle cx="470" cy="250" r="60" />
        {[0, 1].map((end) => (
          <g key={end} transform={end ? "matrix(-1 0 0 1 940 0)" : undefined}>
            <path d="M0 30H142A237.5 237.5 0 0 1 142 470H0" />
            <path d="M0 170H190V330H0M190 190A60 60 0 0 1 190 310" />
            <path d="M40 210H52.5A40 40 0 0 1 52.5 290H40" />
            <path d="M40 220V280" stroke="var(--text)" strokeWidth="4" />
            <circle cx="52.5" cy="250" r="8" stroke="var(--text)" strokeWidth="4" />
          </g>
        ))}
      </g>
    </>
  );
});

const ShotMark = memo(function ShotMark({ shot, old }: { shot: LiveShot; old: boolean }) {
  if (shot.kind === "free-throws") return null;
  return (
    <g transform={`translate(${shot.x * FT} ${shot.y * FT})`} className={`live-mark live-mark--${shot.made ? "made" : "missed"}${old ? " is-old" : ""}`}>
      {shot.made ? <circle r="8" /> : <path d="M-7-7L7 7M7-7L-7 7" />}
    </g>
  );
});

/** A small generic pixel figure, arms up, in its side's colour. Its feet are on the shot's spot. */
const Shooter = memo(function Shooter({ shot, index }: { shot: LiveShot; index: number }) {
  const skin = SKIN[index % SKIN.length];
  const side = shot.side === 0 ? "var(--side-a)" : "var(--side-b)";
  return (
    <g transform={`translate(${shot.x * FT} ${shot.y * FT})`}>
      <ellipse rx="17" ry="5" fill="#0f081c" opacity=".5" />
      <g className="live-shooter" shapeRendering="crispEdges">
        {/* 9 by 15 pixels, 5 units each, facing right; the right-hand team is mirrored. */}
        <g transform={`scale(${shot.side === 0 ? -5 : 5} 5) translate(-4.5 -15)`}>
          <path d="M1 1H8V16H1ZM7-1H10V6H7Z" fill="#0f081c" />
          <path d="M2 2H7V6H2ZM7 0H9V5H7ZM3 12H4V15H3ZM5 12H6V15H5Z" fill={skin} />
          <path d="M2 1H7V3H2V4H1V2H2Z" fill="#1d1222" />
          <path d="M2 6H7V12H2Z" fill={side} />
          <path d="M2 9H7V10H2Z" fill="#fff6e9" />
          <path d="M2 14H4V15H2ZM5 14H7V15H5Z" fill="#fff6e9" />
        </g>
      </g>
    </g>
  );
});

const Ball = memo(function Ball({ shot }: { shot: LiveShot }) {
  const x = shot.x * FT;
  const y = shot.y * FT - 74;
  const style = {
    "--from": `translate(${x}px, ${y}px)`,
    "--to": `translate(${rimX(shot.side)}px, ${COURT.rimY * FT}px)`,
    "--arc": `${-(40 + Math.abs(rimX(shot.side) - x) * 0.35)}px`,
    "--flight": `${FLIGHT_MS}ms`,
  } as CSSProperties;
  return (
    <g className="live-ball" style={style}>
      <circle className="live-ball__arc" r="10" fill="#f0792b" stroke="#0f081c" strokeWidth="3" />
    </g>
  );
});

function Swish({ side }: { side: 0 | 1 }) {
  return <circle className="live-swish" cx={rimX(side)} cy={COURT.rimY * FT} r="18" />;
}
