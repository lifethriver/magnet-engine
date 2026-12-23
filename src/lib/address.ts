/**
 * How the report addresses the reader. Doctors are "Dr. <Last name>", never
 * their first name. Doctors object to a first-name greeting from someone they
 * don't know, and these reports go to people who don't know the owner yet.
 *
 * Decided in code, not by the AI, so it can't drift. Pure, exported for tests.
 */

/** Credentials that make someone a doctor, as people write them after their name. */
const DOCTOR_CREDENTIAL = /^(md|do|dds|dmd|dc|dpm|od|nmd|mbbs|mbchb|dvm|phd)$/;
/** In a headline only unambiguous ones count: "DC" there is as likely to be Washington, DC. */
const HEADLINE_CREDENTIAL = /^(md|dds|dmd|dpm|nmd|mbbs|dvm)$/;
/** Credentials and suffixes that are not part of a last name. */
const SUFFIX = /^(md|do|dds|dmd|dc|dpm|od|nmd|nd|mbbs|mbchb|dvm|phd|mba|mph|ms|msc|ma|facs|faad|facp|faafp|fapm|frcs|frcsc|rn|np|pa|pa-c|bsn|aprn|cpa|jr|sr|ii|iii|iv|esq)$/;
/** Roles that make someone a doctor when they hold them, not when they work for one. */
const DOCTOR_ROLE = /\b(physician|surgeon|dermatologist|dentist|orthodontist|periodontist|endodontist|prosthodontist|chiropractor|ophthalmologist|optometrist|podiatrist|veterinarian|cardiologist|oncologist|gynecologist|urologist|anesthesiologist|psychiatrist|pediatrician|internist|radiologist)\b/i;
/** Words that mean the person supports a doctor (a manager, a nurse) rather than being one. */
const STAFF_ROLE = /\b(manager|assistant|coordinator|nurse|hygienist|injector|aesthetician|esthetician|receptionist|front desk|administrator|marketing|director of|office|recruiter|consultant|sales|rep\b|representative|billing|scheduler|technician|tech\b)/i;

function words(text: string): string[] {
  return text
    .replace(/[(),]/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/\.+$/, "").trim())
    .filter(Boolean);
}

const bare = (word: string) => word.toLowerCase().replace(/\./g, "");
/** "Do" and "Ma" are common last names, so a credential only counts written in capitals ("DO", "M.D."), PhD in any case. */
const capitals = (word: string) => word === word.toUpperCase() || /^ph\.?d\.?$/i.test(word);
const isCredential = (word: string) => DOCTOR_CREDENTIAL.test(bare(word)) && capitals(word);
const isSuffix = (word: string) => /^(jr|sr|ii|iii|iv|esq)$/.test(bare(word)) || (SUFFIX.test(bare(word)) && capitals(word));

/**
 * "Dr. <Last name>" when the name or headline shows a doctor, otherwise null.
 * "Dana Brooks, DO" → "Dr. Brooks"; "Dr. Jane Smith MD FACS" → "Dr. Smith";
 * headline "Board-certified dermatologist" → "Dr. <last>"; "Office Manager for a plastic surgeon" → null.
 */
export function doctorAddress(fullName: string | null | undefined, headline: string | null | undefined): string | null {
  if (!fullName) return null;
  const nameWords = words(fullName);
  const credentialInName = nameWords.slice(1).some(isCredential);
  const drInName = nameWords.length > 0 && /^dr$/i.test(bare(nameWords[0]));
  const head = headline ?? "";
  const headWords = words(head.split(/[|•·]/)[0] ?? "");
  const credentialInHeadline = headWords.slice(0, 6).some((w) => HEADLINE_CREDENTIAL.test(bare(w)) && w === w.toUpperCase());
  const roleInHeadline = DOCTOR_ROLE.test(head) && !STAFF_ROLE.test(head);
  if (!credentialInName && !drInName && !credentialInHeadline && !roleInHeadline) return null;

  const core = nameWords.filter((w, index) => !(index === 0 && /^dr$/i.test(bare(w))) && !(index > 0 && isSuffix(w)));
  const last = core.length > 1 ? core[core.length - 1] : null;
  if (!last || last.length < 2) return null;
  const tidy = last === last.toUpperCase() || last === last.toLowerCase() ? last.charAt(0).toUpperCase() + last.slice(1).toLowerCase() : last;
  return `Dr. ${tidy}`;
}

/** The name the report uses: "Dr. <Last>" for doctors, else the AI's first name, else null. */
export function readerAddress(aiName: string | null, fullName: string | null | undefined, headline: string | null | undefined): string | null {
  const doctor = doctorAddress(fullName, headline);
  if (doctor) return doctor;
  if (aiName && /^dr\.?\s/i.test(aiName)) {
    const last = aiName.replace(/^dr\.?\s+/i, "").trim().split(/\s+/).pop();
    return last ? `Dr. ${last.slice(0, 40)}` : null;
  }
  return aiName?.trim().split(/\s+/)[0]?.slice(0, 40) || null;
}
