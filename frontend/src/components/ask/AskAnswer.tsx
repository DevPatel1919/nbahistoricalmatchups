import { useState } from "react";
import { splitCitations, type AskSource } from "../../lib/askApi";

/** A source's text without the lines that only repeat its title (chunks open with it). */
function withoutTitle(source: AskSource): string {
  const lines = source.text.split("\n");
  const title = source.title.replace(/\.$/, "");
  while (lines.length > 1 && lines[0].replace(/\.$/, "").startsWith(title)) lines.shift();
  return lines.join("\n");
}

/** One answer, with its citations as numbered buttons that open the source. searched says what the stats search looked for, so a misread question shows. */
export default function AskAnswer({ answer, sources, grounded, searched }: { answer: string; sources: AskSource[]; grounded: boolean; searched?: string }) {
  const [opened, setOpened] = useState<string | null>(null);
  const openedSource = sources.find((s) => s.label === opened);

  return (
    <>
      {searched && <p className="ask__searched">Searched: {searched}</p>}
      <p className="ask__answer">
        {splitCitations(answer).map((part, i) =>
          "text" in part ? (
            <span key={i}>{part.text}</span>
          ) : (
            <span key={i} className="ask__cites">
              {part.labels.map((label) => {
                const index = sources.findIndex((s) => s.label === label);
                if (index < 0) return null;
                return (
                  <button
                    key={label}
                    type="button"
                    className="ask__cite"
                    aria-expanded={opened === label}
                    aria-label={"Source " + (index + 1) + ": " + sources[index].title}
                    onClick={() => setOpened(opened === label ? null : label)}
                  >
                    {index + 1}
                  </button>
                );
              })}
            </span>
          ),
        )}
      </p>
      {openedSource && (
        <div className="ask__source">
          <p className="ask__source-title">{openedSource.title}</p>
          <p className="ask__source-text">{withoutTitle(openedSource)}</p>
        </div>
      )}
      {!grounded && <p className="ask__note">Some details were removed because they couldn't be checked against the site's data.</p>}
    </>
  );
}
