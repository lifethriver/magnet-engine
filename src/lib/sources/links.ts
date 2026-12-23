/**
 * Checks the links a reader publishes (on their profile and website) and
 * whether their website loads over https. A dead link on someone's own
 * profile is usually the most personal finding a report can make: they
 * didn't know, and a visitor who clicks it gets nothing.
 *
 * Free (plain fetch through safeFetch, public hosts only). A link counts as
 * dead only for a clear reason: the site doesn't exist, the page is gone, or
 * it doesn't answer twice. Anything that might be a site turning away robots
 * (403, 429, 999, 5xx) is never reported, because the Shortlist learned that
 * a site behind Cloudflare can refuse a server and load fine for a person.
 */
import { safeFetch, UnsafeUrlError, type SafeFetchResult } from "../safe-fetch";
import type { LinkHealth } from "./types";

/** Big platforms answer automated requests with walls or odd codes, so their links aren't checked. */
const SKIP_HOST = /(^|\.)(linkedin\.com|instagram\.com|facebook\.com|fb\.com|tiktok\.com|x\.com|twitter\.com|youtube\.com|youtu\.be|google\.com|apple\.com)$/i;
const MAX_LINKS = 8;

export type Fetcher = (url: string) => Promise<SafeFetchResult>;
const defaultFetcher: Fetcher = (url) => safeFetch(url, { timeoutMs: 8000, maxBytes: 20_000 });

type Verdict = "ok" | "unknown" | LinkHealth["dead"][number]["reason"];

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Pure: what one failed attempt means. Exported for tests. */
export function classifyError(err: unknown): "no_such_site" | "does_not_answer" | "unknown" {
  if (err instanceof UnsafeUrlError) return err.message === "dns_failed" ? "no_such_site" : "unknown";
  const code = (err as { code?: string } | null)?.code ?? "";
  const name = (err as { name?: string } | null)?.name ?? "";
  if (code === "ENOTFOUND") return "no_such_site";
  if (["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH"].includes(code) || name === "TimeoutError" || name === "AbortError") return "does_not_answer";
  return "unknown";
}

/** Pure: what one response means. Exported for tests. */
export function classifyStatus(status: number): Verdict {
  if (status === 404 || status === 410) return "page_gone";
  if (status >= 200 && status < 400) return "ok";
  return "unknown";
}

export async function checkLink(url: string, fetcher: Fetcher = defaultFetcher): Promise<Verdict> {
  let lastError: "no_such_site" | "does_not_answer" | "unknown" = "unknown";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return classifyStatus((await fetcher(url)).status);
    } catch (err) {
      lastError = classifyError(err);
      if (lastError === "no_such_site" || lastError === "unknown") return lastError;
    }
  }
  return lastError;
}

/**
 * The address that loads only without https, or null. Tries https on the
 * host and on www, then plain http. Any https answer at all (even a 403)
 * means https works.
 */
export async function insecureSite(site: string, fetcher: Fetcher = defaultFetcher): Promise<string | null> {
  const host = hostOf(/^https?:\/\//i.test(site) ? site : `https://${site}`)?.replace(/^www\./, "");
  if (!host) return null;
  for (const candidate of [`https://${host}`, `https://www.${host}`]) {
    try {
      await fetcher(candidate);
      return null;
    } catch {
      // try the next form
    }
  }
  try {
    const res = await fetcher(`http://${host}`);
    if (res.status < 400 && res.finalUrl.startsWith("http://")) return `http://${host}`;
  } catch {
    // Doesn't load at all: that's a dead link, reported by checkLink, not a security problem.
  }
  return null;
}

/** Checks up to 8 published links plus the website's https. Never throws. */
export async function checkLinkHealth(links: string[], website: string | null, fetcher: Fetcher = defaultFetcher): Promise<LinkHealth> {
  const seen = new Set<string>();
  const toCheck = links
    .map((l) => l.trim().replace(/[),.;]+$/, ""))
    .filter((l) => /^https?:\/\//i.test(l))
    .filter((l) => {
      const host = hostOf(l);
      const key = l.toLowerCase().replace(/\/$/, "");
      if (!host || SKIP_HOST.test(host) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_LINKS);
  const [verdicts, insecure] = await Promise.all([
    Promise.all(toCheck.map(async (url) => ({ url, verdict: await checkLink(url, fetcher).catch((): Verdict => "unknown") }))),
    website ? insecureSite(website, fetcher).catch(() => null) : Promise.resolve(null),
  ]);
  const dead = verdicts
    .filter((v): v is { url: string; verdict: LinkHealth["dead"][number]["reason"] } => v.verdict !== "ok" && v.verdict !== "unknown")
    .map((v) => ({ url: v.url, reason: v.verdict }));
  return { dead, insecureSite: insecure };
}

/** Plain-words facts for the writer. */
export function linkHealthFacts(health: LinkHealth): string[] {
  const why = { no_such_site: "the site doesn't exist", page_gone: "the page is gone (page not found)", does_not_answer: "the site doesn't answer" };
  const facts = health.dead.map((d) => `Broken link they publish: ${d.url} (${why[d.reason]}; a visitor who clicks it gets nothing)`);
  if (health.insecureSite) facts.push(`Website security: their website loads only without https (${health.insecureSite}), so browsers label it "Not secure" next to the address`);
  return facts;
}
