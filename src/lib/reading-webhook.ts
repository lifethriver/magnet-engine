/**
 * Sends reading events to the owner's readingWebhookUrl (a GoHighLevel
 * inbound webhook, Zapier, Make). One plain JSON POST per event. The URL is
 * owner-supplied, so it goes through safeFetch like the lead webhook.
 */
import type { ReadingEvent, ReadingSummary } from "./engagement";
import { safeFetch } from "./safe-fetch";

export interface ReadingPayload {
  event: ReadingEvent;
  email: string;
  name: string | null;
  report_id: string;
  report_url: string;
  occurred_at: string;
  active_seconds: number;
  last_section: number;
  opens: number;
  devices: number;
  /** cta_click only: which button ("main" or "second"). */
  button: "main" | "second" | null;
  source: "magnet-engine";
}

/** Pure: the JSON one event carries. Exported for tests. */
export function buildReadingPayload(input: {
  event: ReadingEvent;
  email: string;
  name: string | null;
  reportId: string;
  reportUrl: string;
  now: string;
  summary: ReadingSummary;
  button: "main" | "second" | null;
}): ReadingPayload {
  return {
    event: input.event,
    email: input.email,
    name: input.name,
    report_id: input.reportId,
    report_url: input.reportUrl,
    occurred_at: new Date(input.now).toISOString().replace(/\.\d{3}Z$/, "Z"),
    active_seconds: input.summary.activeSeconds,
    last_section: input.summary.lastSection,
    opens: input.summary.opens,
    devices: input.summary.devices,
    button: input.event === "cta_click" ? input.button : null,
    source: "magnet-engine",
  };
}

export async function sendReadingEvent(webhookUrl: string, payload: ReadingPayload): Promise<boolean> {
  try {
    const res = await safeFetch(webhookUrl, {
      method: "POST",
      body: JSON.stringify(payload),
      headers: { "content-type": "application/json", accept: "application/json, */*" },
      timeoutMs: 8000,
      maxBytes: 10_000,
      maxRedirects: 2,
    });
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  }
}
