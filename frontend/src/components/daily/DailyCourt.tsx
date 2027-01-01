import type { SimPlay } from "../../daily/sim";

const CENTER = { x: 180, y: 95 };

/**
 * Where the ball sits after a play: at the scoring team's basket, a three from
 * further out. The simulator has no shot locations, so the up-and-down spread
 * is only there to keep the ball moving; it isn't a claim about the shot.
 */
function ballAt(play: SimPlay | undefined): { x: number; y: number } {
  if (!play) return CENTER;
  const fromBasket = play.kind === "three" ? 82 : play.kind === "two" ? 22 : 54;
  const spread = play.kind === "three" ? 44 : play.kind === "two" ? 20 : 0;
  return {
    x: play.side === 0 ? 24 + fromBasket : 336 - fromBasket,
    y: CENTER.y + Math.sin(play.t) * spread,
  };
}

/** A top-down court for the reveal. Decorative: the score and ticker carry the game. */
export default function DailyCourt({ play }: { play?: SimPlay }) {
  const ball = ballAt(play);
  return (
    <svg className="daily-court" viewBox="0 0 360 190" aria-hidden="true">
      <rect width="360" height="190" fill="#b8652f" />
      <g fill="none" stroke="#ffe3bf" strokeWidth="2.5">
        <rect x="8" y="8" width="344" height="174" />
        <path d="M180 8V182M8 22H48A73 73 0 0 1 48 168H8M352 22H312A73 73 0 0 0 312 168H352" />
        <circle cx="180" cy="95" r="26" />
        <circle cx="78" cy="95" r="22" />
        <circle cx="282" cy="95" r="22" />
      </g>
      <rect x="8" y="67" width="70" height="56" fill="var(--side-a)" stroke="#ffe3bf" strokeWidth="2.5" />
      <rect x="282" y="67" width="70" height="56" fill="var(--side-b)" stroke="#ffe3bf" strokeWidth="2.5" />
      <circle cx="24" cy="95" r="6" fill="none" stroke="#ffe3bf" strokeWidth="3" />
      <circle cx="336" cy="95" r="6" fill="none" stroke="#ffe3bf" strokeWidth="3" />
      <circle
        className="daily-court__ball"
        r="10"
        fill="#f0792b"
        stroke="#0f081c"
        strokeWidth="2.5"
        style={{ transform: `translate(${ball.x}px, ${ball.y}px)` }}
      />
    </svg>
  );
}
