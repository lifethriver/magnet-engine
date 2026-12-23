import { describe, expect, it } from "vitest";
import { searchQuery, summarizeSerp } from "./google";

const page = {
  organicResults: [
    { position: 1, title: "Bright Lane Aesthetics | Cosmetic Surgery in Ohio", url: "https://www.brightlaneaesthetics.com/", description: "Plastic surgery and aesthetic medicine since 1998." },
    { position: 2, title: "Bright Lane Aesthetics Day Spa - Phoenix", url: "https://brightlaneaestheticsphx.com/", description: "A day spa in Arizona." },
    { position: 3, title: "Morgan Hale - LinkedIn", url: "https://www.linkedin.com/in/morgan-hale-md", description: "" },
    { position: 4, title: "Bright Lane Aesthetics reviews | Yelp", url: "https://www.yelp.com/biz/bright-lane-aesthetics", description: "Bright Lane Aesthetics in Ohio" },
    { position: 5, title: "Images of youthful faces", url: "https://stockphotos.example.com/youthful", description: "Stock photos." },
  ],
  aiOverview: { content: "Bright Lane Aesthetics is a cosmetic surgery practice in Ohio." },
};

describe("summarizeSerp", () => {
  const read = summarizeSerp(page, { query: "Bright Lane Aesthetics", business: "Bright Lane Aesthetics", person: "Morgan Hale", linkedinUrl: "https://www.linkedin.com/in/morgan-hale-md", ownSite: "brightlaneaesthetics.com", now: new Date("2026-12-23T12:00:00Z") });

  it("counts their own site, their LinkedIn and listings that name the whole business", () => {
    expect(read.results.map((r) => r.theirs)).toEqual([true, true, true, true, false]);
    expect(read.theirsCount).toBe(4);
    expect(read.aiOverview?.mentionsThem).toBe(true);
  });

  it("does not credit a look-alike name that only shares words", () => {
    const strict = summarizeSerp(
      { organicResults: [{ position: 1, title: "Harlow Pierce Estates winery", url: "https://hpwines.example.com", description: "" }] },
      { query: "Harlow Pierce Group", business: "Harlow Pierce Group", person: null, linkedinUrl: null, ownSite: null, now: new Date() },
    );
    expect(strict.theirsCount).toBe(0);
  });
});

describe("searchQuery", () => {
  it("searches the business, else a full personal name", () => {
    expect(searchQuery("Bright Lane Aesthetics", "Morgan Hale")).toBe("Bright Lane Aesthetics");
    expect(searchQuery("Self-employed", "Morgan Hale")).toBe("Morgan Hale");
    expect(searchQuery(null, "Madonna")).toBeNull();
  });
});

describe("pickBusiness", () => {
  it("prefers the business whose name spells the website address", async () => {
    const { pickBusiness } = await import("./google");
    expect(pickBusiness({ companies: ["Practice Growth Co", "Bright Lane Aesthetics"], siteTitle: null, site: "https://brightlaneaesthetics.com", fallback: "Practice Growth Co" })).toBe("Bright Lane Aesthetics");
    expect(pickBusiness({ companies: ["Practice Growth Co"], siteTitle: "Plastic Surgery & Med Spa in Riverton, OH | Bright Lane Aesthetics", site: "https://www.brightlaneaesthetics.com/", fallback: "Practice Growth Co" })).toBe("Bright Lane Aesthetics");
    expect(pickBusiness({ companies: ["Baker Spine"], siteTitle: "Home", site: "https://example-chiro.com", fallback: "Baker Spine" })).toBe("Baker Spine");
    expect(pickBusiness({ companies: ["Self-employed"], siteTitle: null, site: null, fallback: "Self-employed" })).toBeNull();
    expect(pickBusiness({ companies: ["Practice Growth Co", "Hale Consulting"], siteTitle: "Plastic Surgery Riverton, OH | Med Spa Riverton, OH", siteName: "Bright Lane Aesthetics Total Skin Center", site: "https://brightlaneaesthetics.com", fallback: "Practice Growth Co" })).toBe("Bright Lane Aesthetics");
  });
});
