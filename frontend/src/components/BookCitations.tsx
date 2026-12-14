import { useEffect, useState } from "react";
import { rewriteReaderUrl, type BookSource } from "shared";
import * as libraryApi from "../api/library";
import { BooksDialog } from "./BooksPanel";

const STASH_KEY = "rpgc.bookImport";

let cached: { at: number; value: libraryApi.LibraryStatus } | null = null;
let inflight: Promise<libraryApi.LibraryStatus> | null = null;

export function loadLibraryStatus(): Promise<libraryApi.LibraryStatus> {
  // A configured library can be cached. An unconfigured one is rechecked often so saving
  // Grimoire in Admin and coming back shows the tools without a full reload.
  const maxAge = cached?.value.grimoire ? 30_000 : 3_000;
  if (cached && Date.now() - cached.at < maxAge) return Promise.resolve(cached.value);
  inflight ??= libraryApi
    .libraryStatus()
    .then((value) => {
      cached = { at: Date.now(), value };
      return value;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function useLibraryStatus(): libraryApi.LibraryStatus | null {
  const maxAge = cached?.value.grimoire ? 30_000 : 3_000;
  const fresh = cached && Date.now() - cached.at < maxAge ? cached.value : null;
  const [status, setStatus] = useState<libraryApi.LibraryStatus | null>(fresh);
  useEffect(() => {
    let cancel = false;
    loadLibraryStatus()
      .then((value) => {
        if (!cancel) setStatus(value);
      })
      .catch(() => {
        if (!cancel) setStatus({ grimoire: false, llm: false, readerBaseUrl: "" });
      });
    return () => {
      cancel = true;
    };
  }, []);
  return status;
}

export function ViewInBookLink({ source }: { source?: BookSource | null }) {
  const status = useLibraryStatus();
  if (!source?.url) return null;
  const pages = source.pageEnd && source.pageEnd !== source.page ? `pp. ${source.page}–${source.pageEnd}` : `p. ${source.page}`;
  const href = status?.readerBaseUrl ? rewriteReaderUrl(source.url, status.readerBaseUrl) : source.url;
  return (
    <a href={href} target="_blank" rel="noreferrer">
      View in book ({source.bookTitle}, {pages})
    </a>
  );
}

/** Opens a search for this name. Hidden until a Grimoire server is configured. */
export function LookUpInBooks({ query }: { query: string }) {
  const status = useLibraryStatus();
  const [open, setOpen] = useState(false);
  const name = query.trim();
  if (!status?.grimoire || !name) return null;
  return (
    <>
      <button
        type="button"
        className="btn"
        style={{ fontSize: "0.75rem", padding: "0 0.4rem" }}
        title={`Look up “${name}” in your books`}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(true);
        }}
      >
        In my books
      </button>
      {open && <BooksDialog query={name} onClose={() => setOpen(false)} />}
    </>
  );
}

export function stashBookImport(hit: libraryApi.BookHit) {
  sessionStorage.setItem(STASH_KEY, JSON.stringify(hit));
}

export function takeBookImport(): libraryApi.BookHit | null {
  const raw = sessionStorage.getItem(STASH_KEY);
  if (!raw) return null;
  sessionStorage.removeItem(STASH_KEY);
  try {
    const parsed = JSON.parse(raw) as libraryApi.BookHit;
    if (!parsed?.bookId || typeof parsed.page !== "number") return null;
    return parsed;
  } catch {
    return null;
  }
}
