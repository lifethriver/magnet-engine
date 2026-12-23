/**
 * Browser-only helpers for reading signals. Two random ids, never a name or
 * email: one for this page load (a session), one kept in this browser (a
 * device). A browser that signed in to /admin or opened a report with
 * ?preview=1 is the owner's, and sends nothing.
 */

const VISITOR_KEY = "magnet_visitor";
const INTERNAL_KEY = "magnet_internal";

function randomId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

let ids: { session: string; visitor: string } | null = null;

export function readingIds(): { session: string; visitor: string } {
  if (ids) return ids;
  let visitor = "";
  try {
    visitor = localStorage.getItem(VISITOR_KEY) ?? "";
    if (!/^[a-f0-9]{32}$/.test(visitor)) {
      visitor = randomId();
      localStorage.setItem(VISITOR_KEY, visitor);
    }
  } catch {
    visitor = randomId();
  }
  ids = { session: randomId(), visitor };
  return ids;
}

/** Called by /admin after sign-in and by ?preview=1 links. */
export function markOwnerBrowser(): void {
  try {
    localStorage.setItem(INTERNAL_KEY, "1");
  } catch {
    // Storage blocked: this browser's visits just won't be recognised as the owner's.
  }
}

let owner: boolean | null = null;

/** True for the owner's browser. Strips ?preview=1 from the address bar so a copied link is clean. */
export function isOwnerBrowser(): boolean {
  if (owner !== null) return owner;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get("preview") === "1") {
      markOwnerBrowser();
      url.searchParams.delete("preview");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      owner = true;
      return owner;
    }
    owner = localStorage.getItem(INTERNAL_KEY) === "1";
  } catch {
    owner = false;
  }
  return owner;
}

export function postReading(apiPath: string, body: Record<string, unknown>, beacon = false): void {
  const payload = JSON.stringify(body);
  if (beacon && typeof navigator.sendBeacon === "function") {
    navigator.sendBeacon(apiPath, new Blob([payload], { type: "application/json" }));
    return;
  }
  void fetch(apiPath, { method: "POST", headers: { "content-type": "application/json" }, body: payload, keepalive: true }).catch(() => undefined);
}
