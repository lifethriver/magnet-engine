import type { SourceType } from "../settings";

/** One labelled piece of public text. Always treated by the AI as untrusted. */
export interface EvidenceBlock {
  label: string;
  text: string;
}

export interface Evidence {
  source: SourceType;
  url: string;
  /** Who the report is about, as the source states it. headline/company come from a LinkedIn profile when there is one. */
  subject: { name: string | null; handle: string | null; headline?: string | null; company?: string | null };
  /** Short, already-verified facts ("Subscribers: 12.4K"). */
  facts: string[];
  blocks: EvidenceBlock[];
  /** A website found on the profile, read for extra context when enabled. */
  linkedWebsite: string | null;
  /** Other public channels linked from the profile or site (YouTube, Instagram, Facebook, TikTok, X, LinkedIn). Full URLs. */
  linkedChannels: string[];
  apifyRunIds: string[];
  /** How much there was to work with; "none" fails the report before the AI call. */
  strength: "rich" | "thin" | "none";
  /** Every business named on the profile (current roles first), so the Google search can pick the one that matches the website. */
  companies?: string[];
  /** The <title> of the website that was read, for the same purpose. */
  siteTitle?: string | null;
  /** The name the website gives itself (og:site_name), often the business name when the title is all keywords. */
  siteName?: string | null;
  /** Every link the main source publishes (profile buttons, Featured, About), for the link check. */
  publishedLinks?: string[];
  /** Links on their profile or site that don't load, and whether their website only loads without https. */
  linkHealth?: LinkHealth;
  /** The first page of a Google search for them, when the settings turn it on. */
  search?: GoogleRead | null;
}

export interface LinkHealth {
  /** Links that point nowhere: no such site, or the page is gone (404/410). */
  dead: { url: string; reason: "no_such_site" | "page_gone" | "does_not_answer" }[];
  /** Their website only loads over plain http, so browsers mark it "Not secure". */
  insecureSite: string | null;
}

export interface SearchResult {
  position: number;
  title: string;
  url: string;
  host: string;
  /** Names the reader or their business, judged in code from the title, address and snippet. */
  theirs: boolean;
}

export interface GoogleRead {
  query: string;
  checkedAt: string;
  results: SearchResult[];
  /** How many first-page results are about them. */
  theirsCount: number;
  /** Google's AI answer above the results, when one showed, and whether it names them. */
  aiOverview: { mentionsThem: boolean; text: string } | null;
  /**
   * True when the page looks unreliable: none of it is theirs although their own website loads.
   * A business with a working site nearly always shows up for its own name, and the search
   * provider sometimes returns a page of unrelated results. Such a read is kept for the owner
   * but left out of the report.
   */
  unreliable?: boolean;
}

export function emptyEvidence(source: SourceType, url: string): Evidence {
  return { source, url, subject: { name: null, handle: null }, facts: [], blocks: [], linkedWebsite: null, linkedChannels: [], apifyRunIds: [], strength: "none" };
}

export function gradeStrength(evidence: Evidence): Evidence["strength"] {
  const chars = evidence.blocks.reduce((sum, block) => sum + block.text.length, 0);
  if (chars === 0 && evidence.facts.length === 0) return "none";
  if (chars < 800) return "thin";
  return "rich";
}

export const str = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
export const obj = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

export function shortDate(iso: string | null): string | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return null;
  return new Date(time).toLocaleDateString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric" });
}
