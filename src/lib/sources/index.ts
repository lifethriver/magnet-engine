import type { Settings } from "../settings";
import { normalizeInstagram, normalizeWebsite, normalizeYouTube } from "../source-urls";
import { pickBusiness, readGoogle } from "./google";
import { readInstagram } from "./instagram";
import { checkLinkHealth, linkHealthFacts } from "./links";
import { readLinkedIn } from "./linkedin";
import type { Evidence, GoogleRead } from "./types";
import { gradeStrength } from "./types";
import { readWebsite } from "./website";
import { readYouTube } from "./youtube";

/** Things the owner already knows about the prospect, so the engine doesn't have to find them. */
export interface EvidenceHints {
  website?: string | null;
  youtube?: string | null;
  /** The exact words to search Google for, when the owner knows better than the profile (a practice name). */
  searchFor?: string | null;
}

function tryNormalize(fn: (raw: string) => string, raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    return fn(raw);
  } catch {
    return null;
  }
}

function pick(channels: string[], test: RegExp): string | null {
  return channels.find((c) => test.test(c)) ?? null;
}

/**
 * Reads the main source, then follows what it links to: the website (free),
 * a YouTube channel (free) and a public Instagram profile (under a cent), and
 * names any other channels it saw. The picture of what the prospect already
 * has online is what makes a report specific instead of generic.
 */
export async function gatherEvidence(settings: Settings, url: string, hints: EvidenceHints = {}): Promise<Evidence> {
  const { type, alsoReadWebsite, linkedinPosts } = settings.source;
  const evidence =
    type === "website"
      ? await readWebsite(url)
      : type === "linkedin"
        ? await readLinkedIn(url, linkedinPosts)
        : type === "youtube"
          ? await readYouTube(url)
          : await readInstagram(url);

  const channels = new Set<string>(evidence.linkedChannels);

  // 1. The website: the one the owner typed, else the one the profile links. Free, plain fetch.
  const site = type === "website" ? null : tryNormalize(normalizeWebsite, hints.website) ?? (alsoReadWebsite ? tryNormalize(normalizeWebsite, evidence.linkedWebsite) : null);
  const addSite = async (address: string): Promise<boolean> => {
    try {
      const extra = await readWebsite(address);
      if (!extra.blocks.length) return false;
      evidence.facts.push(...extra.facts.map((fact) => `Their website: ${fact}`));
      evidence.blocks.push(...extra.blocks.slice(0, 3).map((block) => ({ label: `Their website, ${block.label}`, text: block.text.slice(0, 3000) })));
      evidence.linkedWebsite = address;
      evidence.siteTitle = extra.siteTitle ?? null;
      evidence.siteName = extra.siteName ?? null;
      extra.linkedChannels.forEach((c) => channels.add(c));
      return true;
    } catch {
      // A site that won't load is not a reason to fail the report.
      return false;
    }
  };
  const siteRead = site ? await addSite(site) : false;

  // 1b. Link check (free): every link they publish, plus whether their website loads over https.
  // A site that only loads over http is read that way, so the report can still use it.
  const ownSite = type === "website" ? url : site;
  const health = await checkLinkHealth([...(evidence.publishedLinks ?? []), ...(site ? [site] : [])], ownSite).catch(() => ({ dead: [], insecureSite: null }));
  if (site && !siteRead && health.insecureSite) await addSite(health.insecureSite);
  evidence.linkHealth = health;
  evidence.facts.push(...linkHealthFacts(health));

  // 1c. Google (under 1 cent, up to a minute), only when the settings turn it on. Runs while the channels below are read.
  const googleWanted = settings.google?.enabled === true;
  const googleRun: Promise<{ read: GoogleRead | null; runId: string | null }> = googleWanted
    ? readGoogle({
        business:
          hints.searchFor?.trim() ||
          pickBusiness({ companies: evidence.companies ?? [], siteTitle: evidence.siteTitle ?? null, siteName: evidence.siteName ?? null, site: evidence.linkedWebsite ?? ownSite, fallback: evidence.subject.company ?? (type === "website" ? evidence.subject.name : null) }),
        person: type === "linkedin" ? evidence.subject.name : null,
        linkedinUrl: type === "linkedin" ? url : null,
        ownSite: evidence.linkedWebsite ?? ownSite,
        channels: [...channels],
        countryCode: settings.google?.country ?? "us",
      })
    : Promise.resolve({ read: null, runId: null });

  // 2. A YouTube channel: typed, or linked from the profile or site. Free.
  const youtube = type === "youtube" ? null : tryNormalize(normalizeYouTube, hints.youtube) ?? tryNormalize(normalizeYouTube, pick([...channels], /youtube\.com\//i));
  if (youtube) {
    try {
      const yt = await readYouTube(youtube);
      if (yt.facts.length) {
        evidence.facts.push(...yt.facts.map((fact) => `Their YouTube channel: ${fact}`));
        evidence.blocks.push(...yt.blocks.slice(0, 2).map((block) => ({ label: `Their YouTube channel, ${block.label}`, text: block.text.slice(0, 3000) })));
      }
    } catch {
      // Unreadable channel: the report simply says nothing about YouTube.
    }
  }

  // 3. A public Instagram profile linked from the profile or site. Apify, under a cent; private accounts come back empty.
  const instagram = type === "instagram" ? null : tryNormalize(normalizeInstagram, pick([...channels], /instagram\.com\//i));
  if (instagram) {
    try {
      const ig = await readInstagram(instagram);
      evidence.apifyRunIds.push(...ig.apifyRunIds);
      if (ig.facts.length) {
        evidence.facts.push(...ig.facts.map((fact) => `Their Instagram: ${fact}`));
        evidence.blocks.push(...ig.blocks.slice(0, 1).map((block) => ({ label: `Their Instagram, ${block.label}`, text: block.text.slice(0, 2000) })));
      }
    } catch {
      // Same rule: a channel that can't be read is left out, never guessed at.
    }
  }

  // 4. Anything else they link (Facebook, TikTok, X, a LinkedIn company page): named, not read.
  const others = [...channels].filter((c) => !/youtube\.com|instagram\.com/i.test(c) && c.toLowerCase() !== url.toLowerCase()).slice(0, 6);
  if (others.length) evidence.facts.push(`Other public profiles they link to: ${others.join(", ")}`);
  evidence.linkedChannels = [...channels];

  const google = await googleRun;
  if (google.runId) evidence.apifyRunIds.push(google.runId);
  if (google.read && google.read.theirsCount === 0 && evidence.linkedWebsite) google.read.unreliable = true;
  evidence.search = google.read;
  if (google.read && !google.read.unreliable) evidence.facts.push(...googleFacts(google.read));

  evidence.strength = gradeStrength(evidence);
  return evidence;
}

/** Plain-words facts about the Google search, for the writer. */
export function googleFacts(read: GoogleRead): string[] {
  const facts = [`Google search for "${read.query}": ${read.theirsCount} of the ${read.results.length} first-page results are about them`];
  read.results.forEach((r) => facts.push(`Google result ${r.position}: "${r.title}" (${r.host})${r.theirs ? ", about them" : ", someone else"}`));
  if (read.aiOverview) facts.push(`Google showed an AI summary above the results; it ${read.aiOverview.mentionsThem ? "names them" : "does not name them"}: ${read.aiOverview.text.slice(0, 500)}`);
  return facts;
}

export function evidenceForPrompt(evidence: Evidence): string {
  return [
    `Source: ${evidence.source} (${evidence.url})`,
    ...evidence.facts.map((fact) => `- ${fact}`),
    "",
    ...evidence.blocks.map((block) => `### ${block.label}\n${block.text}`),
  ].join("\n");
}
