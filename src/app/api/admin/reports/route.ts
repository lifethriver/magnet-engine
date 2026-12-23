import { adminGuard } from "@/lib/admin-guard";
import { cleanEmail } from "@/lib/crm";
import { getEngagement, keySectionFor, summarize } from "@/lib/engagement";
import { readNoteKinds } from "@/lib/note-input";
import { createReport, expireIfStale, listReports, noteCount, ownerErrorMessage, reportPath } from "@/lib/reports";
import { loadSettings } from "@/lib/settings-store";
import { normalizeSourceUrl, normalizeWebsite, normalizeYouTube } from "@/lib/source-urls";
import { requestOrigin, startReport } from "@/lib/trigger";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_LINKS = 10;

export async function GET(request: Request) {
  const denied = await adminGuard(request);
  if (denied) return denied;
  const origin = requestOrigin(request);
  const records = await Promise.all((await listReports(100)).map(expireIfStale));
  const loaded = await loadSettings();
  const keySection = loaded ? keySectionFor(loaded.settings.sections, loaded.settings.tracking.keySection) : null;
  const readings = await Promise.all(records.map((r) => (r.status === "complete" ? getEngagement(r.id).catch(() => null) : null)));
  return Response.json({
    reports: records.map((r, index) => ({
      id: r.id,
      link: `${origin}${reportPath(r)}`,
      mode: r.mode,
      status: r.status,
      phase: r.phase,
      source: r.source,
      url: r.url,
      name: r.result?.subjectName ?? null,
      notes: noteCount(r),
      createdAt: r.createdAt,
      email: r.contactEmail ?? null,
      viewedAt: r.viewedAt,
      ctaClickedAt: r.ctaClickedAt,
      // How they read it (real reads only: no scanners, no owner visits) and which reading events went to the CRM.
      reading: readings[index]
        ? {
            ...summarize(readings[index], keySection),
            keySection,
            events: readings[index].events,
          }
        : null,
      error: r.status === "failed" ? ownerErrorMessage(r.errorCode) : null,
      // What to look at before sending: broken links and the Google read (searches sometimes come back with strangers' results).
      checks: r.result
        ? {
            deadLinks: r.result.linkHealth?.dead.map((d) => d.url) ?? [],
            insecureSite: r.result.linkHealth?.insecureSite ?? null,
            google: r.result.search ? { query: r.result.search.query, theirs: r.result.search.theirsCount, total: r.result.search.results.length, unreliable: r.result.search.unreliable === true } : null,
          }
        : null,
      costs: r.costs,
    })),
  });
}

/**
 * Pre-built ("sent") reports: { links: string[], email?, notes?, observed?, internal?, website?, youtube?, searchFor? }.
 * email = the prospect's email, so reading events reach the right CRM contact (one link only).
 * notes = the prospect's own words; observed = what the owner noticed (told as
 * our finding); internal = context for the writer only. Each belongs to one
 * person, so they only apply when one link is built at a time.
 */
export async function POST(request: Request) {
  const denied = await adminGuard(request);
  if (denied) return denied;
  const loaded = await loadSettings();
  if (!loaded) return Response.json({ error: "Save your settings first." }, { status: 409 });
  const { settings } = loaded;

  const body = (await request.json().catch(() => ({}))) as { links?: unknown; email?: unknown; notes?: unknown; observed?: unknown; internal?: unknown; website?: unknown; youtube?: unknown; searchFor?: unknown };
  const links = (Array.isArray(body.links) ? body.links : [])
    .filter((link): link is string => typeof link === "string")
    .map((link) => link.trim())
    .filter(Boolean);
  const { notes, observed, internal, error: notesError } = readNoteKinds(body);

  if (links.length === 0) return Response.json({ error: "Paste at least one link." }, { status: 400 });
  if (links.length > MAX_LINKS) return Response.json({ error: `Build up to ${MAX_LINKS} at a time.` }, { status: 400 });
  if (notesError) return Response.json({ error: notesError }, { status: 400 });
  if (notes.length + observed.length + internal.length > 0 && links.length > 1) {
    return Response.json({ error: "Conversation notes belong to one person, so build one link at a time when you add notes." }, { status: 400 });
  }
  const rawEmail = typeof body.email === "string" ? body.email.trim() : "";
  const contactEmail = rawEmail ? cleanEmail(rawEmail) : null;
  if (rawEmail && !contactEmail) return Response.json({ error: "That email address doesn't look right." }, { status: 400 });
  if (contactEmail && links.length > 1) return Response.json({ error: "An email belongs to one person, so build one link at a time when you add it." }, { status: 400 });
  // Optional help for one prospect: their website and YouTube channel, when the profile doesn't link them.
  const hints: { website?: string; youtube?: string; searchFor?: string } = {};
  const searchFor = typeof body.searchFor === "string" ? body.searchFor.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 120) : "";
  if (searchFor && links.length > 1) return Response.json({ error: "A Google search phrase belongs to one person, so build one link at a time when you add it." }, { status: 400 });
  if (searchFor) hints.searchFor = searchFor;
  const websiteHint = typeof body.website === "string" ? body.website.trim() : "";
  const youtubeHint = typeof body.youtube === "string" ? body.youtube.trim() : "";
  if ((websiteHint || youtubeHint) && links.length > 1) {
    return Response.json({ error: "A website or YouTube channel belongs to one person, so build one link at a time when you add them." }, { status: 400 });
  }
  try {
    if (websiteHint) hints.website = normalizeWebsite(websiteHint);
    if (youtubeHint) hints.youtube = normalizeYouTube(youtubeHint);
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Check the website or YouTube link." }, { status: 400 });
  }

  const origin = requestOrigin(request);
  const results: { input: string; link?: string; error?: string }[] = [];
  for (const input of links) {
    let url: string;
    try {
      url = normalizeSourceUrl(settings.source.type, input);
    } catch (err) {
      results.push({ input, error: err instanceof Error ? err.message : "Check this link." });
      continue;
    }
    const record = await createReport({ mode: "sent", source: settings.source.type, url, notes, observed, internal, hints, contactEmail });
    await startReport(record.id, origin);
    results.push({ input, link: `${origin}${reportPath(record)}` });
  }
  return Response.json({ results });
}
