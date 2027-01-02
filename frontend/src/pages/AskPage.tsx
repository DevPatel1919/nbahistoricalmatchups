import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import AskAnswer from "../components/ask/AskAnswer";
import { AskError, askCourt, askErrorMessage, askUsage, type AskDone, type AskMeta, type AskUsage } from "../lib/askApi";
import { addTurn, chatDay, deleteAllChats, deleteChat, historyFor, loadAsk, usageText } from "../lib/askChats";

const STARTERS = [
  "Why does the simulator favour the '17 Warriors over the '96 Bulls?",
  "Who had the most assists in 2005?",
  "Which teams won 60 games with a slow pace?",
  "How does the simulator work?",
];
const MAX_QUESTION = 300;
const ALL = "all";

type Pending = { chatId: string; question: string; checking: boolean };
type Failure = { chatId: string; text: string };

/** /ask: Ask the Court as a chat (F13 Session 8). The open chat is in the address, as ?c=. */
export default function AskPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [store, setStore] = useState(loadAsk);
  const [usage, setUsage] = useState<AskUsage | null>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [listOpen, setListOpen] = useState(false);
  /** The delete button waiting for its second press: a chat's id, or ALL. */
  const [confirming, setConfirming] = useState<string | null>(null);
  const inFlight = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  const activeId = params.get("c");
  const active = store.chats.find((c) => c.id === activeId);
  const turns = active?.turns ?? [];
  const waiting = pending !== null && pending.chatId === activeId ? pending : null;
  const failed = failure !== null && failure.chatId === activeId ? failure : null;
  const spent = usage?.remaining === 0;
  const empty = !turns.length && !waiting && !failed;

  useEffect(() => {
    document.title = "Ask the Court | Court of All Time";
    void askUsage(loadAsk().clientId).then(setUsage);
  }, []);

  // Another tab may have added or deleted chats.
  useEffect(() => {
    const reload = () => setStore(loadAsk());
    window.addEventListener("storage", reload);
    return () => window.removeEventListener("storage", reload);
  }, []);

  // Follow the conversation down, but leave the start screen where it is.
  useEffect(() => {
    if (!empty) end.current?.scrollIntoView({ block: "end" });
  }, [activeId, turns.length, waiting, failed, empty]);

  const ask = async (text: string) => {
    if (!text || pending || spent) return;
    const chatId = active?.id ?? crypto.randomUUID();
    const controller = new AbortController();
    inFlight.current = controller;
    setPending({ chatId, question: text, checking: false });
    setFailure(null);
    setDraft("");
    if (chatId !== activeId) void navigate("/ask?c=" + chatId);

    let meta: AskMeta | null = null;
    let answer = "";
    let done: AskDone | null = null;
    try {
      await askCourt(
        { question: text, history: historyFor(turns), clientId: store.clientId },
        {
          onMeta: (value) => {
            meta = value;
            setPending({ chatId, question: text, checking: true });
          },
          onText: (value) => (answer += value),
          onDone: (value) => (done = value),
        },
        controller.signal,
      );
      // Assigned in the handlers above, which TypeScript can't see.
      const { asked, searched, sources } = meta as unknown as AskMeta;
      const { grounded, fallback, usage: left } = done as unknown as AskDone;
      // Saved even if the visitor has moved to another chat or page: the question is already used.
      setStore(addTurn(chatId, { question: text, asked, searched, answer, sources, grounded, fallback }));
      if (left) setUsage(left);
    } catch (error) {
      if (controller.signal.aborted) return;
      const code = error instanceof AskError ? error.code : "internal";
      setFailure({ chatId, text: askErrorMessage(code) });
      setDraft((current) => current || text);
      if (code === "ask_daily_limit") void askUsage(store.clientId).then(setUsage);
    }
    setPending(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void ask(draft.trim());
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void ask(draft.trim());
  };

  const open = (id: string | null) => {
    setListOpen(false);
    setConfirming(null);
    void navigate(id ? "/ask?c=" + id : "/ask");
    if (!id) input.current?.focus();
  };

  const remove = (id: string) => {
    if (confirming !== id) {
      setConfirming(id);
      return;
    }
    setConfirming(null);
    // An answer on its way would bring the chat back.
    if (pending && (id === ALL || pending.chatId === id)) {
      inFlight.current?.abort();
      setPending(null);
    }
    setStore(id === ALL ? deleteAllChats() : deleteChat(id));
    if (id === ALL || id === activeId) void navigate("/ask", { replace: true });
  };

  return (
    <div className="chat">
      <aside className={"chat__side" + (listOpen ? " chat__side--open" : "")} aria-label="Your chats">
        <div className="chat__side-bar">
          <button type="button" className="btn btn--small" onClick={() => open(null)}>
            New chat
          </button>
          <button type="button" className="btn btn--small chat__toggle" aria-expanded={listOpen} aria-controls="chat-list" onClick={() => setListOpen(!listOpen)}>
            Past chats ({store.chats.length})
          </button>
        </div>
        <div id="chat-list" className="chat__list">
          {store.chats.length === 0 && <p className="ask__note">Your chats will be listed here.</p>}
          <ul>
            {store.chats.map((chat) => (
              <li key={chat.id} className="chat__item">
                <button type="button" className="chat__open" aria-current={chat.id === activeId ? "true" : undefined} onClick={() => open(chat.id)}>
                  <span className="chat__title">{chat.turns[0].question}</span>
                  <span className="chat__day">{chatDay(chat.updatedAt)}</span>
                </button>
                <button type="button" className="chat__delete" aria-label={(confirming === chat.id ? "Really delete: " : "Delete: ") + chat.turns[0].question} onClick={() => remove(chat.id)}>
                  {confirming === chat.id ? "Delete?" : "×"}
                </button>
              </li>
            ))}
          </ul>
          {store.chats.length > 0 && (
            <button type="button" className="chat__clear" onClick={() => remove(ALL)}>
              {confirming === ALL ? "Really delete every chat?" : "Delete all chats"}
            </button>
          )}
          <p className="chat__where">Chats are saved in this browser only.</p>
        </div>
      </aside>

      <section className="chat__main" aria-labelledby="ask-heading">
        <h1 id="ask-heading" className={empty ? "chat__heading" : "chat__heading chat__heading--small"}>
          Ask the Court
        </h1>

        {empty && (
          <div className="chat__start">
            <p className="ask__intro">
              Ask about any NBA team or player&apos;s season since 1985&ndash;86, or how the simulator works. You can follow up on any answer.
            </p>
            <div className="chat__starters">
              {STARTERS.map((text) => (
                <button key={text} type="button" className="chat__starter" disabled={pending !== null || spent} onClick={() => void ask(text)}>
                  {text}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="chat__log" role="log" aria-label="Conversation">
          {turns.map((turn, i) => (
            <div key={activeId + ":" + i} className="chat__turn">
              <p className="chat__question">{turn.question}</p>
              <div className="chat__answer">
                {turn.asked && turn.asked.toLowerCase() !== turn.question.toLowerCase() && <p className="chat__asked">Read as: {turn.asked}</p>}
                <AskAnswer answer={turn.answer} sources={turn.sources} grounded={turn.grounded} searched={turn.searched} />
              </div>
            </div>
          ))}
          {waiting && (
            <div className="chat__turn">
              <p className="chat__question">{waiting.question}</p>
              <p className="ask__status">
                <span className="loading-dot" aria-hidden="true" /> {waiting.checking ? "Checking the numbers" : "Looking it up"}&hellip;
              </p>
            </div>
          )}
          {failed && <p className="ask__failure">{failed.text}</p>}
        </div>

        <form className="chat__form" onSubmit={submit}>
          <div className="chat__row">
            <textarea
              ref={input}
              className="ask__input chat__input"
              aria-label="Your question"
              rows={1}
              value={draft}
              maxLength={MAX_QUESTION}
              disabled={spent}
              placeholder={turns.length ? "Ask a follow-up" : "Ask a question"}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
            />
            <button type="submit" className="btn btn--primary" disabled={pending !== null || spent || !draft.trim()}>
              Ask
            </button>
          </div>
          <p className="chat__foot">
            {usage && <strong>{usageText(usage).replace(/\.?$/, ".")}</strong>}{" "}
            {spent ? (
              <>
                The suggested questions on <Link to="/matchup">a matchup page</Link> still work.
              </>
            ) : (
              "Answers are checked against the site's data but can be wrong. Not betting advice."
            )}
          </p>
        </form>
        <div ref={end} className="chat__end" />
      </section>
    </div>
  );
}
