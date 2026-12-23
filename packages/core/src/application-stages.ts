/**
 * Custom application stages (9.05): owner-defined pipeline labels layered
 * over the built-in lead statuses. A custom stage never replaces the
 * built-in status or its application-evidence rules — it is organisation
 * metadata the owner controls, like tags. Names are bounded, unique per
 * owner (case-insensitive) and cannot shadow a built-in status name, so a
 * lead's stage is never ambiguous.
 */

export const maxCustomApplicationStages = 20;
export const customStageNameMaxLength = 40;

const reservedStageNames = new Set([
  'saved',
  'applied',
  'interviewing',
  'offer',
  'rejected',
  'withdrawn',
  'archived',
]);

/** Normalised stage name, or null when empty, overlong or reserved. */
export function normalizeCustomStageName(value: string): string | null {
  const name = value.trim().replace(/\s+/g, ' ');
  // Characters, not UTF-16 units: a 21-emoji name is 21 characters, and the
  // API promises a 1-40 character bound. Control characters that whitespace
  // collapsing did not absorb (for example NUL) are refused outright.
  if (Array.from(name).length === 0 || Array.from(name).length > customStageNameMaxLength)
    return null;
  if (/\p{Cc}/u.test(name)) return null;
  // Invisible format characters (zero-width space, word joiner, BOM, soft
  // hyphen) and bidi controls: "Saved\u200b" renders exactly like the
  // built-in status while comparing unequal to it, and a bidi override can
  // visually reorder a name into another one. Joiners that Indic scripts
  // use (ZWNJ/ZWJ) stay allowed.
  if (/[\u00ad\u200b\u2060\ufeff\u202a-\u202e\u2066-\u2069]/u.test(name)) return null;
  if (reservedStageNames.has(name.toLowerCase())) return null;
  return name;
}

export interface CustomApplicationStage {
  id: string;
  name: string;
  position: number;
  leadCount: number;
  createdAt: Date;
}
