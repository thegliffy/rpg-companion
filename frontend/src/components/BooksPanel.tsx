import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { AskSource, BookHit } from "../api/library";
import * as libraryApi from "../api/library";
import { modalDialog, modalOverlay } from "../styles";
import { stashBookImport, useLibraryStatus } from "./BookCitations";

export function BooksPanel({
  initialQuery = "",
  onImport,
  embedded = false,
}: {
  initialQuery?: string;
  /** DM/admin only. Stashes the page and the parent navigates to custom content. */
  onImport?: () => void;
  embedded?: boolean;
}) {
  const status = useLibraryStatus();
  const [query, setQuery] = useState(initialQuery);
  const [hits, setHits] = useState<BookHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState(initialQuery);
  const [statusLine, setStatusLine] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const [sources, setSources] = useState<AskSource[]>([]);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (initialQuery.trim().length >= 2) {
      setQuery(initialQuery);
      setQuestion(initialQuery);
      void runSearch(initialQuery);
    }
    // The dialog opens with a fixed name; don't re-search if the parent re-renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function runSearch(text: string) {
    const q = text.trim();
    if (q.length < 2) return;
    setSearching(true);
    setError(null);
    try {
      setHits(await libraryApi.searchBooks(q));
    } catch (err) {
      setHits([]);
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setSearching(false);
    }
  }

  async function onSearch(event: FormEvent) {
    event.preventDefault();
    await runSearch(query);
  }

  async function onAsk(event: FormEvent) {
    event.preventDefault();
    const q = question.trim();
    if (q.length < 2 || !status?.llm) return;
    setAsking(true);
    setError(null);
    setAnswer("");
    setSources([]);
    setStatusLine("Starting…");
    try {
      await libraryApi.askBooks(q, (ev) => {
        if (ev.type === "status") setStatusLine(ev.message);
        if (ev.type === "token") {
          setStatusLine(null);
          setAnswer((prev) => prev + ev.text);
        }
        if (ev.type === "sources") setSources(ev.sources);
        if (ev.type === "error") setError(ev.message);
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The question failed.");
    } finally {
      setAsking(false);
      setStatusLine(null);
    }
  }

  if (!status) return null;
  if (!status.grimoire) {
    if (embedded) return null;
    return (
      <p className="lede">
        Book search is off until an admin saves a Grimoire server under Admin → Settings.
      </p>
    );
  }

  return (
    <div>
      <form onSubmit={onSearch} style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "end" }}>
        <label style={{ flex: "1 1 16rem" }}>
          Search your books
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="fireball, grappled, goblin" />
        </label>
        <button type="submit" disabled={searching || query.trim().length < 2}>
          {searching ? "Searching…" : "Search"}
        </button>
      </form>

      {error && <p style={{ color: "var(--danger)" }}>{error}</p>}

      {hits && hits.length === 0 && !searching && <p>No pages matched.</p>}
      {hits && hits.length > 0 && (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {hits.map((hit) => (
            <li key={`${hit.bookId}-${hit.page}`} style={{ padding: "0.45rem 0", borderBottom: "1px solid var(--border-faint)" }}>
              <div style={{ display: "flex", gap: "0.6rem", justifyContent: "space-between", flexWrap: "wrap" }}>
                <strong>
                  {hit.title}
                  {hit.gameSystem ? <span style={{ fontWeight: "normal", color: "var(--text-muted)" }}> · {hit.gameSystem}</span> : null}
                </strong>
                <span>
                  <a href={hit.url} target="_blank" rel="noreferrer">
                    p. {hit.page}
                  </a>
                  {onImport && (
                    <>
                      {" "}
                      <button
                        type="button"
                        onClick={() => {
                          stashBookImport(hit);
                          onImport();
                        }}
                      >
                        Import
                      </button>
                    </>
                  )}
                </span>
              </div>
              <p style={{ margin: "0.2rem 0 0" }}>
                {hit.snippet.map((part, index) =>
                  part.highlight ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>,
                )}
              </p>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={onAsk} style={{ marginTop: "0.8rem" }}>
        <label style={{ display: "block" }}>
          Ask your books
          <textarea
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            rows={2}
            style={{ width: "100%" }}
            disabled={!status.llm || asking}
            placeholder={status.llm ? "How does grappling work?" : "Set a model in Admin settings to ask questions."}
          />
        </label>
        <button type="submit" disabled={!status.llm || asking || question.trim().length < 2}>
          {asking ? "Reading…" : "Ask"}
        </button>
        <p className="lede" style={{ marginTop: "0.35rem" }}>
          Answers use at most 3 pages, shortened for a small context window, and cite the page each claim came from.
          If those pages don't say, the answer says so.
        </p>
      </form>
      {statusLine && <p>{statusLine}</p>}
      {answer && (
        <div>
          <AnswerText text={answer} sources={sources} />
          {sources.length > 0 && (
            <ul>
              {sources.map((source) => (
                <li key={source.n}>
                  [{source.n}]{" "}
                  <a href={source.url} target="_blank" rel="noreferrer">
                    {source.title}, p. {source.page}
                  </a>
                  {source.hint ? <span style={{ color: "var(--text-muted)" }}> — {source.hint}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function AnswerText({ text, sources }: { text: string; sources: AskSource[] }) {
  const parts = text.split(/(\[\d+\])/g);
  return (
    <p style={{ whiteSpace: "pre-wrap" }}>
      {parts.map((part, index) => {
        const match = part.match(/^\[(\d+)\]$/);
        if (!match) return <span key={index}>{part}</span>;
        const source = sources.find((item) => item.n === Number(match[1]));
        if (!source) return <span key={index}>{part}</span>;
        return (
          <a key={index} href={source.url} target="_blank" rel="noreferrer">
            {part}
          </a>
        );
      })}
    </p>
  );
}

export function BooksDialog({ query, onClose }: { query: string; onClose: () => void }) {
  return createPortal(
    <div style={{ ...modalOverlay, zIndex: 1400 }} onClick={onClose} role="presentation">
      <div
        style={{ ...modalDialog, width: "min(720px, 94vw)" }}
        role="dialog"
        aria-label={`Books matching ${query}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
          <h2 style={{ margin: 0 }}>In my books</h2>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
        <BooksPanel initialQuery={query} embedded />
      </div>
    </div>,
    document.body,
  );
}
