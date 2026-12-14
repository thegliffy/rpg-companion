import { useEffect, useState, type FormEvent } from "react";
import { coerceDraft, detectExtractType, nameMismatchWarning, type BookSource, type ContentDraft } from "shared";
import * as customContentApi from "../api/customContent";
import * as libraryApi from "../api/library";
import { takeBookImport, useLibraryStatus, ViewInBookLink } from "./BookCitations";

const TYPES: { id: libraryApi.ExtractType; label: string }[] = [
  { id: "monster", label: "Monster" },
  { id: "spell", label: "Spell" },
  { id: "item", label: "Magic item" },
  { id: "feat", label: "Feat or class feature" },
];

function typeLabel(type: libraryApi.ExtractType): string {
  return TYPES.find((option) => option.id === type)?.label ?? type;
}

function withNameWarning(draft: ContentDraft, target: string): ContentDraft {
  const warning = nameMismatchWarning(target, draft.name);
  if (!warning || draft.warnings.includes(warning)) return draft;
  return { ...draft, warnings: [...draft.warnings, warning] };
}

function isModelRecord(value: unknown): value is { name?: string; data?: unknown } {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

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
  const [typeTouched, setTypeTouched] = useState(false);
  const [detectedType, setDetectedType] = useState<libraryApi.ExtractType | null>(null);
  const [targetText, setTargetText] = useState("");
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
    setHits([stashed]);
    const highlighted = stashed.snippet
      .filter((part) => part.highlight)
      .map((part) => part.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    setQuery(highlighted || stashed.title);
    const detected = detectExtractType(`${highlighted}\n${stashed.snippet.map((part) => part.text).join(" ")}`);
    if (detected) setType(detected);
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
      const found = await libraryApi.searchBooks(query);
      setHits(found);
      if (!typeTouched) {
        const blob = found.map((hit) => hit.snippet.map((part) => part.text).join(" ")).join("\n");
        const detected = detectExtractType(`${blob}\n${query}`);
        if (detected) setType(detected);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
    } finally {
      setBusy(null);
    }
  }

  function entryTarget(): string {
    const highlights = picked
      .flatMap((page) => {
        const hit = hits.find((item) => item.bookId === page.bookId && item.page === page.page);
        return hit?.snippet.filter((part) => part.highlight).map((part) => part.text) ?? [];
      })
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    if (highlights.length >= 2) return highlights.slice(0, 120);
    const typed = query.trim();
    const bookTitles = new Set(picked.map((page) => page.title.trim().toLowerCase()));
    if (typed && !bookTitles.has(typed.toLowerCase())) return typed.slice(0, 120);
    return "";
  }

  function chooseType(next: libraryApi.ExtractType) {
    setTypeTouched(true);
    setType(next);
    if (!draft) return;
    let data: unknown;
    try {
      data = JSON.parse(dataText);
    } catch {
      setDraft({ ok: false, name, data: {}, issues: ["The data is not valid JSON."], warnings: [] });
      return;
    }
    const redraft = withNameWarning(coerceDraft(next, { name, data }), targetText);
    setDraft(redraft);
    if (redraft.name) setName(redraft.name);
    if (redraft.ok) setDataText(JSON.stringify(redraft.data, null, 2));
  }

  async function extract(body: Parameters<typeof libraryApi.extractFromPages>[0]) {
    setBusy("extract");
    setError(null);
    setSaved(null);
    const target = body.target?.trim() ?? "";
    setTargetText(target);
    try {
      const result = await libraryApi.extractFromPages(body);
      const detected = result.detectedType;
      setDetectedType(detected);
      const useType = !typeTouched && detected ? detected : body.type;
      if (useType !== type) setType(useType);
      const sourcePayload = isModelRecord(result.model) ? result.model : { name: result.draft.name, data: result.draft.data };
      const nextDraft =
        useType === body.type ? result.draft : withNameWarning(coerceDraft(useType, sourcePayload), target);
      setDraft(nextDraft);
      setName(nextDraft.name);
      setDataText(JSON.stringify(nextDraft.data ?? {}, null, 2));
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
    return withNameWarning(coerceDraft(type, { name, data }), targetText);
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
  const saveReason = review && !review.ok ? (review.issues[0] ?? "This draft does not match the selected type.") : null;

  return (
    <div className="panel import-panel" data-book-import style={{ marginTop: "1rem" }}>
      <h3>Import from your books</h3>
      <p className="lede">
        Search a page, or point at a short page range. The model fills a {typeLabel(type).toLowerCase()} draft for you
        to edit. It is not saved until you click Save. The content type below is for this import and does not follow
        the form further down the page.
      </p>
      <label style={{ display: "block", margin: "0.6rem 0" }}>
        Content type{" "}
        <select data-extract-type value={type} onChange={(event) => chooseType(event.target.value as libraryApi.ExtractType)}>
          {TYPES.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {detectedType === type && <p className="lede">Detected a {typeLabel(type).toLowerCase()} from the page.</p>}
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

      <p>
        <button
          type="button"
          disabled={!status.llm || busy !== null || (picked.length === 0 && (!bookId || !pageStart))}
          onClick={() => {
            const target = entryTarget();
            if (picked.length > 0) {
              void extract({ type, pages: picked, ...(target ? { target } : {}) });
              return;
            }
            const start = Number(pageStart);
            const end = pageEnd.trim() ? Number(pageEnd) : start;
            void extract({
              type,
              bookId,
              title: selectedBook?.title,
              pageStart: start,
              pageEnd: end,
              ...(target ? { target } : {}),
            });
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
            Data (checked against the {typeLabel(type).toLowerCase()} schema)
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
          <div style={{ display: "flex", gap: "0.6rem", alignItems: "baseline", flexWrap: "wrap" }}>
            <button type="button" disabled={!review.ok || busy !== null} onClick={() => void save()}>
              {busy === "save" ? "Saving…" : "Save to custom content"}
            </button>
            {saveReason && (
              <span data-save-reason style={{ color: "var(--danger)" }}>
                Save is disabled. {saveReason}
              </span>
            )}
          </div>
          {review.suggestedType && review.suggestedType !== type && (
            <p>
              <button type="button" onClick={() => chooseType(review.suggestedType!)}>
                Check this as a {typeLabel(review.suggestedType)}
              </button>
            </p>
          )}
        </div>
      )}
      {saved && <p style={{ color: "var(--success, green)" }}>{saved}</p>}
    </div>
  );
}
