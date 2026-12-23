import { describe, expect, it } from "vitest";
import { readNoteKinds } from "./note-input";

describe("readNoteKinds", () => {
  it("accepts lists or one string per kind and caps each kind at 3", () => {
    const out = readNoteKinds({ notes: ["Most of my patients find us on Instagram"], observed: "Booking page has no online form\n\nNo Google reviews link", internal: [] });
    expect(out).toEqual({ notes: ["Most of my patients find us on Instagram"], observed: ["Booking page has no online form", "No Google reviews link"], internal: [], error: null });
    expect(readNoteKinds({ observed: ["a", "b", "c", "d"] }).error).toMatch(/up to 3/);
  });
});
