"use client";

import { useEffect } from "react";
import { isOwnerBrowser, postReading, readingIds } from "@/lib/reading-client";
import { track } from "@/lib/track";

const IDLE_MS = 90_000;
/** No beat (so no "open") until the page has been visible, with someone on it, this long. */
const FIRST_BEAT_S = 5;
const BEAT_EVERY_S = 15;

export function CtaButton({
  href,
  label,
  reportPath,
  button = "main",
  className,
}: {
  href: string;
  label: string;
  reportPath: string;
  button?: "main" | "second";
  className?: string;
}) {
  function onClick() {
    if (button === "main") track("magnet_cta_click");
    // Best effort: records the click for the owner's Reports tab and CRM.
    if (isOwnerBrowser()) return;
    const me = readingIds();
    postReading(`/api${reportPath}`, { event: "click", session: me.session, visitor: me.visitor, button }, true);
  }
  const external = href.startsWith("http");
  return (
    <a
      href={href}
      onClick={onClick}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      className={className ?? "inline-block rounded-lg bg-accent px-6 py-3.5 text-base font-semibold text-accent-ink transition hover:opacity-90"}
    >
      {label}
    </a>
  );
}

/**
 * Measures how the report is read and sends it to /api/r/<id>/<key>: seconds
 * actively on the page (tab visible and someone moved, scrolled, tapped or
 * typed in the last 90 seconds), which sections ([data-track-section]) came
 * into view, and whether the button box did. Sends nothing from the owner's
 * browser, from automated browsers, or before 5 active seconds.
 */
export function ReadingTracker({ reportPath }: { reportPath: string }) {
  useEffect(() => {
    track("magnet_report_viewed");
    if (isOwnerBrowser() || (navigator as Navigator & { webdriver?: boolean }).webdriver) return;
    const me = readingIds();
    const apiPath = `/api${reportPath}`;

    let active = 0;
    let lastActivity = Date.now();
    let lastSent = "";
    const sections = new Set<number>();
    let sawButton = false;

    const beat = (beacon = false) => {
      if (active < FIRST_BEAT_S) return;
      const signature = `${active}|${[...sections].join(",")}|${sawButton}`;
      if (signature === lastSent) return;
      lastSent = signature;
      postReading(apiPath, { event: "beat", session: me.session, visitor: me.visitor, activeSeconds: active, sections: [...sections], sawButton }, beacon);
    };

    const onActivity = () => {
      lastActivity = Date.now();
    };
    const activityEvents = ["mousemove", "keydown", "touchstart", "pointerdown", "wheel", "scroll"] as const;
    for (const name of activityEvents) window.addEventListener(name, onActivity, { passive: true });

    const ticker = window.setInterval(() => {
      if (document.visibilityState !== "visible" || Date.now() - lastActivity > IDLE_MS) return;
      active += 1;
      if (active === FIRST_BEAT_S || active % BEAT_EVERY_S === 0) beat();
    }, 1000);

    const onVisibility = () => {
      if (document.visibilityState === "hidden") beat(true);
      else onActivity();
    };
    const onPageHide = () => beat(true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const name = (entry.target as HTMLElement).dataset.trackSection;
          // Seen = a third of it on screen, or (for sections taller than the screen) half the screen filled by it.
          const seen = entry.intersectionRatio >= 0.35 || entry.intersectionRect.height >= window.innerHeight * 0.5;
          if (!entry.isIntersecting || !seen || !name) continue;
          if (name === "button") sawButton = true;
          else if (/^\d+$/.test(name)) sections.add(Number(name));
        }
      },
      { threshold: [0, 0.1, 0.2, 0.35, 0.5, 0.75] },
    );
    document.querySelectorAll<HTMLElement>("[data-track-section]").forEach((el) => observer.observe(el));

    return () => {
      beat(true);
      window.clearInterval(ticker);
      for (const name of activityEvents) window.removeEventListener(name, onActivity);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      observer.disconnect();
    };
  }, [reportPath]);
  return null;
}
