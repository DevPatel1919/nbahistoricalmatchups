import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AskError, askCourt, askErrorMessage, type AskDone, type AskRequest, type AskSource, type Suggested } from "../../lib/askApi";
import { addTurn, loadAsk, usageText } from "../../lib/askChats";
import AskAnswer from "./AskAnswer";

type Pair = { a: string; b: string };

const CHIPS: { kind: Suggested; label: string }[] = [
  { kind: "why", label: "Why this pick?" },
  { kind: "defence", label: "Who had the better defence?" },
  { kind: "limits", label: "What does the simulator leave out?" },
];

const MAX_QUESTION = 300;

/** The question box on a matchup page. `names` says which matchup, for a chat that continues elsewhere. */
export default function AskPanel({ pair, names }: { pair: Pair; names: string }) {
  const navigate = useNavigate();
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState("");
  const [sources, setSources] = useState<AskSource[]>([]);
  const [searched, setSearched] = useState<string | undefined>();
  const [done, setDone] = useState<AskDone | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const inFlight = useRef<AbortController | null>(null);

  // A question still on its way is dropped. ResultPage keys the panel by matchup, so a new one starts clean.
  useEffect(() => () => inFlight.current?.abort(), []);

  const run = async (label: string, body: AskRequest) => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    setAsked(label);
    setAnswer("");
    setSources([]);
    setSearched(undefined);
    setDone(null);
    setFailure(null);
    try {
      await askCourt(
        body,
        {
          onMeta: (meta) => {
            setSources(meta.sources);
            setSearched(meta.searched);
          },
          onText: (text) => setAnswer((current) => current + text),
          onDone: setDone,
        },
        controller.signal,
      );
    } catch (error) {
      if (controller.signal.aborted) return;
      setAnswer("");
      setSources([]);
      setFailure(askErrorMessage(error instanceof AskError ? error.code : "internal"));
    }
    if (inFlight.current === controller) setBusy(false);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = question.trim();
    if (!text || busy) return;
    void run(text, { question: text, context: pair, clientId: loadAsk().clientId });
  };

  const continueChat = () => {
    if (!done) return;
    const id = crypto.randomUUID();
    addTurn(id, { question: asked + " (" + names + ")", answer, sources, searched, grounded: done.grounded, fallback: done.fallback });
    void navigate("/ask?c=" + id);
  };

  return (
    <section className="ask" aria-labelledby="ask-heading">
      <h2 id="ask-heading" className="ask__heading">
        Ask the Court
      </h2>

      <div className="ask__chips">
        {CHIPS.map((chip) => (
          <button key={chip.kind} type="button" className="btn btn--small" disabled={busy} onClick={() => void run(chip.label, { context: pair, suggested: chip.kind })}>
            {chip.label}
          </button>
        ))}
      </div>

      <form onSubmit={submit}>
        <label htmlFor="ask-question" className="ask__label">
          Or ask your own question about this matchup
        </label>
        <div className="ask__row">
          <input
            id="ask-question"
            className="ask__input"
            type="text"
            value={question}
            maxLength={MAX_QUESTION}
            placeholder="How sure is the simulator here?"
            onChange={(event) => setQuestion(event.target.value)}
          />
          <button type="submit" className="btn btn--primary" disabled={busy || !question.trim()}>
            Ask
          </button>
        </div>
      </form>

      <div className="ask__result" aria-live="polite">
        {busy && !answer && (
          <p className="ask__status">
            <span className="loading-dot" aria-hidden="true" /> {sources.length ? "Checking the numbers" : "Looking it up"}&hellip;
          </p>
        )}
        {failure && <p className="ask__failure">{failure}</p>}
        {answer && <AskAnswer key={asked} answer={answer} sources={sources} grounded={done?.grounded ?? true} searched={searched} />}
      </div>

      {done && (
        <p className="ask__more">
          <button type="button" className="btn btn--small" onClick={continueChat}>
            Ask a follow-up
          </button>
          {done.usage && <span className="ask__left">{usageText(done.usage)}</span>}
        </p>
      )}

      <p className="ask__disclaimer">
        {done?.fallback
          ? "Built directly from the site's data. An estimate for a matchup that never happened, not betting advice."
          : "Answers come from a language model and are checked against the site's data, but they can still be wrong. Not betting advice."}
      </p>
    </section>
  );
}
