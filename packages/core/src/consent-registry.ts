/**
 * Consent registry (12.17): one owner-scoped view of the consent states that
 * actually exist in stored records — the latest marketing-consent event,
 * recruiter discoverability consent, the scheduled-discovery opt-in and the
 * saved notification channel switches — plus how each one is revoked through
 * its existing endpoint. A missing record is reported as `not_recorded`,
 * never inferred from defaults, and mailbox integration is reported as
 * `not_available` because no such consent exists to grant or revoke.
 * Account/data deletion is not a consent state; the registry only names the
 * existing erasure-request route so the settings screen can point to it.
 */

/** Every consent the registry can report, in display order. */
export const consentIds = [
  'marketing',
  'recruiter_discoverability',
  'scheduled_discovery',
  'notification_channels',
  'mailbox_integration',
] as const;
export type ConsentId = (typeof consentIds)[number];

/**
 * `granted` / `not_granted` come from a stored record; `not_recorded` means
 * no record exists for this owner; `not_available` means the product has no
 * such consent at all.
 */
export type ConsentState = 'granted' | 'not_granted' | 'not_recorded' | 'not_available';

/** The existing endpoint that revokes a consent, with the exact request body. */
export interface ConsentRevokeAction {
  method: 'POST' | 'PUT';
  path: string;
  body: Record<string, unknown>;
  /**
   * Whether revoking through this endpoint can succeed right now. False when
   * nothing is granted, and for recruiter discoverability while the recruiter
   * portal flag is off (that endpoint refuses before touching the database).
   */
  available: boolean;
}

/** Saved notification channel switches, exactly as stored. */
export interface ConsentNotificationChannels {
  interview: { inApp: boolean; email: boolean };
  jobMatch: { inApp: boolean; email: boolean };
  application: { inApp: boolean; email: boolean };
  recruiter: { inApp: boolean; email: boolean };
}

export interface ConsentRegistryEntry {
  id: ConsentId;
  state: ConsentState;
  /** When the stored record was last written; null when nothing is recorded. */
  recordedAt: string | null;
  /** Marketing-consent document version; null for every other consent. */
  version: string | null;
  /** Notification channel switches; null unless preferences were saved. */
  channels: ConsentNotificationChannels | null;
  /** How to revoke, or null when no revocation endpoint exists. */
  revoke: ConsentRevokeAction | null;
}

export interface ConsentRegistry {
  consents: ConsentRegistryEntry[];
  /** Existing erasure-request route; deletion itself is an admin-reviewed request. */
  deletion: ConsentRevokeAction;
}

/** Stored facts the API reads for the owner; null means no such record exists. */
export interface ConsentRegistryInput {
  marketing: { accepted: boolean; version: string; recordedAt: Date } | null;
  recruiter: { discoverable: boolean; withdrawnAt: Date | null; updatedAt: Date } | null;
  /** While false, the recruiter-consent endpoint refuses, so revocation is unavailable. */
  recruiterPortalEnabled: boolean;
  /** Null when the owner has no saved profile row yet. */
  scheduledDiscovery: { enabled: boolean } | null;
  notifications: { channels: ConsentNotificationChannels; updatedAt: Date } | null;
}

const iso = (value: Date): string => value.toISOString();

/** Builds the registry from stored facts only; nothing is inferred or defaulted. */
export function buildConsentRegistry(input: ConsentRegistryInput): ConsentRegistry {
  const marketingState: ConsentState = !input.marketing
    ? 'not_recorded'
    : input.marketing.accepted
      ? 'granted'
      : 'not_granted';
  const recruiterGranted =
    input.recruiter !== null &&
    input.recruiter.discoverable &&
    input.recruiter.withdrawnAt === null;
  const recruiterState: ConsentState = !input.recruiter
    ? 'not_recorded'
    : recruiterGranted
      ? 'granted'
      : 'not_granted';
  const scheduledState: ConsentState = !input.scheduledDiscovery
    ? 'not_recorded'
    : input.scheduledDiscovery.enabled
      ? 'granted'
      : 'not_granted';
  const anyChannelOn =
    input.notifications !== null &&
    Object.values(input.notifications.channels).some((kind) => kind.inApp || kind.email);
  const notificationState: ConsentState = !input.notifications
    ? 'not_recorded'
    : anyChannelOn
      ? 'granted'
      : 'not_granted';
  return {
    consents: [
      {
        id: 'marketing',
        state: marketingState,
        recordedAt: input.marketing ? iso(input.marketing.recordedAt) : null,
        version: input.marketing?.version ?? null,
        channels: null,
        revoke: {
          method: 'POST',
          path: '/api/account/marketing-consent',
          body: { optIn: false },
          available: marketingState === 'granted',
        },
      },
      {
        id: 'recruiter_discoverability',
        state: recruiterState,
        recordedAt: input.recruiter ? iso(input.recruiter.updatedAt) : null,
        version: null,
        channels: null,
        revoke: {
          method: 'PUT',
          path: '/api/account/recruiter-consent',
          body: { discoverable: false },
          available: recruiterState === 'granted' && input.recruiterPortalEnabled,
        },
      },
      {
        id: 'scheduled_discovery',
        state: scheduledState,
        // The opt-in column carries no timestamp of its own, so none is claimed.
        recordedAt: null,
        version: null,
        channels: null,
        revoke: {
          method: 'PUT',
          path: '/api/profile/scheduled-discovery',
          body: { enabled: false },
          available: scheduledState === 'granted',
        },
      },
      {
        id: 'notification_channels',
        state: notificationState,
        recordedAt: input.notifications ? iso(input.notifications.updatedAt) : null,
        version: null,
        channels: input.notifications?.channels ?? null,
        revoke: {
          method: 'PUT',
          path: '/api/notifications/preferences',
          body: {
            kinds: {
              interview: { inApp: false, email: false },
              jobMatch: { inApp: false, email: false },
              application: { inApp: false, email: false },
              recruiter: { inApp: false, email: false },
            },
          },
          available: notificationState === 'granted',
        },
      },
      {
        id: 'mailbox_integration',
        state: 'not_available',
        recordedAt: null,
        version: null,
        channels: null,
        revoke: null,
      },
    ],
    deletion: {
      method: 'POST',
      path: '/api/account/privacy-requests',
      body: { type: 'erasure' },
      available: true,
    },
  };
}
