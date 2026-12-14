import { useEffect, useState, type FormEvent } from "react";
import { coerceDraft, type BookSource, type ContentDraft } from "shared";
import * as customContentApi from "../api/customContent";
import * as libraryApi from "../api/library";
import { takeBookImport, useLibraryStatus, ViewInBookLink } from "./BookCitations";

const TYPES: { id: libraryApi.ExtractType; label: string }[] = [
  { id: "monster", label: "Monster" },
  { id: "spell", label: "Spell" },
  { id: "item", label: "Magic item" },
  { id: "feat", label: "Feat or class feature" },
];

interface PickedPage {
  bookId: string;
  title: string;
  page: number;
}

export function BookImportPanel({ onImported }: { onImported: () => void }) {
  const status = useLibraryStatus();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<libraryApi.BookHit[]>([]);
  const [picked, setPicked] = useState<PickedPage[]>([]);
  const [books, setBooks] = useState<libraryApi.LibraryBook[]>([]);
  const [bookId, setBookId] = useState("");
  const [pageStart, setPageStart] = useState("");
  const [pageEnd, setPageEnd] = useState("");
  const [type, setType] = useState<libraryApi.ExtractType>("monster");
  const [busy, setBusy] = useState<"search" | "extract" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<ContentDraft | null>(null);
  const [dataText, setDataText] = useState("");
  const [name, setName] = useState("");
  const [source, setSource] = useState<BookSource | null>(null);
  const [excerpts, setExcerpts] = useState<libraryApi.ExtractResult["pages"]>([]);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    const stashed = takeBookImport();
    if (!stashed) return;
    setPicked([{ bookId: stashed.bookId, title: stashed.title, page: stashed.page }]);
    setQuery(stashed.title);
  }, []);

  useEffect(() => {
    if (!status?.grimoire) return;
    libraryApi.listBooks().then(setBooks).catch(() => setBooks([]));
  }, [status?.grimoire]);

  if (!status) return null;
  if (!status.grimoire) {
    return (
      <div className="panel import-panel" style={{ marginTop: "1rem" }}>
        <h3>Import from your books</h3>
        <p className="lede">Off until an admin saves a Grimoire server under Admin → Settings.</p>
      </div>
    );
  }

  function toggle(hit: libraryApi.BookHit) {
    setPicked((current) => {
      const exists = current.some((page) => page.bookId === hit.bookId && page.page === hit.page);
      if (exists) return current.filter((page) => !(page.bookId === hit.bookId && page.page === hit.page));
      if (current.length >= 3) return current;
      return [...current, { bookId: hit.bookId, title: hit.title, page: hit.page }];
    });
  }

  async function onSearch(event: FormEvent) {
    event.preventDefault();
    setBusy("search");
    setError(null);
    try {
      setHits(await libraryApi.searchBooks(query));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setBusy(null);
    }
  }

  async function extract(body: Parameters<typeof libraryApi.extractFromPages>[0]) {
    setBusy("extract");
    setError(null);
    setSaved(null);
    try {
      const result = await libraryApi.extractFromPages(body);
      setDraft(result.draft);
      setName(result.draft.name);
      setDataText(JSON.stringify(result.draft.data, null, 2));
      setSource(result.bookSource);
      setExcerpts(result.pages);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The model could not read those pages.");
    } finally {
      setBusy(null);
    }
  }

  function reviewed(): ContentDraft | null {
    if (!draft) return null;
    let data: unknown;
    try {
      data = JSON.parse(dataText);
    } catch {
      return { ok: false, name, data: {}, issues: ["The data is not valid JSON."], warnings: [] };
    }
    return coerceDraft(type, { name, data });
  }

  const review = draft ? reviewed() : null;

  async function save() {
    const next = reviewed();
    if (!next?.ok || !source) return;
    setBusy("save");
    setError(null);
    try {
      await customContentApi.createCustomContent(type, "dnd5e", next.name, next.data, source);
      setSaved(`Saved “${next.name}” as pending custom content. Nothing was written until this click.`);
      setDraft(null);
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(null);
    }
  }

  const selectedBook = books.find((book) => book.id === bookId);

  return (
    <div className="panel import-panel" data-book-import style={{ marginTop: "1rem" }}>
      <h3>Import from your books</h3>
      <p className="lede">
        Search a page, or point at a short page range. The model fills a {type} draft for you to edit. It is not saved
        until you click Save.
      </p>
      {!status.llm && <p>Set a model in Admin settings before extracting. Search still works.</p>}

      <form onSubmit={onSearch} style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "end" }}>
        <label style={{ flex: "1 1 16rem" }}>
          Find a page
          <input value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <button type="submit" disabled={busy !== null || query.trim().length < 2}>
          {busy === "search" ? "Searching…" : "Search"}
        </button>
      </form>
      {hits.length > 0 && (
        <ul style={{ listStyle: "none", padding: 0 }}>
          {hits.map((hit) => {
            const checked = picked.some((page) => page.bookId === hit.bookId && page.page === hit.page);
            return (
              <li key={`${hit.bookId}-${hit.page}`}>
                <label>
                  <input type="checkbox" checked={checked} onChange={() => toggle(hit)} /> {hit.title}, p. {hit.page}
                </label>{" "}
                <a href={hit.url} target="_blank" rel="noreferrer">
                  Open
                </a>
              </li>
            );
          })}
        </ul>
      )}
      {picked.length > 0 && (
        <p>
          Selected: {picked.map((page) => `${page.title} p. ${page.page}`).join("; ")}{" "}
          <button type="button" onClick={() => setPicked([])}>
            Clear
          </button>
        </p>
      )}

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "end", marginTop: "0.6rem" }}>
        <label>
          Book
          <select value={bookId} onChange={(event) => setBookId(event.target.value)}>
            <option value="">Pick a book…</option>
            {books.map((book) => (
              <option key={book.id} value={book.id}>
                {book.title}
                {book.pageCount ? ` (${book.pageCount} pp.)` : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          Page
          <input value={pageStart} onChange={(event) => setPageStart(event.target.value)} inputMode="numeric" style={{ width: "5rem" }} />
        </label>
        <label>
          Through
          <input value={pageEnd} onChange={(event) => setPageEnd(event.target.value)} inputMode="numeric" style={{ width: "5rem" }} />
        </label>
      </div>

      <label style={{ display: "block", marginTop: "0.6rem" }}>
        Extract as{" "}
        <select value={type} onChange={(event) => setType(event.target.value as libraryApi.ExtractType)}>
          {TYPES.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <p>
        <button
          type="button"
          disabled={!status.llm || busy !== null || (picked.length === 0 && (!bookId || !pageStart))}
          onClick={() => {
            if (picked.length > 0) {
              void extract({ type, pages: picked });
              return;
            }
            const start = Number(pageStart);
            const end = pageEnd.trim() ? Number(pageEnd) : start;
            void extract({ type, bookId, title: selectedBook?.title, pageStart: start, pageEnd: end });
          }}
        >
          {busy === "extract" ? "Reading pages…" : "Extract"}
        </button>
      </p>
      {busy === "extract" && <p className="lede">Local models are slow. This can take a minute and then stops if it runs too long.</p>}
      {error && <p style={{ color: "var(--danger)" }}>{error}</p>}

      {draft && review && source && (
        <div style={{ marginTop: "0.8rem" }}>
          <h4>Review before saving</h4>
          <ViewInBookLink source={source} />
          {review.warnings.map((warning) => (
            <p key={warning} className="lede">
              {warning}
            </p>
          ))}
          {review.issues.map((issue) => (
            <p key={issue} style={{ color: "var(--danger)" }}>
              {issue}
            </p>
          ))}
          <label style={{ display: "block" }}>
            Name
            <input value={name} onChange={(event) => setName(event.target.value)} style={{ width: "100%" }} />
          </label>
          <label style={{ display: "block", marginTop: "0.4rem" }}>
            Data (checked against the {type} schema; unknown fields are dropped)
            <textarea value={dataText} onChange={(event) => setDataText(event.target.value)} rows={14} style={{ width: "100%", fontFamily: "monospace" }} />
          </label>
          {excerpts.some((page) => page.text) && (
            <details>
              <summary>Page text the model saw</summary>
              {excerpts.map((page) => (
                <p key={`${page.bookId}-${page.page}`}>
                  <a href={page.url} target="_blank" rel="noreferrer">
                    {page.title}, p. {page.page}
                  </a>
                  <br />
                  {page.hint ? (
                    <>
                      <span style={{ color: "var(--text-muted)" }}>{page.hint}</span>
                      <br />
                    </>
                  ) : null}
                  <span style={{ whiteSpace: "pre-wrap" }}>{page.text || "(no text)"}</span>
                </p>
              ))}
            </details>
          )}
          <button type="button" disabled={!review.ok || busy !== null} onClick={() => void save()}>
            {busy === "save" ? "Saving…" : "Save to custom content"}
          </button>
        </div>
      )}
      {saved && <p style={{ color: "var(--success, green)" }}>{saved}</p>}
    </div>
  );
}
