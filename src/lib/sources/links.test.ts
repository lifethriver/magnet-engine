import { describe, expect, it } from "vitest";
import { UnsafeUrlError, type SafeFetchResult } from "../safe-fetch";
import { checkLinkHealth, classifyStatus, insecureSite, linkHealthFacts, type Fetcher } from "./links";

const ok = (url: string, status = 200): SafeFetchResult => ({ status, finalUrl: url, contentType: "text/html", body: "" });

function fakeFetcher(table: Record<string, number | "dns" | "refused">): Fetcher {
  return async (url) => {
    const answer = table[url];
    if (answer === undefined || answer === "refused") throw Object.assign(new Error("refused"), { code: "ECONNREFUSED" });
    if (answer === "dns") throw new UnsafeUrlError("dns_failed");
    return ok(url, answer);
  };
}

describe("classifyStatus", () => {
  it("treats only 404/410 as gone and never reports a robot wall", () => {
    expect(classifyStatus(404)).toBe("page_gone");
    expect(classifyStatus(200)).toBe("ok");
    expect(classifyStatus(403)).toBe("unknown");
    expect(classifyStatus(999)).toBe("unknown");
  });
});

describe("checkLinkHealth", () => {
  it("reports dead links and skips social platforms", async () => {
    const health = await checkLinkHealth(
      ["https://oldpractice.example.com", "https://example.org/guide", "https://www.instagram.com/someone", "https://blocked.example.net"],
      null,
      fakeFetcher({ "https://oldpractice.example.com": "dns", "https://example.org/guide": 404, "https://blocked.example.net": 403 }),
    );
    expect(health.dead).toEqual([
      { url: "https://oldpractice.example.com", reason: "no_such_site" },
      { url: "https://example.org/guide", reason: "page_gone" },
    ]);
    expect(linkHealthFacts(health)[0]).toContain("Broken link they publish: https://oldpractice.example.com");
  });
});

describe("insecureSite", () => {
  it("flags a site that loads only over http", async () => {
    expect(await insecureSite("https://plainsite.example.com", fakeFetcher({ "http://plainsite.example.com": 200 }))).toBe("http://plainsite.example.com");
  });
  it("leaves a site with working https alone, even behind a 403", async () => {
    expect(await insecureSite("goodsite.example.com", fakeFetcher({ "https://goodsite.example.com": 403, "http://goodsite.example.com": 200 }))).toBeNull();
  });
});
