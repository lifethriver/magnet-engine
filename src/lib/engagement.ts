/**
 * How a reader reads their report: opens, active reading time, how far they
 * got, how many browsers opened it, and button clicks. Stored at
 * `engagement/<report id>`, deleted with the report.
 *
 * Only real reads land here. The browser sends its first beat after 5 seconds
 * of the page being visible with someone active on it, so email scanners that
 * follow the link (and never "read") don't count. Owner visits (?preview=1
 * links and browsers signed in to /admin) send nothing at all. No IP address
 * or other identifying detail is stored: a session is a random id per page
 * load, a device is a random id kept in that browser.
 *
 * The five reading events (READING_EVENTS) are decided here, each at most once
 * per report, and sent to the owner's readingWebhookUrl by reading-webhook.ts.
 */
import { kv, mutate } from "./store";

export const READING_EVENTS = ["opened", "engaged", "returned", "second_device", "cta_click"] as const;
export type ReadingEvent = (typeof READING_EVENTS)[number];

/** A new open counts as a return once this long has passed since the first open. */
export const RETURN_GAP_MS = 30 * 60 * 1000;
/** One report never needs more; anything past this is noise (or someone replaying requests). */
const MAX_SESSIONS = 60;
const MAX_ACTIVE_SECONDS = 6 * 60 * 60;

export interface ReadingSession {
  id: string;
  visitor: string;
  startedAt: string;
  lastSeenAt: string;
  activeSeconds: number;
  /** Report sections (1 = first) that came into view. */
  sections: number[];
  /** The button box at the end came into view. */
  sawButton: boolean;
}

export type SendStatus = "sending" | "sent" | "failed" | "skipped";

export interface Engagement {
  sessions: ReadingSession[];
  clicks: { main: number; second: number; firstMainAt: string | null; firstSecondAt: string | null };
  /** When each event happened and whether it reached the webhook. Present = decided, never sent again. */
  events: Partial<Record<ReadingEvent, { at: string; status: SendStatus }>>;
}

export interface Beat {
  session: string;
  visitor: string;
  activeSeconds: number;
  sections: number[];
  sawButton: boolean;
}

export interface ClickInput {
  session: string | null;
  visitor: string | null;
  button: "main" | "second";
}

export interface ReadingSummary {
  opens: number;
  firstOpenAt: string | null;
  latestOpenAt: string | null;
  activeSeconds: number;
  /** The furthest report section that came into view (0 = none yet). */
  lastSection: number;
  keySectionReached: boolean;
  sawButton: boolean;
  devices: number;
  mainClicks: number;
  secondClicks: number;
}

export interface EngagedRule {
  engagedSeconds: number;
  /** 1-based report section, or null when there's none to watch. */
  keySection: number | null;
}

export function emptyEngagement(): Engagement {
  return { sessions: [], clicks: { main: 0, second: 0, firstMainAt: null, firstSecondAt: null }, events: {} };
}

const ms = (iso: string) => Date.parse(iso);

function upsertSession(e: Engagement, id: string, visitor: string, now: string): { e: Engagement; index: number } {
  const index = e.sessions.findIndex((s) => s.id === id);
  if (index >= 0) return { e, index };
  if (e.sessions.length >= MAX_SESSIONS) return { e, index: -1 };
  const session: ReadingSession = { id, visitor, startedAt: now, lastSeenAt: now, activeSeconds: 0, sections: [], sawButton: false };
  return { e: { ...e, sessions: [...e.sessions, session] }, index: e.sessions.length };
}

/** Pure: folds one heartbeat from an open report into the record. */
export function applyBeat(current: Engagement, beat: Beat, now: string): Engagement {
  const { e, index } = upsertSession(current, beat.session, beat.visitor, now);
  if (index < 0) return current;
  const prev = e.sessions[index];
  const sections = [...new Set([...prev.sections, ...beat.sections.filter((n) => Number.isInteger(n) && n >= 1 && n <= 12)])].sort((a, b) => a - b);
  const next: ReadingSession = {
    ...prev,
    lastSeenAt: now,
    // The browser sends its running total for this page load; a late, smaller one never lowers it.
    activeSeconds: Math.min(MAX_ACTIVE_SECONDS, Math.max(prev.activeSeconds, Math.round(beat.activeSeconds))),
    sections,
    sawButton: prev.sawButton || beat.sawButton,
  };
  const sessions = e.sessions.slice();
  sessions[index] = next;
  return { ...e, sessions };
}

/** Pure: records a button click. A click is a person, so it also counts as an open. */
export function applyClick(current: Engagement, click: ClickInput, now: string): Engagement {
  let e = current;
  if (click.session && click.visitor) e = upsertSession(e, click.session, click.visitor, now).e;
  const clicks = { ...e.clicks };
  if (click.button === "main") {
    clicks.main += 1;
    clicks.firstMainAt ??= now;
  } else {
    clicks.second += 1;
    clicks.firstSecondAt ??= now;
  }
  return { ...e, clicks };
}

export function summarize(e: Engagement, keySection: number | null): ReadingSummary {
  const starts = e.sessions.map((s) => s.startedAt).sort();
  const seen = e.sessions.flatMap((s) => s.sections);
  return {
    opens: e.sessions.length,
    firstOpenAt: starts[0] ?? null,
    latestOpenAt: starts[starts.length - 1] ?? null,
    activeSeconds: e.sessions.reduce((n, s) => n + s.activeSeconds, 0),
    lastSection: seen.length ? Math.max(...seen) : 0,
    keySectionReached: keySection !== null && seen.includes(keySection),
    sawButton: e.sessions.some((s) => s.sawButton),
    devices: new Set(e.sessions.map((s) => s.visitor)).size,
    mainClicks: e.clicks.main,
    secondClicks: e.clicks.second,
  };
}

/** Pure: the events whose moment has come and that haven't been decided before, in a fixed order. */
export function dueEvents(e: Engagement, rule: EngagedRule): ReadingEvent[] {
  const s = summarize(e, rule.keySection);
  const first = s.firstOpenAt ? ms(s.firstOpenAt) : null;
  const holds: Record<ReadingEvent, boolean> = {
    opened: s.opens >= 1,
    engaged: s.activeSeconds >= rule.engagedSeconds || s.keySectionReached,
    returned: first !== null && e.sessions.some((x) => ms(x.startedAt) - first >= RETURN_GAP_MS),
    second_device: s.devices >= 2,
    cta_click: s.mainClicks + s.secondClicks > 0,
  };
  return READING_EVENTS.filter((name) => holds[name] && !e.events[name]);
}

/** The section to watch for "engaged": the setting, else the first "steps" section, else none. */
export function keySectionFor(sections: { style: string }[], setting: number | undefined): number | null {
  if (setting) return setting <= sections.length ? setting : null;
  const index = sections.findIndex((s) => s.style === "steps");
  return index >= 0 ? index + 1 : null;
}

const key = (reportId: string) => `engagement/${reportId}`;

export async function getEngagement(reportId: string): Promise<Engagement | null> {
  const entry = await kv().get<Engagement>(key(reportId));
  return entry ? entry.data : null;
}

/**
 * Applies a change and claims the events it makes due, in one atomic write, so
 * two beats arriving together can't both send "opened". `willSend` says
 * whether the claimed events go to a webhook ("sending") or nowhere ("skipped").
 */
export async function recordReading(
  reportId: string,
  change: (e: Engagement) => Engagement,
  rule: EngagedRule,
  willSend: boolean,
  now: string,
): Promise<{ engagement: Engagement; due: ReadingEvent[] }> {
  let due: ReadingEvent[] = [];
  const saved = await mutate<Engagement>(key(reportId), (current) => {
    const next = change(current ?? emptyEngagement());
    due = dueEvents(next, rule);
    if (due.length === 0 && JSON.stringify(next) === JSON.stringify(current)) return undefined;
    const events = { ...next.events };
    for (const name of due) events[name] = { at: now, status: willSend ? "sending" : "skipped" };
    return { ...next, events };
  });
  return { engagement: saved ?? emptyEngagement(), due };
}

export async function markSent(reportId: string, results: Partial<Record<ReadingEvent, boolean>>): Promise<void> {
  await mutate<Engagement>(key(reportId), (current) => {
    if (!current) return undefined;
    const events = { ...current.events };
    for (const [name, ok] of Object.entries(results) as [ReadingEvent, boolean][]) {
      const prior = events[name];
      if (prior) events[name] = { ...prior, status: ok ? "sent" : "failed" };
    }
    return { ...current, events };
  });
}
