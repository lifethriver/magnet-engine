import { adminGuard } from "@/lib/admin-guard";
import { cleanEmail } from "@/lib/crm";
import { readNoteKinds } from "@/lib/note-input";
import { deleteReport, getReport, updateReport, type ReportRecord } from "@/lib/reports";
import { normalizeWebsite, normalizeYouTube } from "@/lib/source-urls";
import { requestOrigin, startReport } from "@/lib/trigger";

export const runtime = "nodejs";
export const maxDuration = 60;

type Params = { params: Promise<{ id: string }> };

/**
 * { action: "rebuild" } builds the same link again with the current settings.
 * Optional on rebuild, each replaces what the report had when sent (omit to keep):
 * notes / observed / internal (lists of strings, [] clears), website / youtube / searchFor / email ("" clears).
 */
export async function POST(request: Request, { params }: Params) {
  const denied = await adminGuard(request);
  if (denied) return denied;
  const { id } = await params;
  const record = await getReport(id);
  if (!record) return Response.json({ error: "Not found." }, { status: 404 });
  const body = (await request.json().catch(() => ({}))) as { action?: string; notes?: unknown; observed?: unknown; internal?: unknown; website?: unknown; youtube?: unknown; searchFor?: unknown; email?: unknown };
  if (body.action !== "rebuild") return Response.json({ error: "Unknown action." }, { status: 400 });
  if (record.status === "processing" && record.leaseUntil && record.leaseUntil > Date.now()) {
    return Response.json({ error: "It's still building." }, { status: 409 });
  }
  const kinds = readNoteKinds(body);
  if (kinds.error) return Response.json({ error: kinds.error }, { status: 400 });
  const changes: Partial<ReportRecord> = {};
  if (body.notes !== undefined) changes.notes = kinds.notes;
  if (body.observed !== undefined) changes.observed = kinds.observed;
  if (body.internal !== undefined) changes.internal = kinds.internal;
  const hints = { ...(record.hints ?? {}) };
  try {
    if (typeof body.website === "string") hints.website = body.website.trim() ? normalizeWebsite(body.website.trim()) : null;
    if (typeof body.youtube === "string") hints.youtube = body.youtube.trim() ? normalizeYouTube(body.youtube.trim()) : null;
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Check the website or YouTube link." }, { status: 400 });
  }
  if (typeof body.searchFor === "string") hints.searchFor = body.searchFor.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 120) || null;
  if (typeof body.website === "string" || typeof body.youtube === "string" || typeof body.searchFor === "string") changes.hints = hints;
  if (typeof body.email === "string") {
    const email = body.email.trim() ? cleanEmail(body.email) : null;
    if (body.email.trim() && !email) return Response.json({ error: "That email address doesn't look right." }, { status: 400 });
    changes.contactEmail = email ?? undefined;
  }

  await updateReport(id, (current) => ({
    ...current,
    ...changes,
    status: "queued",
    phase: "queued",
    attempts: 0,
    leaseUntil: null,
    leaseToken: null,
    errorCode: null,
    updatedAt: new Date().toISOString(),
  }));
  await startReport(id, requestOrigin(request));
  return Response.json({ ok: true });
}

export async function DELETE(request: Request, { params }: Params) {
  const denied = await adminGuard(request);
  if (denied) return denied;
  const { id } = await params;
  await deleteReport(id);
  return Response.json({ ok: true });
}
