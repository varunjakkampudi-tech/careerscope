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
  if (name.length === 0 || name.length > customStageNameMaxLength) return null;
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
