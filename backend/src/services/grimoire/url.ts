/** Normalizes a user-supplied Grimoire base URL.
 *
 * Grimoire is self-hosted, often on a LAN name such as grimoire.local, so private and local
 * hosts are allowed. The checks here are about shape and a few hosts that must never be used
 * as a proxy target (cloud metadata). The API key is never accepted inside the URL. */

export class GrimoireUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GrimoireUrlError";
  }
}

const BLOCKED_HOSTS = new Set([
  "metadata.google.internal",
  "metadata.google.com",
  "169.254.169.254",
  "169.254.170.2",
  "fd00:ec2::254",
]);

export function normalizeGrimoireBaseUrl(input: string): string {
  const trimmed = input.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new GrimoireUrlError("Enter a full URL, including http:// or https://.");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new GrimoireUrlError("Only http and https URLs are allowed.");
  }
  if (url.username || url.password) {
    throw new GrimoireUrlError("Put the API key in the key field, not in the URL.");
  }
  if (url.search || url.hash) {
    throw new GrimoireUrlError("The server URL can't include a query string or fragment.");
  }

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) throw new GrimoireUrlError("The URL is missing a host.");
  if (BLOCKED_HOSTS.has(host)) throw new GrimoireUrlError("That host isn't allowed.");
  // WHATWG URL parsing collapses ".." before we can see it, so check the raw text too.
  if (/(^|\/)\.\.(\/|$)/.test(trimmed) || /(^|\/)\.(\/|$)/.test(url.pathname)) {
    throw new GrimoireUrlError("The URL path can't include . or .. segments.");
  }

  const path = url.pathname.replace(/\/+$/, "");
  return `${url.protocol}//${url.host}${path === "/" ? "" : path}`;
}

/** Schema ids and content-type names go in the URL path, so they stay a tight token. */
export function assertPathToken(value: string, label: string): string {
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/.test(trimmed)) {
    throw new GrimoireUrlError(`${label} contains unsupported characters.`);
  }
  return trimmed;
}

/** Entry ids are sent as a query list. Slashes and commas would break that list or the path. */
export function assertEntryId(value: string): string {
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(trimmed) || trimmed.includes("..")) {
    throw new GrimoireUrlError(`Entry id "${trimmed.slice(0, 40)}" contains unsupported characters.`);
  }
  return trimmed;
}
