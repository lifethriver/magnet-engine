/**
 * Cleans the notes an owner sends with a build or rebuild: each kind is a list
 * of short strings (a single string is accepted and split on new lines).
 * Pure, shared by both admin routes, exported for tests.
 */
export const MAX_NOTES = 3;
export const MAX_NOTE_CHARS = 500;

export function cleanNoteList(value: unknown): string[] {
  const raw = typeof value === "string" ? value.split(/\n+/) : Array.isArray(value) ? value : [];
  return raw
    .filter((note): note is string => typeof note === "string")
    .map((note) => note.replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, MAX_NOTE_CHARS))
    .filter(Boolean);
}

/** The three kinds from a request body; `notes` is the reader's own words (the original field). */
export function readNoteKinds(body: { notes?: unknown; observed?: unknown; internal?: unknown }): { notes: string[]; observed: string[]; internal: string[]; error: string | null } {
  const notes = cleanNoteList(body.notes);
  const observed = cleanNoteList(body.observed);
  const internal = cleanNoteList(body.internal);
  const tooMany = [notes, observed, internal].some((list) => list.length > MAX_NOTES);
  return { notes, observed, internal, error: tooMany ? `Add up to ${MAX_NOTES} notes of each kind.` : null };
}
