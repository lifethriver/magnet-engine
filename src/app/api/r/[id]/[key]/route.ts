import { after } from "next/server";
import { z } from "zod";
import { applyBeat, applyClick, keySectionFor, markSent, recordReading, summarize, type Engagement, type ReadingEvent } from "@/lib/engagement";
import { buildReadingPayload, sendReadingEvent } from "@/lib/reading-webhook";
import { expireIfStale, getReportByLink, publicErrorMessage, updateReport, type ReportRecord } from "@/lib/reports";
import type { Settings } from "@/lib/settings";
import { loadSettings } from "@/lib/settings-store";
import { requestOrigin } from "@/lib/trigger";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string; key: string }> };

async function find({ params }: Params) {
  const { id, key } = await params;
  const loaded = await loadSettings();
  const record = await getReportByLink(id, key, loaded?.settings.limits.keepReportsDays ?? 60);
  return { record: record ? await expireIfStale(record) : null, settings: loaded?.settings ?? null, key };
}

/** Polled by the report page while it builds. Says nothing about the content. */
export async function GET(_request: Request, context: Params) {
  const { record } = await find(context);
  if (!record) return Response.json({ error: "Not found." }, { status: 404 });
  return Response.json({
    status: record.status,
    phase: record.phase,
    error: record.status === "failed" ? publicErrorMessage(record.errorCode) : null,
  });
}

// Email security scanners and link previewers. They never run the page's script
// for 5 visible seconds, but some send beats or clicks anyway, so they're dropped here too.
const SCANNER_UA =
  /bot\b|bot\/|crawler|spider|slurp|preview|facebookexternalhit|embedly|headless|python|curl|wget|go-http|java\/|okhttp|axios|node-fetch|undici|barracuda|mimecast|proofpoint|zscaler|symantec|forcepoint|trendmicro|trend micro|sophos|fortinet|cisco|ironport|checkpoint|safelinks|microsoft office|ms-office|whatsapp|telegram|discord|skype/i;

const Id = z.string().regex(/^[a-f0-9]{32}$/);
const Body = z.discriminatedUnion("event", [
  z.object({
    event: z.literal("beat"),
    session: Id,
    visitor: Id,
    activeSeconds: z.number().min(0).max(24 * 60 * 60),
    sections: z.array(z.number().int().min(1).max(12)).max(12).default([]),
    sawButton: z.boolean().default(false),
  }),
  z.object({
    event: z.literal("click"),
    session: Id.nullable().default(null),
    visitor: Id.nullable().default(null),
    button: z.enum(["main", "second"]).default("main"),
  }),
  // Pages opened before this version send { event: "cta" } for the main button.
  z.object({ event: z.literal("cta") }),
]);

/**
 * Reading signals from an open report: { event: "beat" } every 15 seconds of
 * active reading (the first after 5), and { event: "click" } for either
 * button. Owner visits never send these. Records the read, then sends any
 * reading event that just became due to the owner's readingWebhookUrl.
 */
export async function POST(request: Request, context: Params) {
  const { record, settings, key } = await find(context);
  if (!record || !settings) return Response.json({ error: "Not found." }, { status: 404 });
  if (record.status !== "complete" || SCANNER_UA.test(request.headers.get("user-agent") ?? "")) return Response.json({ ok: true });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Bad request." }, { status: 400 });
  const body = parsed.data;

  const now = new Date().toISOString();
  const webhook = settings.tracking.readingWebhookUrl;
  const email = record.contactEmail ?? null;
  const rule = { engagedSeconds: settings.tracking.engagedSeconds, keySection: keySectionFor(settings.sections, settings.tracking.keySection) };
  const button = body.event === "click" ? body.button : body.event === "cta" ? "main" : null;
  const change = (e: Engagement) =>
    body.event === "beat"
      ? applyBeat(e, { session: body.session, visitor: body.visitor, activeSeconds: body.activeSeconds, sections: body.sections, sawButton: body.sawButton }, now)
      : applyClick(e, { session: body.event === "click" ? body.session : null, visitor: body.event === "click" ? body.visitor : null, button: button ?? "main" }, now);

  const { engagement, due } = await recordReading(record.id, change, rule, Boolean(webhook && email), now);

  // The Reports tab's "Opened" and "Clicked your button" read these two dates.
  if ((due.includes("opened") && !record.viewedAt) || (button === "main" && !record.ctaClickedAt)) {
    await updateReport(record.id, (current) => {
      const viewedAt = current.viewedAt ?? (engagement.sessions.length > 0 ? now : null);
      const ctaClickedAt = current.ctaClickedAt ?? (button === "main" ? now : null);
      return viewedAt === current.viewedAt && ctaClickedAt === current.ctaClickedAt ? undefined : { ...current, viewedAt, ctaClickedAt };
    });
  }

  if (webhook && email && due.length > 0) {
    const reportUrl = `${requestOrigin(request)}/r/${record.id}/${key}`;
    after(() => deliver(webhook, email, record, settings, reportUrl, engagement, due, button, now));
  }
  return Response.json({ ok: true });
}

async function deliver(
  webhook: string,
  email: string,
  record: ReportRecord,
  settings: Settings,
  reportUrl: string,
  engagement: Engagement,
  due: ReadingEvent[],
  button: "main" | "second" | null,
  now: string,
): Promise<void> {
  const summary = summarize(engagement, keySectionFor(settings.sections, settings.tracking.keySection));
  const results: Partial<Record<ReadingEvent, boolean>> = {};
  for (const event of due) {
    const payload = buildReadingPayload({ event, email, name: record.result?.subjectName ?? null, reportId: record.id, reportUrl, now, summary, button });
    results[event] = await sendReadingEvent(webhook, payload);
  }
  await markSent(record.id, results).catch(() => undefined);
}
