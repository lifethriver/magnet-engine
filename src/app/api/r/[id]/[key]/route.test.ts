import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parse, stringify } from "yaml";
import { beforeAll, describe, expect, it, vi } from "vitest";

const pending: (() => Promise<unknown> | unknown)[] = [];
vi.mock("next/server", () => ({ after: (fn: () => unknown) => pending.push(fn) }));
vi.mock("@/lib/trigger", () => ({ requestOrigin: () => "https://snapshot.example" }));
const sent: { url: string; payload: { event: string; email: string; active_seconds: number } }[] = [];
vi.mock("@/lib/reading-webhook", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/reading-webhook")>()),
  sendReadingEvent: async (url: string, payload: { event: string; email: string; active_seconds: number }) => {
    sent.push({ url, payload });
    return true;
  },
}));

const BROWSER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const SESSION = "a".repeat(32);
const VISITOR = "b".repeat(32);

beforeAll(() => {
  process.env.MAGNET_DATA_DIR = mkdtempSync(path.join(tmpdir(), "magnet-reading-"));
});

async function setup(contactEmail: string | null) {
  const { saveSettings } = await import("@/lib/settings-store");
  const { createReport, updateReport } = await import("@/lib/reports");
  const settings = parse(readFileSync(path.join(__dirname, "../../../../../../examples/desk-job-energy-plan.yaml"), "utf8"));
  settings.tracking = { ...(settings.tracking ?? {}), readingWebhookUrl: "https://hooks.example/reading" };
  await saveSettings(stringify(settings));
  const record = await createReport({ mode: "sent", source: "linkedin", url: "https://www.linkedin.com/in/dana-brooks", contactEmail });
  await updateReport(record.id, (r) => ({
    ...r,
    status: "complete",
    phase: "done",
    result: { readerName: "Dana", opening: "", sections: [], subjectName: "Dana Brooks", thin: false },
  }) as typeof r);
  return record;
}

function request(record: { id: string; key: string }, body: Record<string, unknown>, ua = BROWSER) {
  return [
    new Request(`https://snapshot.example/api/r/${record.id}/${record.key}`, { method: "POST", headers: { "content-type": "application/json", "user-agent": ua }, body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: record.id, key: record.key }) },
  ] as const;
}

const beat = (activeSeconds: number) => ({ event: "beat", session: SESSION, visitor: VISITOR, activeSeconds, sections: [1], sawButton: false });

describe("POST /api/r/<id>/<key> reading signals", () => {
  it("sends opened once, then engaged, to the reading webhook with the reader's email", async () => {
    const { POST } = await import("./route");
    const { getReport } = await import("@/lib/reports");
    const record = await setup("dana@brightlane.example");

    expect((await POST(...request(record, beat(5)))).status).toBe(200);
    expect((await POST(...request(record, beat(15)))).status).toBe(200);
    expect((await POST(...request(record, beat(120)))).status).toBe(200);
    for (const fn of pending.splice(0)) await fn();

    expect(sent.map((s) => s.payload.event)).toEqual(["opened", "engaged"]);
    expect(sent[0]).toMatchObject({ url: "https://hooks.example/reading", payload: { email: "dana@brightlane.example" } });
    expect(sent[1].payload.active_seconds).toBe(120);
    expect((await getReport(record.id))?.viewedAt).toBeTruthy();
  });

  it("ignores email scanners", async () => {
    const { POST } = await import("./route");
    const { getEngagement } = await import("@/lib/engagement");
    const record = await setup("dana@brightlane.example");
    await POST(...request(record, beat(30), "Mozilla/5.0 (compatible; Barracuda Sentinel)"));
    expect(await getEngagement(record.id)).toBeNull();
  });

  it("records reads but sends nothing when the report has no email", async () => {
    const { POST } = await import("./route");
    const { getEngagement } = await import("@/lib/engagement");
    const record = await setup(null);
    sent.length = 0;
    await POST(...request(record, beat(5)));
    for (const fn of pending.splice(0)) await fn();
    expect(sent).toHaveLength(0);
    expect((await getEngagement(record.id))?.events.opened?.status).toBe("skipped");
  });

  it("records a click on either button and still accepts the old { event: 'cta' }", async () => {
    const { POST } = await import("./route");
    const { getReport } = await import("@/lib/reports");
    const record = await setup("dana@brightlane.example");
    sent.length = 0;
    await POST(...request(record, { event: "click", session: SESSION, visitor: VISITOR, button: "second" }));
    await POST(...request(record, { event: "cta" }));
    for (const fn of pending.splice(0)) await fn();
    expect(sent.map((s) => s.payload.event)).toEqual(["opened", "cta_click"]);
    expect((await getReport(record.id))?.ctaClickedAt).toBeTruthy();
  });

  it("rejects a malformed beat", async () => {
    const { POST } = await import("./route");
    const record = await setup(null);
    expect((await POST(...request(record, { event: "beat", session: "nope", visitor: VISITOR, activeSeconds: 5 }))).status).toBe(400);
  });
});
