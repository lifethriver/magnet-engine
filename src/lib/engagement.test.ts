import { describe, expect, it } from "vitest";
import { applyBeat, applyClick, dueEvents, emptyEngagement, keySectionFor, summarize, type Engagement } from "./engagement";
import { buildReadingPayload } from "./reading-webhook";

const A = "a".repeat(32);
const B = "b".repeat(32);
const PHONE = "c".repeat(32);
const LAPTOP = "d".repeat(32);
const rule = { engagedSeconds: 120, keySection: 5 };
const t = (minutes: number) => new Date(Date.UTC(2026, 11, 23, 19, 0) + minutes * 60_000).toISOString();

const beat = (e: Engagement, session: string, visitor: string, activeSeconds: number, at: string, sections: number[] = [], sawButton = false) =>
  applyBeat(e, { session, visitor, activeSeconds, sections, sawButton }, at);

/** Marks events as decided, as recordReading does. */
const claim = (e: Engagement, at: string): Engagement => {
  const events = { ...e.events };
  for (const name of dueEvents(e, rule)) events[name] = { at, status: "sent" };
  return { ...e, events };
};

describe("reading events", () => {
  it("fires opened on the first beat, and only once", () => {
    let e = beat(emptyEngagement(), A, PHONE, 5, t(0));
    expect(dueEvents(e, rule)).toEqual(["opened"]);
    e = claim(e, t(0));
    e = beat(e, A, PHONE, 15, t(0.2));
    expect(dueEvents(e, rule)).toEqual([]);
  });

  it("fires engaged at 120 active seconds across page loads", () => {
    let e = claim(beat(emptyEngagement(), A, PHONE, 90, t(0)), t(0));
    e = beat(e, B, PHONE, 29, t(5));
    expect(dueEvents(e, rule)).toEqual([]);
    e = beat(e, B, PHONE, 30, t(5.5));
    expect(dueEvents(e, rule)).toEqual(["engaged"]);
  });

  it("fires engaged when the key section comes into view, even on a fast read", () => {
    const e = claim(beat(emptyEngagement(), A, PHONE, 5, t(0)), t(0));
    expect(dueEvents(beat(e, A, PHONE, 20, t(0.3), [1, 2, 3, 4, 5]), rule)).toEqual(["engaged"]);
  });

  it("fires returned for a new open 30 minutes after the first, not sooner", () => {
    let e = claim(beat(emptyEngagement(), A, PHONE, 10, t(0)), t(0));
    e = beat(e, B, PHONE, 5, t(20));
    expect(dueEvents(e, rule)).toEqual([]);
    e = beat(e, "e".repeat(32), PHONE, 5, t(31));
    expect(dueEvents(e, rule)).toEqual(["returned"]);
  });

  it("fires second_device when another browser opens it", () => {
    let e = claim(beat(emptyEngagement(), A, PHONE, 10, t(0)), t(0));
    e = beat(e, B, LAPTOP, 5, t(2));
    expect(dueEvents(e, rule)).toEqual(["second_device"]);
  });

  it("fires cta_click (and opened) on a click before the first beat", () => {
    const e = applyClick(emptyEngagement(), { session: A, visitor: PHONE, button: "second" }, t(0));
    expect(dueEvents(e, rule)).toEqual(["opened", "cta_click"]);
    expect(summarize(e, 5).secondClicks).toBe(1);
  });

  it("never lowers a session's reading time when a late beat arrives", () => {
    let e = beat(emptyEngagement(), A, PHONE, 60, t(0));
    e = beat(e, A, PHONE, 45, t(1));
    expect(summarize(e, 5).activeSeconds).toBe(60);
  });

  it("summarizes opens, devices, sections and the button", () => {
    let e = beat(emptyEngagement(), A, PHONE, 40, t(0), [1, 2, 3]);
    e = beat(e, B, LAPTOP, 50, t(60), [1, 2, 3, 4, 5, 6], true);
    expect(summarize(e, 5)).toMatchObject({ opens: 2, devices: 2, activeSeconds: 90, lastSection: 6, keySectionReached: true, sawButton: true, latestOpenAt: t(60) });
  });
});

describe("keySectionFor", () => {
  const sections = [{ style: "paragraph" }, { style: "list" }, { style: "steps" }];
  it("uses the setting when it exists", () => expect(keySectionFor(sections, 2)).toBe(2));
  it("ignores a setting past the last section", () => expect(keySectionFor(sections, 5)).toBeNull());
  it("defaults to the first steps section", () => expect(keySectionFor(sections, undefined)).toBe(3));
  it("has none without a steps section", () => expect(keySectionFor([{ style: "list" }], undefined)).toBeNull());
});

describe("buildReadingPayload", () => {
  it("carries the fields the CRM workflow maps", () => {
    const e = beat(emptyEngagement(), A, PHONE, 134, t(0), [1, 2, 3, 4, 5]);
    const payload = buildReadingPayload({
      event: "engaged",
      email: "dana@brightlane.example",
      name: "Dana Brooks",
      reportId: "abc123",
      reportUrl: "https://snapshot.example/r/abc123/key",
      now: "2026-12-23T19:24:05.123Z",
      summary: summarize(e, 5),
      button: "main",
    });
    expect(payload).toEqual({
      event: "engaged",
      email: "dana@brightlane.example",
      name: "Dana Brooks",
      report_id: "abc123",
      report_url: "https://snapshot.example/r/abc123/key",
      occurred_at: "2026-12-23T19:24:05Z",
      active_seconds: 134,
      last_section: 5,
      opens: 1,
      devices: 1,
      button: null,
      source: "magnet-engine",
    });
  });
});
