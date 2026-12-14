import type { GrimoireClient } from "../grimoire/client.js";
import { booksFromList, type LibraryBook } from "../grimoire/pages.js";
import { searchLibrary as searchRanked, type SearchScope } from "./retrieve.js";

export async function searchLibrary(
  client: GrimoireClient,
  baseUrl: string,
  queries: string[],
  limit: number,
  scope?: SearchScope,
) {
  return searchRanked(client, baseUrl, queries, limit, scope);
}

export async function listLibraryBooks(client: GrimoireClient): Promise<LibraryBook[]> {
  return booksFromList(await client.listBooks());
}
