import { useEffect, useRef, useState } from "react";
import { msUntilNextPuzzle } from "../../daily/day";
import { countdownWords, formatCountdown } from "../../lib/dailyFormat";

/** Time to the next daily puzzle, at local midnight. */
export default function Countdown({ onNextPuzzle }: { onNextPuzzle: () => void }) {
  const [ms, setMs] = useState(() => msUntilNextPuzzle(new Date()));
  const nextRef = useRef(onNextPuzzle);
  useEffect(() => {
    nextRef.current = onNextPuzzle;
  });

  useEffect(() => {
    let prev = msUntilNextPuzzle(new Date());
    const timer = window.setInterval(() => {
      const left = msUntilNextPuzzle(new Date());
      setMs(left);
      // msUntilNextPuzzle never reaches 0: just after midnight it counts a whole new day.
      if (left > prev) nextRef.current();
      prev = left;
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <p className="daily-countdown">
      Next puzzle in{" "}
      <span className="scoreboard daily-countdown__time" role="timer" aria-label={countdownWords(ms)}>
        {formatCountdown(ms)}
      </span>
    </p>
  );
}
