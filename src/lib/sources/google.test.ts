import { describe, expect, it } from "vitest";
import { ownHandles, searchQuery, socialHandle, summarizeSerp } from "./google";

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

describe("their own social pages", () => {
  const serp = {
    organicResults: [
      { position: 1, title: "Bright Lane (@brightlaneaestheticsriverton) · Facebook", url: "https://www.facebook.com/brightlaneaestheticsriverton/", description: "Plastic surgery in Riverton, OH." },
      { position: 2, title: "Bright Lane (@brightlaneaestheticsriverton)", url: "https://www.facebook.com/brightlaneaestheticsriverton/photos", description: "" },
      { position: 3, title: "Bright Lane Aesthetics on Instagram", url: "https://www.instagram.com/brightlane.aesthetics/", description: "" },
      { position: 4, title: "Bright Lane Day Spa", url: "https://www.facebook.com/brightlanedayspa/", description: "A day spa in Arizona." },
      { position: 5, title: "Watch: our new lobby", url: "https://www.youtube.com/@BrightLaneAesthetics/videos", description: "" },
      { position: 6, title: "Bright Lane", url: "https://www.facebook.com/brightlane", description: "" },
    ],
  };
  const base = { query: "Bright Lane Aesthetics Riverton OH", business: "Bright Lane Aesthetics Riverton OH", person: null, linkedinUrl: "https://www.linkedin.com/in/brightlaneaesthetics", now: new Date("2026-12-24T12:00:00Z") };

  it("counts pages under their own handle, with or without a place added", () => {
    const read = summarizeSerp(serp, { ...base, ownSite: "https://brightlaneaesthetics.com", channels: [] });
    expect(read.results.map((r) => r.theirs)).toEqual([true, true, true, false, true, false]);
  });

  it("works from the LinkedIn handle or a linked channel when no website was read", () => {
    expect(summarizeSerp(serp, { ...base, ownSite: null }).results[0].theirs).toBe(true);
    const read = summarizeSerp(serp, { ...base, linkedinUrl: null, ownSite: null, channels: ["https://www.facebook.com/brightlaneaestheticsriverton"] });
    expect(read.results[0].theirs).toBe(true);
    expect(read.results[3].theirs).toBe(false);
  });

  it("credits the short form of a longer searched name", () => {
    const read = summarizeSerp(
      { organicResults: [{ position: 1, title: "Bright Lane Aesthetics - Reviews", url: "https://reviews.example.com/bla", description: "" }] },
      { ...base, ownSite: "https://brightlaneaesthetics.com" },
    );
    expect(read.theirsCount).toBe(1);
  });

  it("credits nothing on a social site when it knows none of their handles", () => {
    const read = summarizeSerp(serp, { ...base, business: "Bright Lane Aesthetics Riverton OH", linkedinUrl: null, ownSite: null });
    expect(read.theirsCount).toBe(0);
  });

  it("reads handles from social addresses", () => {
    expect(socialHandle("https://www.facebook.com/pages/Bright-Lane/123")).toBe("brightlane");
    expect(socialHandle("https://www.youtube.com/watch?v=abc")).toBeNull();
    expect(socialHandle("https://www.linkedin.com/company/bright-lane-aesthetics/")).toBe("brightlaneaesthetics");
    expect(socialHandle("https://brightlaneaesthetics.com/about")).toBeNull();
    expect(ownHandles({ ownSite: "https://www.yelp.com/biz/x", linkedinUrl: "https://www.linkedin.com/in/ab", channels: [] })).toEqual([]);
  });
});
