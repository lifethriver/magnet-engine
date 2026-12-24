/**
 * What someone sees when they search Google for the reader's business. One
 * Apify actor, apify~google-search-scraper, on the same token as the LinkedIn
 * actors. Ported from the Shortlist Report (December 2026). Input and output
 * field names are from the actor's published schema (build 0.0.502, read
 * 2026-12-09): input { queries, maxPagesPerQuery, countryCode (lowercase),
 * languageCode, saveHtmlToKeyValueStore }; one output item per results page
 * with organicResults[{ title, url, description, position }] and an optional
 * aiOverview { content }.
 *
 * Cost: one results page, under 1 cent. A run can take close to a minute, and
 * a failed or slow search never fails the report: it's simply left out.
 *
 * Off by default. Turn it on with `google: { enabled: true }` in the settings.
 */
import { runActor } from "./apify";
import type { GoogleRead, SearchResult } from "./types";

const ACTOR = "apify~google-search-scraper";

/** Words that say nothing about which business it is. */
const GENERIC = new Set([
  "the", "and", "of", "for", "group", "inc", "llc", "ltd", "limited", "llp", "plc", "pc", "pllc", "pa", "gmbh", "co", "corp", "corporation", "company",
  "partners", "partner", "associates", "consulting", "consultants", "advisors", "advisory", "services", "solutions", "international", "global",
  "holdings", "capital", "management", "business", "center", "centre", "clinic", "practice", "medical", "dental", "health", "care",
]);

/** Sites that list many businesses: a result here is a listing about them, never their own website. */
const DIRECTORY = /(^|\.)(wikipedia\.org|crunchbase\.com|zoominfo\.com|rocketreach\.co|dnb\.com|bloomberg\.com|glassdoor\.[a-z.]+|indeed\.com|yelp\.[a-z.]+|bbb\.org|healthgrades\.com|vitals\.com|webmd\.com|zocdoc\.com|ratemds\.com|realself\.com|npiregistry\.cms\.hhs\.gov|npidb\.org|doximity\.com|yellowpages\.[a-z.]+|mapquest\.com|google\.com|bing\.com|medium\.com|substack\.com|[a-z-]+\.gov)$/;
const SOCIAL = /(^|\.)(facebook\.com|instagram\.com|twitter\.com|x\.com|tiktok\.com|linkedin\.com|youtube\.com|youtu\.be)$/;

export function nameTokens(name: string): string[] {
  return norm(name)
    .split(" ")
    .filter((t) => t.length > 1 && !GENERIC.has(t));
}

function norm(text: string): string {
  return text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

function hostOf(url: string): string {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

type Loose = Record<string, unknown>;

/** Path words that are part of a social site's own layout, never somebody's handle. */
const LAYOUT = new Set(["in", "company", "school", "showcase", "pages", "pg", "people", "channel", "c", "user", "p", "reel", "reels", "watch", "shorts", "groups", "events", "profile.php", "hashtag", "explore", "stories", "posts", "videos", "status", "share", "home", "search"]);

const squash = (text: string) => norm(text).replace(/ /g, "");

/** Pure: the handle a social address belongs to ("facebook.com/brightlaneaestheticsriverton/posts/1" -> "brightlaneaestheticsriverton"), else null. Exported for tests. */
export function socialHandle(url: string): string | null {
  const host = hostOf(url);
  if (!SOCIAL.test(host)) return null;
  let path: string;
  try {
    path = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).pathname;
  } catch {
    return null;
  }
  for (const raw of path.split("/")) {
    let segment = raw;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      // Keep the raw segment.
    }
    segment = segment.replace(/^@/, "").toLowerCase();
    if (!segment || LAYOUT.has(segment)) continue;
    const handle = squash(segment);
    return handle.length >= 3 ? handle : null;
  }
  return null;
}

/**
 * Pure: names that certainly belong to them, squashed to letters and digits:
 * their website's address ("brightlaneaesthetics" for brightlaneaesthetics.com), their
 * LinkedIn handle, and the handle of every channel they link to. A social
 * result under one of these handles is theirs even when its title doesn't
 * spell the business name ("Bright Lane (@brightlaneaestheticsriverton)").
 */
export function ownHandles(input: { ownSite: string | null; linkedinUrl: string | null; channels?: string[] }): string[] {
  const keys = new Set<string>();
  const site = input.ownSite ? hostOf(input.ownSite) : "";
  if (site && !DIRECTORY.test(site) && !SOCIAL.test(site)) keys.add(site.split(".").slice(0, -1).join("").replace(/[^a-z0-9]/g, ""));
  const slug = input.linkedinUrl?.match(/\/in\/([^/?#]+)/i)?.[1];
  if (slug) keys.add(squash(slug));
  for (const channel of input.channels ?? []) {
    const handle = socialHandle(channel);
    if (handle) keys.add(handle);
  }
  // Short handles ("abc") match too much to trust.
  return [...keys].filter((key) => key.length >= 6);
}

/** True when a handle is one of theirs, or one of theirs with a place or word added ("brightlaneaesthetics" + "riverton"). */
function handleIsTheirs(handle: string, keys: string[]): boolean {
  return keys.some((key) => handle === key || (key.length >= 8 && handle.startsWith(key)));
}

/**
 * Pure: one results page → the read. `business` is the searched name, `person`
 * the reader's own name, `ownSite` the website the build read (results there
 * count as theirs). Exported for tests.
 *
 * Matching is strict on purpose. In the Shortlist, loose matching counted a
 * winery as a firm with the same surname and an architecture studio as a CFO
 * practice that shared one word. So the business counts only when its whole
 * name appears in order, a web address must spell the whole name, and a
 * person needs both first and last name.
 */
export function summarizeSerp(page: Loose, ctx: { query: string; business: string | null; person: string | null; linkedinUrl: string | null; ownSite: string | null; channels?: string[]; now: Date }): GoogleRead {
  const businessTokens = ctx.business ? nameTokens(ctx.business) : [];
  const businessPhrase = ctx.business ? norm(ctx.business).replace(/^the /, "") : "";
  const personTokens = ctx.person ? nameTokens(ctx.person.replace(/^dr\.?\s+/i, "")) : [];
  const slug = ctx.linkedinUrl?.match(/\/in\/([^/?#]+)/i)?.[1]?.toLowerCase() ?? null;
  const site = ctx.ownSite ? hostOf(ctx.ownSite) : "";
  const siteCounts = Boolean(site) && !DIRECTORY.test(site) && !SOCIAL.test(site);

  const keys = ownHandles({ ownSite: ctx.ownSite, linkedinUrl: ctx.linkedinUrl, channels: ctx.channels });
  // The leading words of the searched name that spell one of their handles: a search for
  // "Bright Lane Aesthetics Riverton" also credits a page titled just "Bright Lane Aesthetics".
  const words = businessPhrase.split(" ").filter(Boolean);
  let corePhrase = "";
  for (let n = 1; n < words.length && !corePhrase; n++) {
    const prefix = words.slice(0, n).join(" ");
    if (keys.includes(prefix.replace(/ /g, ""))) corePhrase = prefix;
  }
  const phrases = [businessPhrase, corePhrase].filter((phrase) => phrase.length > 3);
  const namesBusiness = (text: string) => businessTokens.length > 0 && phrases.some((phrase) => ` ${norm(text)} `.includes(` ${phrase} `));
  // On a social site, the account it sits under, plus any "@handle" its title or snippet names.
  const onOwnSocial = (url: string, host: string, text: string) => {
    if (!SOCIAL.test(host) || keys.length === 0) return false;
    const handles = [socialHandle(url), ...[...text.matchAll(/@([a-z0-9._]{3,40})/gi)].map((m) => squash(m[1]))].filter((h): h is string => Boolean(h));
    return handles.some((handle) => handleIsTheirs(handle, keys));
  };
  const ownHost = (host: string) => {
    if (businessTokens.length === 0 || DIRECTORY.test(host) || SOCIAL.test(host)) return false;
    const squashed = host.split(".").slice(0, -1).join("").replace(/[^a-z0-9]/g, "");
    return (businessTokens.length > 1 && squashed === businessTokens.join("")) || squashed === businessPhrase.replace(/ /g, "");
  };
  const namesPerson = (text: string) => personTokens.length >= 2 && personTokens.every((t) => new Set(norm(text).split(" ")).has(t));

  const organic = Array.isArray(page.organicResults) ? (page.organicResults as Loose[]) : [];
  const results: SearchResult[] = [];
  for (const r of organic) {
    const url = typeof r.url === "string" ? r.url : "";
    const host = hostOf(url);
    if (!url || !host) continue;
    const title = typeof r.title === "string" ? r.title : "";
    const description = typeof r.description === "string" ? r.description : "";
    const blob = `${title} ${description} ${host}`;
    const isOwnProfile = Boolean(slug && /linkedin\.com$/.test(host) && url.toLowerCase().includes(`/in/${slug}`));
    const onOwnSite = siteCounts && (host === site || host.endsWith(`.${site}`));
    const theirs = isOwnProfile || onOwnSite || ownHost(host) || onOwnSocial(url, host, `${title} ${description}`) || namesBusiness(blob) || namesPerson(blob);
    results.push({ position: typeof r.position === "number" ? r.position : results.length + 1, title: title.slice(0, 200), url: url.slice(0, 500), host, theirs });
    if (results.length >= 10) break;
  }

  const ai = page.aiOverview && typeof page.aiOverview === "object" ? (page.aiOverview as Loose) : null;
  // Drop Google's highlight markers and the source chips it glues to a line's end.
  const aiText = ai && typeof ai.content === "string" ? ai.content.replace(/\[Highlight (start|end)\]/g, "").replace(/⁠[^\n]*/g, "").replace(/[ \t]+/g, " ").trim() : "";
  return {
    query: ctx.query,
    checkedAt: ctx.now.toISOString(),
    results,
    theirsCount: results.filter((r) => r.theirs).length,
    aiOverview: aiText ? { mentionsThem: namesBusiness(aiText) || namesPerson(aiText), text: aiText.slice(0, 1200) } : null,
  };
}

/** Pure: what to search for. The business name when there is one (that's what a patient or client types), else the person's name. */
/**
 * Pure: which business to search for. A LinkedIn profile can list several (a
 * surgeon's practice and his new consulting venture), so the one whose name
 * spells the website's address wins ("Bright Lane Aesthetics" for brightlaneaesthetics.com),
 * then a part of the website's title that does, then the first current role.
 */
export function pickBusiness(input: { companies: string[]; siteTitle: string | null; siteName?: string | null; site: string | null; fallback: string | null }): string | null {
  const label = input.site ? hostOf(input.site).split(".").slice(0, -1).join("").replace(/[^a-z0-9]/g, "") : "";
  const squash = (name: string) => norm(name).replace(/^the /, "").replace(/ /g, "");
  const usable = (name: string) => !NOT_A_BUSINESS.test(name.trim());
  // The shortest run of leading words that spells the address: "Bright Lane Aesthetics Total Skin Center" -> "Bright Lane Aesthetics".
  const toLabel = (name: string): string | null => {
    if (label.length <= 3) return null;
    const words = name.trim().split(/\s+/);
    for (let n = 1; n <= words.length; n++) {
      const prefix = words.slice(0, n).join(" ");
      if (squash(prefix) === label) return prefix.replace(/[,|:]+$/, "");
    }
    return squash(name).length > 3 && label.includes(squash(name)) ? name.trim() : null;
  };
  const candidates = [...input.companies.filter(usable), ...(input.siteName ? [input.siteName] : []), ...(input.siteTitle ?? "").split(/\s*[|\u2013\u2014:\u00b7]\s*|\s-\s/).map((t) => t.trim()).filter(Boolean)];
  for (const candidate of candidates) {
    const match = toLabel(candidate);
    if (match) return match;
  }
  return input.fallback && usable(input.fallback) ? input.fallback : input.companies.find(usable) ?? null;
}

const NOT_A_BUSINESS = /^(self[- ]?employed|freelance|freelancer|independent|retired|private practice|stealth|confidential)$/i;

export function searchQuery(business: string | null, person: string | null): string | null {
  const usable = business && !NOT_A_BUSINESS.test(business.trim()) ? business : null;
  const pick = usable && nameTokens(usable).length > 0 ? usable : person && nameTokens(person).length >= 2 ? person : null;
  return pick ? pick.replace(/\s+/g, " ").trim().split(" ").slice(0, 12).join(" ") : null;
}

/** Never throws: no token, a slow run or an empty page all come back as null. */
export async function readGoogle(input: { business: string | null; person: string | null; linkedinUrl: string | null; ownSite: string | null; channels?: string[]; countryCode: string }, now = new Date()): Promise<{ read: GoogleRead | null; runId: string | null }> {
  const query = searchQuery(input.business, input.person);
  if (!query || !process.env.APIFY_TOKEN?.trim()) return { read: null, runId: null };
  try {
    const run = await runActor<Loose>(
      ACTOR,
      { queries: query, maxPagesPerQuery: 1, countryCode: input.countryCode, languageCode: "en", saveHtmlToKeyValueStore: false },
      90_000,
    );
    const page = run.items[0];
    if (!page || typeof page !== "object") return { read: null, runId: run.runId };
    return { read: summarizeSerp(page, { query, business: input.business && !NOT_A_BUSINESS.test(input.business.trim()) ? input.business : null, person: input.person, linkedinUrl: input.linkedinUrl, ownSite: input.ownSite, channels: input.channels, now }), runId: run.runId };
  } catch (err) {
    // Log the code only, never the query (it's a person's name).
    console.error(`google read skipped: ${err instanceof Error ? err.message : "error"}`);
    return { read: null, runId: null };
  }
}
