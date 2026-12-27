import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  interfaceLocaleTag,
  interfaceMessage,
  interfaceLocales,
  isInterfaceLocale,
  localizedApiErrorMessage,
  localizedAuthErrorMessage,
  localizedErrorDetail,
  localizedText,
  localizedValue,
  localizedValues,
  syncDocumentLanguage,
} from './locale.js';

test('interface locale validation accepts only the three approved languages', () => {
  assert.deepEqual(interfaceLocales, ['en', 'te', 'hi']);
  for (const locale of interfaceLocales) assert.equal(isInterfaceLocale(locale), true);
  for (const value of [undefined, null, '', 'fr', 'EN', 1, {}])
    assert.equal(isInterfaceLocale(value), false);
});

test('shared navigation and reminder messages are present for each supported language', () => {
  for (const locale of interfaceLocales) {
    assert.ok(localizedText(locale, 'jobs').length > 0);
    assert.ok(localizedText(locale, 'notifications').length > 0);
    assert.ok(localizedText(locale, 'reminderPrivacy').length > 0);
    const unread = interfaceMessage(locale, 'unreadNotifications');
    assert.equal(typeof unread, 'function');
    assert.ok(localizedText(locale, 'unreadNotifications', 2).includes('2'));
  }
  assert.notEqual(localizedText('en', 'jobs'), localizedText('te', 'jobs'));
  assert.notEqual(localizedText('en', 'jobs'), localizedText('hi', 'jobs'));
});

test('resume correction review copy is localized and names its selected source', () => {
  const keys = [
    'resumeReviewHeading',
    'resumeReviewDescription',
    'resumeReviewNotice',
    'resumeReviewUseField',
    'resumeReviewSource',
    'resumeReviewApply',
    'resumeReviewCancel',
    'resumeReviewInvalidField',
    'resumeReviewSelectedSource',
    'resumeReviewField_fullName',
    'resumeReviewField_techStack',
    'resumeReviewField_education',
    'resumeReviewField_experience',
  ] as const;
  for (const key of keys) {
    const translations = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      translations.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(translations).size, interfaceLocales.length, key);
  }
  assert.equal(
    localizedValue('en', 'resumeReviewSelectedSource', 'synthetic.docx'),
    'Selected resume: synthetic.docx',
  );
  assert.equal(localizedValue('en', 'resumeReviewCorrectField', 'Full Name'), 'Correct Full Name');
  assert.equal(
    localizedValue('te', 'resumeReviewCorrectField', 'పూర్తి పేరు'),
    'పూర్తి పేరు సరిచేయండి',
  );
  assert.equal(localizedValue('hi', 'resumeReviewCorrectField', 'पूरा नाम'), 'पूरा नाम सुधारें');
  assert.match(localizedValue('en', 'resumeReviewInvalidField', 'Skills'), /Skills/);
  assert.match(localizedValue('te', 'resumeReviewInvalidField', 'నైపుణ్యాలు'), /నైపుణ్యాలు/);
  assert.match(localizedValue('hi', 'resumeReviewInvalidField', 'कौशल'), /कौशल/);
});

test('resume comparison displays interpolation metacharacters literally', () => {
  assert.equal(
    localizedValue('en', 'resumeSyncCurrentValue', 'Engineer $& / $$'),
    'Current saved value: Engineer $& / $$',
  );
  assert.equal(
    localizedValue('en', 'resumeReviewSelectedSource', 'Role $$'),
    'Selected resume: Role $$',
  );
});

test('privacy notice acknowledgement copy does not imply acceptance in supported languages', () => {
  const label = (locale: (typeof interfaceLocales)[number]) =>
    [
      localizedText(locale, 'acknowledgePrivacyPrefix'),
      localizedValue(locale, 'privacyNoticeWithVersion', 'v1.0'),
      localizedText(locale, 'acknowledgePrivacySuffix'),
    ]
      .filter(Boolean)
      .join(' ');

  assert.equal(label('en'), 'I acknowledge the Privacy Notice (v1.0)');
  assert.equal(label('te'), 'నేను గోప్యతా నోటీసు (v1.0) ను గుర్తిస్తున్నాను');
  assert.equal(label('hi'), 'मैं गोपनीयता सूचना (v1.0) की प्राप्ति की पुष्टि करता/करती हूँ');
});

test('interview notification preference labels and safety notes are localized for each language', () => {
  const keys = [
    'notificationPreferencesHeading',
    'notificationPreferencesDescription',
    'notificationPreferencesLoading',
    'notificationPreferencesLoadError',
    'notificationPreferencesUnconfirmed',
    'notificationPreferencesConnection',
    'notificationReminderToggle',
    'notificationReminderNote',
    'notificationPreferenceSaving',
    'notificationPreferenceSaved',
    'notificationPreferenceReloaded',
    'retry',
  ] as const;

  for (const key of keys) {
    const translated = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      translated.every((message) => message.trim().length > 0),
      key,
    );
    assert.equal(new Set(translated).size, interfaceLocales.length, key);
  }
});

test('account-security controls have distinct translations and preserve interpolation values', () => {
  const keys = [
    'accountSecurity',
    'changeSignInEmail',
    'activeSessions',
    'optionalProductUpdates',
    'sessionSignOutAllConfirm',
    'emailChangeCodesSent',
  ] as const;
  for (const key of keys) {
    const values = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      values.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(values).size, interfaceLocales.length, key);
  }
  assert.equal(
    localizedValue('en', 'signOutDeviceConfirm', 'Laptop'),
    'Sign out Laptop? That device will need to sign in again.',
  );
  assert.equal(localizedValue('en', 'signOutDeviceLabel', 'Test device'), 'Sign out Test device');
  assert.equal(
    localizedValue('te', 'signOutDeviceConfirm', 'ల్యాప్‌టాప్'),
    'ల్యాప్‌టాప్ నుంచి సైన్ అవుట్ చేయాలా? ఆ పరికరం మళ్లీ సైన్ ఇన్ చేయాలి.',
  );
  assert.equal(localizedValue('hi', 'emailVerifiedOn', '22 Oct'), '22 Oct को ईमेल सत्यापित हुआ।');
  assert.equal(localizedValue('te', 'versionInParentheses', 'test-1'), ' (వెర్షన్ test-1)');
});

test('resume quality diagnostics are localized and preserve extracted character counts', () => {
  const keys = [
    'resumeQualityHeading',
    'resumeQualityDescription',
    'resumeQualitySkills',
    'resumeQualityExperience',
    'resumeQualityEducation',
    'resumeQualityDetected',
    'resumeQualityNotDetected',
    'resumeQualityGuidance',
  ] as const;

  for (const key of keys) {
    const translated = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      translated.every((message) => message.trim().length > 0),
      key,
    );
    assert.equal(new Set(translated).size, interfaceLocales.length, key);
  }
  assert.equal(
    localizedValue('en', 'resumeQualityCharacterCount', 120),
    '120 characters were extracted.',
  );
  assert.equal(localizedValue('te', 'resumeQualityCharacterCount', 120).includes('120'), true);
  assert.equal(localizedValue('hi', 'resumeQualityCharacterCount', 120).includes('120'), true);
});

test('account-security API error categories are localized with a generic unknown-status fallback', () => {
  for (const locale of interfaceLocales) {
    assert.ok(localizedApiErrorMessage(locale, 429).length > 0);
    assert.ok(localizedApiErrorMessage(locale, 503).length > 0);
    assert.ok(localizedApiErrorMessage(locale, 599).length > 0);
  }
  assert.notEqual(localizedApiErrorMessage('te', 503), localizedApiErrorMessage('hi', 503));
  assert.equal(localizedApiErrorMessage('en', 599), localizedText('en', 'apiErrorDefault'));
});

test('generic error detail copy is exact and never account-security specific', () => {
  // The browser acceptance checks assert these exact English strings at
  // converted error-detail sites (search export/cancel, save job, photo
  // upload, malformed/unknown deep links); a wording drift here must fail
  // in unit tests, not only in the browser suite.
  assert.equal(
    localizedErrorDetail('en', { status: 503 }),
    'The service is temporarily unavailable. Please try again shortly.',
  );
  assert.equal(localizedErrorDetail('en', { status: 400 }), 'Check the information and try again.');
  assert.equal(
    localizedErrorDetail('en', { status: 404 }),
    'This item is unavailable. It may have been removed.',
  );
  // localizedErrorDetail serves every surface, so the 404 copy must not
  // name the account-security screen it was first written for.
  for (const locale of interfaceLocales) {
    const detail = localizedErrorDetail(locale, { status: 404 })!;
    assert.ok(!detail.includes('account-security'), locale);
    assert.ok(!detail.includes('ఖాతా-భద్రత'), locale);
    assert.ok(!detail.includes('खाता-सुरक्षा'), locale);
  }
});

test('known conflict codes localise by code, with English matching the API client copy', () => {
  // English must stay byte-identical to CONFLICT_MESSAGES in api.ts, so a
  // conflict reads the same in English whichever path surfaces it.
  const conflicts = [
    [
      'PROFILE_REVISION_CONFLICT',
      'apiConflictProfileRevision',
      'This record changed in another session. Your edits have not been saved.',
    ],
    [
      'LEAD_REVISION_CONFLICT',
      'apiConflictLeadRevision',
      'This record changed in another session. Your edits have not been saved.',
    ],
    [
      'PROFILE_NOT_SAVED',
      'apiConflictProfileNotSaved',
      'Save your profile before enabling this option. Your edits are still here.',
    ],
    [
      'CLAIM_LIMIT_REACHED',
      'apiConflictClaimLimitReached',
      'Remove a verification claim before adding another. Your edits are still here.',
    ],
    [
      'MISSING_TARGET_ROLES',
      'apiConflictMissingTargetRoles',
      'Add target roles to your profile before starting this search.',
    ],
    [
      'IDEMPOTENCY_KEY_REUSED',
      'apiConflictIdempotencyKeyReused',
      'This request already completed with different details. Try again.',
    ],
    ['UPLOAD_CANCELLED', 'apiConflictUploadCancelled', 'This upload was already cancelled.'],
    [
      'UPLOAD_NOT_CANCELLABLE',
      'apiConflictUploadNotCancellable',
      'This upload can no longer be cancelled.',
    ],
    [
      'UPLOAD_VERSION_CONFLICT',
      'apiConflictUploadVersion',
      'This upload changed. Refresh and try again.',
    ],
    [
      'ACKNOWLEDGEMENT_REQUIRES_APPLICATION',
      'apiConflictAcknowledgementRequiresApplication',
      'Record the application before recording an employer acknowledgement.',
    ],
    [
      'SEARCH_STILL_ACTIVE',
      'apiConflictSearchStillActive',
      'Cancel the search before deleting it.',
    ],
  ] as const;
  for (const [code, key, english] of conflicts) {
    assert.equal(localizedText('en', key), english, code);
    assert.equal(localizedApiErrorMessage('en', 409, code), english, code);
    const values = interfaceLocales.map((locale) => localizedApiErrorMessage(locale, 409, code));
    assert.ok(
      values.every((value) => value.trim().length > 0),
      code,
    );
    assert.equal(new Set(values).size, interfaceLocales.length, code);
    for (const locale of interfaceLocales) {
      assert.equal(localizedApiErrorMessage(locale, 409, code), localizedText(locale, key), code);
      // The specific guidance replaces the generic 409, never repeats it.
      assert.notEqual(
        localizedApiErrorMessage(locale, 409, code),
        localizedApiErrorMessage(locale, 409),
        code,
      );
    }
  }
  // The regression this guards: the code used to be ignored entirely.
  assert.notEqual(
    localizedApiErrorMessage('te', 409, 'PROFILE_NOT_SAVED'),
    localizedApiErrorMessage('te', 409),
  );
});

test('an unknown or absent conflict code keeps the status behaviour unchanged', () => {
  for (const locale of interfaceLocales) {
    assert.equal(
      localizedApiErrorMessage(locale, 409, 'SOME_FUTURE_CODE'),
      localizedText(locale, 'apiError409'),
    );
    assert.equal(
      localizedApiErrorMessage(locale, 409, undefined),
      localizedText(locale, 'apiError409'),
    );
    assert.equal(
      localizedApiErrorMessage(locale, 599, 'SOME_FUTURE_CODE'),
      localizedText(locale, 'apiErrorDefault'),
    );
    assert.equal(localizedApiErrorMessage(locale, 429), localizedText(locale, 'apiError429'));
  }
  // Prototype property names are not conflict codes.
  for (const code of ['toString', 'constructor', '__proto__', 'profile_not_saved', '']) {
    assert.equal(
      localizedApiErrorMessage('en', 409, code),
      localizedText('en', 'apiError409'),
      code,
    );
  }
});

test('localizedErrorDetail reads status and code structurally and never echoes the message', () => {
  const conflict = Object.assign(new Error('English client copy that must not surface'), {
    status: 409,
    code: 'PROFILE_NOT_SAVED',
  });
  for (const locale of interfaceLocales) {
    const detail = localizedErrorDetail(locale, conflict);
    assert.equal(detail, localizedText(locale, 'apiConflictProfileNotSaved'));
    assert.ok(!detail!.includes('English client copy'));
  }
  assert.equal(localizedErrorDetail('te', { status: 503 }), localizedText('te', 'apiError503'));
  assert.equal(
    localizedErrorDetail('hi', { status: 409, code: 'SEARCH_STILL_ACTIVE' }),
    localizedText('hi', 'apiConflictSearchStillActive'),
  );
  // A non-string or unknown code falls back to the status message.
  assert.equal(
    localizedErrorDetail('en', { status: 409, code: 42 }),
    localizedText('en', 'apiError409'),
  );
  assert.equal(
    localizedErrorDetail('en', { status: 409, code: 'SOME_FUTURE_CODE' }),
    localizedText('en', 'apiError409'),
  );
  // Anything without a usable numeric status leaves the fallback to the caller.
  for (const error of [
    undefined,
    null,
    'failed',
    409,
    true,
    new Error('plain failure'),
    {},
    { code: 'PROFILE_NOT_SAVED' },
    { status: '409', code: 'PROFILE_NOT_SAVED' },
    { status: Number.NaN },
    { status: Number.POSITIVE_INFINITY },
    [],
  ]) {
    assert.equal(localizedErrorDetail('en', error), undefined, String(error));
  }
});

test('the public primary navigation label is localised for the header landmark', () => {
  assert.equal(localizedText('en', 'publicPrimaryNav'), 'Primary');
  const values = interfaceLocales.map((locale) => localizedText(locale, 'publicPrimaryNav'));
  assert.ok(values.every((value) => value.trim().length > 0));
  assert.equal(new Set(values).size, interfaceLocales.length);
  assert.match(localizedText('te', 'publicPrimaryNav'), /[\u0C00-\u0C7F]/);
  assert.match(localizedText('hi', 'publicPrimaryNav'), /[\u0900-\u097F]/);
});

test('job-search controls, empty states, and feedback labels have locale-specific copy', () => {
  const keys = [
    'searchHistoryHeading',
    'findYourNextRole',
    'searchSourcesLegend',
    'discoveryMode',
    'roleOrTechnology',
    'savedTargetRoles',
    'noSearchSelected',
    'searchReturnedNoResults',
    'jobDescriptionUnavailable',
    'reportPostingIssue',
    'feedbackSuspicious',
    'feedbackRecorded',
    'feedbackReportedForReview',
  ] as const;
  for (const key of keys) {
    const values = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      values.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(values).size, interfaceLocales.length, key);
  }
});

test('search pagination controls have distinct translations in every supported language', () => {
  const keys = [
    'searchResultPages',
    'searchPreviousPage',
    'searchNextPage',
    'searchPageLabel',
    'searchPageOf',
  ] as const;

  for (const key of keys) {
    const values = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      values.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(values).size, interfaceLocales.length, key);
  }
});

test('sign-in and one-time-code messages have parity and distinct translations across languages', () => {
  const keys = [
    'noticeRateLimited',
    'testModeBrandVersion',
    'secureEmailSignIn',
    'signInUnavailable',
    'couldNotRequestCode',
    'couldNotVerifyCode',
    'selectTestAccount',
    'chooseRoleToEnter',
    'sessionExpiredUnsaved',
    'roleAdmin',
    'roleCandidate',
    'adminWorkspaceDescription',
    'candidateWorkspaceDescription',
    'createCareerScopeAccount',
    'signInToCareerScope',
    'verifyEmailSignUp',
    'verifyEmailSignIn',
    'checkInboxForCode',
    'emailAddress',
    'sixDigitVerificationCode',
    'enterCodeHelp',
    'verifying',
    'verifyAndCreateAccount',
    'verifyAndSignIn',
    'sending',
    'resendCodeIn',
    'resendCode',
    'useDifferentEmail',
    'dateOfBirth',
    'ageScreenHelp',
    'legalNotices',
    'acceptTermsPrefix',
    'termsOfServiceWithVersion',
    'acknowledgePrivacyPrefix',
    'privacyNoticeWithVersion',
    'marketingOptInLabel',
    'sendVerificationCode',
    'signInExistingAccount',
    'createAnAccount',
    'noSignInMethod',
  ] as const;
  for (const key of keys) {
    const values = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      values.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(values).size, interfaceLocales.length, key);
  }
  assert.equal(localizedValue('en', 'resendCodeIn', 30), 'Resend code in 30s');
  assert.equal(localizedValue('te', 'resendCodeIn', 30), '30 సెకన్లలో కోడ్‌ను మళ్లీ పంపండి');
  assert.equal(localizedValue('hi', 'resendCodeIn', 30), '30 सेकंड में कोड फिर भेजें');
  assert.equal(
    localizedValue('en', 'termsOfServiceWithVersion', 'v1.0'),
    'Terms of Service (v1.0)',
  );
});

test('terms acceptance label puts the verb after the document in Telugu and Hindi', () => {
  const label = (locale: (typeof interfaceLocales)[number]) =>
    [
      localizedText(locale, 'acceptTermsPrefix'),
      localizedValue(locale, 'termsOfServiceWithVersion', 'v1.0'),
      localizedText(locale, 'acceptTermsSuffix'),
    ]
      .filter(Boolean)
      .join(' ');

  assert.equal(label('en'), 'I accept the Terms of Service (v1.0)');
  assert.equal(label('te'), 'నేను సేవా నిబంధనలు (v1.0) ను అంగీకరిస్తున్నాను');
  assert.equal(label('hi'), 'मैं सेवा की शर्तें (v1.0) स्वीकार करता/करती हूँ');
});

test('re-acceptance copy accepts the terms and only acknowledges the privacy notice', () => {
  assert.equal(
    localizedText('en', 'legalAcceptCheckbox'),
    'I have read and accept the current terms and acknowledge the privacy notice.',
  );
  assert.match(localizedText('te', 'legalAcceptCheckbox'), /అంగీకరిస్తున్నాను.*గుర్తిస్తున్నాను/);
  assert.match(localizedText('hi', 'legalAcceptCheckbox'), /स्वीकार.*प्राप्ति की पुष्टि/);
  for (const locale of interfaceLocales) {
    assert.ok(localizedText(locale, 'legalUpdatedBody').length > 0, locale);
    assert.ok(localizedText(locale, 'legalUpdatedTitle').length > 0, locale);
  }
});

test('authentication errors are localized by status, never the English client message', () => {
  // The English invalid-code text is the exact string the browser suite asserts.
  assert.equal(
    localizedAuthErrorMessage('en', 401),
    'The code is invalid or expired. Request a new code and try again.',
  );
  assert.equal(localizedAuthErrorMessage('en', 429), localizedText('en', 'noticeRateLimited'));
  assert.equal(
    localizedAuthErrorMessage('en', 503),
    localizedText('en', 'signInTemporarilyUnavailable'),
  );
  assert.equal(
    localizedAuthErrorMessage('en', 404),
    localizedText('en', 'signInTemporarilyUnavailable'),
  );
  assert.equal(localizedAuthErrorMessage('en', 599), localizedText('en', 'apiErrorDefault'));
  for (const status of [400, 401, 403, 404, 429, 503]) {
    const values = interfaceLocales.map((locale) => localizedAuthErrorMessage(locale, status));
    assert.ok(
      values.every((value) => value.trim().length > 0),
      String(status),
    );
    assert.equal(new Set(values).size, interfaceLocales.length, String(status));
  }
});

test('recovery and legal-acceptance messages have parity across languages', () => {
  const keys = [
    'recoveryVerify',
    'recoveryBack',
    'recoverySetupTitle',
    'recoverySetupIntro',
    'recoveryAddressLabel',
    'recoveryCodeLabel',
    'recoverySendCode',
    'recoveryConfirm',
    'recoveryRemove',
    'recoveryConfigured',
    'recoveryNotConfigured',
    'recoveryCooldown',
    'recoverySent',
    'recoveryFindTitle',
    'recoveryFindIntro',
    'recoveryFindStart',
    'recoverySignInButton',
    'recoveryRequestNote',
    'legalUpdatedTitle',
    'legalUpdatedBody',
    'legalTermsLink',
    'legalPrivacyLink',
    'legalAcceptCheckbox',
    'legalAcceptButton',
    'codeInvalidOrExpired',
    'signInTemporarilyUnavailable',
  ] as const;
  for (const key of keys) {
    const values = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      values.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(values).size, interfaceLocales.length, key);
  }
});

/**
 * Catalogue-wide coverage, parsed from the source so a key added to one
 * language without the others (or with a dropped `{value}` slot, or left in
 * English) fails here. TypeScript already requires the keys to exist; this
 * guards the content: non-empty, actually in the target script, placeholder
 * parity, and an expansion bound so te/hi copy cannot silently grow into
 * clipping-prone lengths. Brand and language names are the only entries
 * allowed to stay in Latin script.
 */
test('the whole catalogue is present, translated and placeholder-consistent in te/hi', () => {
  const source = readFileSync(fileURLToPath(new URL('./locale.ts', import.meta.url)), 'utf8');
  const catalogue = source.slice(
    source.indexOf('const messages = {'),
    source.indexOf('} as const;'),
  );
  const byLocale = new Map<string, Map<string, string>>();
  for (const locale of interfaceLocales) {
    const start = catalogue.indexOf(`\n  ${locale}: {`);
    assert.ok(start >= 0, `${locale} catalogue section`);
    const rest = catalogue.slice(start + 1);
    const next = rest.search(/\n  (?:en|te|hi): \{/);
    const section = next < 0 ? rest : rest.slice(0, next);
    const entries = new Map<string, string>();
    for (const match of section.matchAll(
      /^ {4}([A-Za-z0-9_]+):\s*(?:'((?:[^'\\]|\\.)*)'|`((?:[^`\\]|\\.)*)`|"((?:[^"\\]|\\.)*)")/gm,
    )) {
      assert.equal(entries.has(match[1]!), false, `${locale}.${match[1]} is duplicated`);
      entries.set(match[1]!, match[2] ?? match[3] ?? match[4] ?? '');
    }
    // Function-valued (plural) entries have no string literal; record the key.
    for (const match of section.matchAll(
      /^ {4}([A-Za-z0-9_]+):\s*\(count: number\) => `((?:[^`\\]|\\.)*)`/gm,
    )) {
      if (!entries.has(match[1]!)) entries.set(match[1]!, match[2]!);
    }
    byLocale.set(locale, entries);
  }
  const english = byLocale.get('en')!;
  assert.ok(english.size >= 300, `catalogue should be complete, found ${english.size} keys`);
  const latinOnly = new Set([
    // Proper nouns that stay in Latin form in every interface language.
    'brandName',
    'resumeReviewField_linkedin',
    'resumeReviewField_github',
    'english',
    'telugu',
    'hindi',
    'searchPageOf',
  ]);
  const scriptByLocale: Record<string, RegExp> = {
    te: /[\u0C00-\u0C7F]/,
    hi: /[\u0900-\u097F]/,
  };
  for (const locale of ['te', 'hi'] as const) {
    const entries = byLocale.get(locale)!;
    assert.deepEqual(
      [...entries.keys()].sort(),
      [...english.keys()].sort(),
      `${locale} must carry exactly the English key set`,
    );
    for (const [key, value] of entries) {
      const englishValue = english.get(key)!;
      if (englishValue.trim().length > 0) {
        assert.ok(value.trim().length > 0, `${locale}.${key} is empty`);
      }
      assert.equal(
        value.includes('{value}'),
        englishValue.includes('{value}'),
        `${locale}.${key} must keep the {value} slot of the English copy`,
      );
      if (!latinOnly.has(key) && value.trim().length > 0) {
        assert.match(value, scriptByLocale[locale]!, `${locale}.${key} is not in ${locale} script`);
      }
      if (englishValue.length >= 10) {
        assert.ok(
          value.length <= englishValue.length * 3,
          `${locale}.${key} expands ${englishValue.length} -> ${value.length} chars; check for clipping`,
        );
      }
    }
  }
});

test('document language syncs to the stored interface language for assistive technology', () => {
  const fakeDocument = { documentElement: { lang: 'en' } };
  const globals = globalThis as { document?: unknown };
  const previous = globals.document;
  globals.document = fakeDocument;
  try {
    syncDocumentLanguage('te');
    assert.equal(fakeDocument.documentElement.lang, 'te');
    syncDocumentLanguage('hi');
    assert.equal(fakeDocument.documentElement.lang, 'hi');
  } finally {
    if (previous === undefined) delete globals.document;
    else globals.document = previous;
  }
  assert.equal(interfaceLocaleTag('en'), 'en-IN');
  assert.equal(interfaceLocaleTag('te'), 'te-IN');
  assert.equal(interfaceLocaleTag('hi'), 'hi-IN');
  // Dates and numbers format through Intl with the interface tag, not the
  // browser default: the same instant renders in each language's conventions.
  const instant = new Date('2026-12-18T10:30:00.000Z');
  for (const locale of interfaceLocales) {
    const formatted = new Intl.DateTimeFormat(interfaceLocaleTag(locale), {
      dateStyle: 'medium',
      timeZone: 'Asia/Kolkata',
    }).format(instant);
    assert.ok(formatted.includes('2026'), `${locale}: ${formatted}`);
  }
});

test('career links and resume preview copy is localized with English unchanged', () => {
  const keys = [
    'careerLinksEyebrow',
    'careerLinksTitle',
    'careerLinksIntro',
    'careerLinksFindLabel',
    'careerLinksFilterPlaceholder',
    'careerLinksCategoryJobSources',
    'careerLinksCategoryCompanyCareers',
    'careerLinksCategoryPreparation',
    'careerLinksCategoryLearning',
    'careerLinksNoMatches',
    'resumeDocxPreviewOpen',
    'resumeDocxPreviewClose',
    'resumeDocxPreviewRegionLabel',
    'resumeDocxPreviewNote',
    'resumeDocxPreviewTextLabel',
    'resumePdfPreviewOpen',
    'resumePdfPreviewClose',
    'resumePdfPreviewLoading',
    'resumePdfPreviewUnavailable',
    'resumePdfPreviewPageReady',
    'resumePdfPreviewPagesLabel',
    'resumePdfPreviewPrevious',
    'resumePdfPreviewNext',
  ] as const;
  for (const key of keys) {
    const translations = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      translations.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(translations).size, interfaceLocales.length, key);
  }
  // English stays byte-identical to the copy these screens shipped with.
  assert.equal(localizedText('en', 'careerLinksTitle'), 'Career Links');
  assert.equal(localizedText('en', 'careerLinksFindLabel'), 'Find resources');
  assert.equal(localizedText('en', 'resumeDocxPreviewOpen'), 'Preview DOCX text');
  assert.equal(localizedText('en', 'resumePdfPreviewOpen'), 'Preview PDF');
  assert.equal(localizedText('en', 'resumePdfPreviewPrevious'), 'Previous PDF page');
  // Two-slot templates fill the count first, so a filter typed by the user
  // can never be mistaken for the count slot.
  const noMatches = (locale: (typeof interfaceLocales)[number], filter: string) =>
    localizedText(locale, 'careerLinksNoMatches')
      .replace('{count}', '8')
      .replace('{value}', () => filter);
  assert.equal(
    noMatches('en', 'no-such-resource'),
    'No resources match “no-such-resource”. Clear the search box above to see all 8 resources.',
  );
  assert.ok(noMatches('en', '{count}').includes('“{count}”'));
  assert.ok(noMatches('te', 'x').includes('8'));
  assert.ok(noMatches('hi', 'x').includes('8'));
  const pageReady = localizedText('en', 'resumePdfPreviewPageReady')
    .replace('{count}', '3')
    .replace('{value}', '2');
  assert.equal(
    pageReady,
    'Page 2 of 3 ready. Use the extracted text below for an accessible version.',
  );
});

test('dashboard copy is localized with English unchanged', () => {
  const keys = [
    'dashboardGreetingMorning',
    'dashboardGreetingAfternoon',
    'dashboardGreetingEvening',
    'dashboardUpdatedJustNow',
    'dashboardUpdatedMinutesAgo',
    'dashboardUpdatedHoursAgo',
    'dashboardRefreshing',
    'dashboardRefresh',
    'dashboardHeroEyebrow',
    'dashboardHeroSubtext',
    'dashboardHeroSubtextSecondary',
    'dashboardUpdateResume',
    'dashboardSavedJobs',
    'dashboardApplied',
    'dashboardJobsInLastSearch',
    'dashboardRunSearchHint',
    'dashboardBestMatch',
    'dashboardStatCouldNotLoad',
    'dashboardRecommendedTitle',
    'dashboardViewAllJobs',
    'dashboardRecommendedEmpty',
    'dashboardRecommendedError',
    'dashboardRecommendedNoScored',
    'dashboardMatchPercent',
    'dashboardViewDetails',
    'dashboardRecentActivity',
    'dashboardActivityError',
    'dashboardActivityEmpty',
    'dashboardActivitySearched',
    'dashboardActivitySaved',
    'dashboardActivityUpdatedResume',
    'dashboardTopSkillsTitle',
    'dashboardTopSkillsEmptyRun',
    'dashboardTopSkillsError',
    'dashboardTopSkillsNone',
    'dashboardRecentSearches',
    'dashboardRecentSearchesError',
    'dashboardRecentSearchesErrorDetail',
    'dashboardRecentSearchesEmpty',
    'dashboardCareerProgress',
    'dashboardCheckResumeUploaded',
    'dashboardCheckSkillsAdded',
    'dashboardCheckPreferencesSet',
    'dashboardCheckAppliedRole',
    'dashboardImproveProfile',
    'dashboardProfileCompleteness',
    'dashboardCompletenessBasis',
    'dashboardCompletenessError',
    'dashboardCompletenessNote',
    'dashboardCompleteProfile',
    'dashboardCompletenessContact',
    'dashboardCompletenessLocation',
    'dashboardCompletenessBackground',
    'dashboardCompletenessTargetRole',
    'dashboardCompletenessSkills',
    'dashboardAssistantLabel',
    'dashboardAssistantTitle',
    'dashboardAssistantNotAvailable',
    'dashboardAssistantBody',
    'dashboardQuickActions',
    'dashboardSearchJobs',
    'dashboardViewSavedJobs',
    'dashboardTrackApplications',
    'dashboardExploreResources',
    'dashboardProTipLabel',
    'dashboardProTipBody',
    'dashboardCompleteProfileShort',
    'dashboardFooterQuote',
    'dashboardRunStatusCompleted',
    'dashboardRunStatusPartial',
    'dashboardRunStatusFailed',
    'dashboardRunStatusCancelled',
    'dashboardRunStatusRunning',
    'dashboardRunStatusQueued',
  ] as const;
  for (const key of keys) {
    const translations = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      translations.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(translations).size, interfaceLocales.length, key);
  }
  // English stays byte-identical to the copy the dashboard shipped with.
  assert.equal(localizedText('en', 'dashboardGreetingMorning'), 'Good morning!');
  assert.equal(localizedText('en', 'dashboardHeroEyebrow'), 'Your private workspace');
  assert.equal(localizedText('en', 'dashboardRecommendedTitle'), 'Recommended jobs for you');
  assert.equal(localizedText('en', 'dashboardCareerProgress'), 'Your career progress');
  assert.equal(localizedText('en', 'dashboardAssistantLabel'), 'AI career assistant');
  assert.equal(localizedText('en', 'dashboardAssistantTitle'), 'AI Career Assistant');
  assert.equal(
    localizedText('en', 'dashboardFooterQuote'),
    '"A smarter way to a brighter future."',
  );
  assert.equal(localizedText('en', 'dashboardRunStatusCompleted'), 'completed');
  // Slots fill through functions/count-first so user-entered titles,
  // companies and queries can never be mistaken for a slot.
  const searched = localizedText('en', 'dashboardActivitySearched').replace(
    '{value}',
    () => '{value}',
  );
  assert.equal(searched, 'Searched for "{value}"');
  const saved = localizedText('en', 'dashboardActivitySaved')
    .replace('{count}', () => 'Acme')
    .replace('{value}', () => '{count} role');
  assert.equal(saved, 'Saved {count} role at Acme');
  assert.equal(
    localizedText('en', 'dashboardUpdatedMinutesAgo').replace('{value}', '5'),
    'Updated 5m ago',
  );
  assert.equal(localizedText('en', 'dashboardMatchPercent').replace('{value}', '87'), '87% match');
  for (const locale of ['te', 'hi'] as const) {
    assert.ok(localizedText(locale, 'dashboardActivitySaved').includes('{count}'));
    assert.ok(localizedText(locale, 'dashboardActivitySaved').includes('{value}'));
  }
});

test('interview organizer and preparation copy is localized with English unchanged', () => {
  const keys = [
    'interviewOrganizerLabel',
    'interviewOrganizerIntro',
    'interviewAddRound',
    'interviewRoundsRefreshError',
    'interviewRoundsLoadError',
    'interviewRetryRounds',
    'interviewLoadingRounds',
    'interviewFormatVideoValue',
    'interviewFormatPhoneValue',
    'interviewFormatOnsiteValue',
    'interviewFormatOtherValue',
    'interviewFormatVideo',
    'interviewFormatPhone',
    'interviewFormatOnsite',
    'interviewFormatOther',
    'interviewStatusScheduledValue',
    'interviewStatusCompletedValue',
    'interviewStatusCancelledValue',
    'interviewStatusScheduled',
    'interviewStatusCompleted',
    'interviewStatusCancelled',
    'interviewInterviewer',
    'interviewChecklistLabel',
    'interviewChecklistDone',
    'interviewChecklistToDo',
    'interviewReminderSaved',
    'interviewResumeAttached',
    'interviewEditRound',
    'interviewRoundsEmpty',
    'interviewAddRoundTitle',
    'interviewEditRoundTitle',
    'interviewRoundName',
    'interviewDateTime',
    'interviewTimeZone',
    'interviewFormat',
    'interviewStatus',
    'interviewContacts',
    'interviewContactName',
    'interviewContactRole',
    'interviewContactEmail',
    'interviewRemoveContact',
    'interviewAddContact',
    'interviewChecklist',
    'interviewCompletedItem',
    'interviewRemoveItem',
    'interviewNewItem',
    'interviewAddItem',
    'interviewReminderOptional',
    'interviewReminderNote',
    'interviewAttachResumes',
    'interviewPdfResume',
    'interviewDocxResume',
    'interviewNotes',
    'interviewRoundChanged',
    'interviewSaveError',
    'interviewSaving',
    'interviewSaveRound',
    'interviewCancel',
    'interviewInvalidDateTime',
    'interviewInvalidCalendarDateTime',
    'interviewLocalTimeMissing',
    'interviewLocalTimeTwice',
    'interviewReminderBefore',
    'interviewFollowUpActionNeeded',
    'interviewCheckDetails',
    'preparationEyebrow',
    'preparationHeading',
    'preparationEditProfile',
    'preparationPreparing',
    'preparationPrepareError',
    'preparationPrepareErrorDetail',
    'preparationRetainDetail',
    'preparationRulesNoProfile',
    'preparationRulesRevision',
    'preparationSaveProfileEmpty',
    'preparationReviewChecklist',
    'preparationNotAssessed',
    'preparationNeedsReview',
    'preparationClarifyProfile',
    'preparationInterviewPractice',
    'preparationAssessmentLimits',
    'preparationEvidenceLabel',
    'preparationAnswerKindWhyThisRole',
    'preparationAnswerKindRelevantExperience',
    'preparationAnswerKindNoticePeriod',
    'preparationAnswerKindSalaryExpectation',
    'preparationAnswerKindStrengths',
  ] as const;
  for (const key of keys) {
    const translations = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      translations.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(translations).size, interfaceLocales.length, key);
  }
  // English stays byte-identical to the copy these screens shipped with,
  // including the lowercase format/status values shown on a saved round.
  assert.equal(localizedText('en', 'interviewOrganizerLabel'), 'Interview organizer');
  assert.equal(localizedText('en', 'interviewAddRound'), 'Add round');
  assert.equal(localizedText('en', 'interviewFormatVideoValue'), 'video');
  assert.equal(localizedText('en', 'interviewStatusScheduledValue'), 'scheduled');
  assert.equal(localizedText('en', 'interviewSaveRound'), 'Save round');
  assert.equal(localizedText('en', 'preparationHeading'), 'Resume & Interview Prep');
  assert.equal(localizedText('en', 'preparationAnswerKindWhyThisRole'), 'why-this-role');
  // The interviewer label follows the contact count in every language.
  assert.equal(localizedText('en', 'interviewInterviewer', 1), 'Interviewer');
  assert.equal(localizedText('en', 'interviewInterviewer', 2), 'Interviewers');
  // User-entered titles fill the slot through a function, so typed text
  // can never be mistaken for the slot itself.
  assert.equal(
    localizedText('en', 'interviewChecklistLabel').replace('{value}', () => '{value}'),
    '{value} preparation checklist',
  );
  assert.equal(
    localizedText('en', 'preparationRulesRevision').replace('{value}', '3'),
    'Rules-based review | Saved profile revision 3',
  );
  for (const locale of ['te', 'hi'] as const) {
    assert.ok(localizedText(locale, 'interviewReminderSaved').includes('{value}'));
    assert.ok(localizedText(locale, 'preparationPrepareErrorDetail').includes('{value}'));
  }
});

test('saved-leads and applications copy is localized with English unchanged', () => {
  const keys = [
    'leadStatusSaved',
    'leadStatusApplied',
    'leadStatusInterviewing',
    'leadStatusOffer',
    'leadStatusRejected',
    'leadStatusWithdrawn',
    'leadStatusArchived',
    'savedLeadResume',
    'savedLeadResumePdf',
    'savedLeadResumeDocx',
    'saveJobSaving',
    'saveJobLabel',
    'saveJobRemovedOpen',
    'saveJobSavedRemove',
    'saveJobOpenArchived',
    'saveJobOpenSaved',
    'saveJobButton',
    'saveJobSavedUndo',
    'saveJobUndone',
    'saveJobError',
    'saveJobUndoError',
    'savedLeadDetailsLabel',
    'savedLeadLocationNotProvided',
    'savedLeadPostedOn',
    'savedLeadLatestStatusChange',
    'savedLeadOpenPosting',
    'savedLeadPostingUnavailable',
    'savedLeadEditNotes',
    'savedLeadAddNote',
    'savedLeadJobDetailsLabel',
    'savedLeadJobDetailsHeading',
    'savedLeadJobTitle',
    'savedLeadCompany',
    'savedLeadLocation',
    'savedLeadNotProvided',
    'savedLeadPosted',
    'savedLeadSource',
    'savedLeadRecordedSources',
    'savedLeadTimelineLabel',
    'savedLeadTimelineHeading',
    'savedLeadTimelineSubtitle',
    'savedLeadLoadingHistory',
    'savedLeadTimelineError',
    'savedLeadNoStatusChanges',
    'savedLeadLatestRecorded',
    'savedLeadStatusRecorded',
    'savedLeadStatusChangedFromTo',
    'savedLeadStatusChangedTo',
    'savedLeadRevision',
    'savedLeadNotesAlsoChanged',
    'savedLeadEvidenceAlsoUpdated',
    'savedLeadTagsAlsoUpdated',
    'savedLeadShowOlder',
    'savedLeadOlderHistory',
    'savedLeadTimezoneNote',
    'savedLeadEvidenceLabel',
    'savedLeadEvidenceHeading',
    'savedLeadEvidenceNote',
    'savedLeadMethod',
    'savedLeadReportedTime',
    'savedLeadConfirmationReported',
    'savedLeadNotRecorded',
    'savedLeadConfirmationReceived',
    'savedLeadConfirmationNone',
    'savedLeadEvidenceSource',
    'savedLeadCandidateConfidence',
    'savedLeadConfidenceLowValue',
    'savedLeadConfidenceMediumValue',
    'savedLeadConfidenceHighValue',
    'savedLeadNoEvidence',
    'savedLeadActionsLabel',
    'savedLeadActionsHeading',
    'savedLeadStatus',
    'savedLeadChangeStatusConfirm',
    'savedLeadRecordApplication',
    'savedLeadAddEvidence',
    'savedLeadArchiveConfirm',
    'savedLeadArchive',
    'savedLeadRestoreConfirm',
    'savedLeadRestore',
    'savedLeadSaveError',
    'savedLeadDiscardReloadConfirm',
    'savedLeadDiscardReload',
    'savedLeadRecordHeading',
    'savedLeadRecordNote',
    'savedLeadApplicationMethod',
    'savedLeadMethodDefault',
    'savedLeadAppliedAt',
    'savedLeadConfirmationQuestion',
    'savedLeadConfirmationReceivedOption',
    'savedLeadConfirmationNoneOption',
    'savedLeadEvidenceSourceOptional',
    'savedLeadConfidenceQuestion',
    'savedLeadConfidenceLow',
    'savedLeadConfidenceMedium',
    'savedLeadConfidenceHigh',
    'savedLeadRecording',
    'savedLeadRecordApplied',
    'savedLeadCancel',
    'savedLeadMatchEvidenceLabel',
    'savedLeadDescriptionLabel',
    'savedLeadDescriptionHeading',
    'savedLeadDescriptionUnavailable',
    'savedLeadDocuments',
    'savedLeadResumesError',
    'savedLeadResumesRetain',
    'savedLeadRetryResumes',
    'savedLeadResumeUploaded',
    'savedLeadResumeClarification',
    'savedLeadNoResume',
    'savedLeadTagsLabel',
    'savedLeadYourTags',
    'savedLeadCurrentTagsLabel',
    'savedLeadTagsField',
    'savedLeadTagsHelp',
    'savedLeadSaveTags',
    'savedLeadNotesLabel',
    'savedLeadNotesHeading',
    'savedLeadNotesField',
    'savedLeadNotesPlaceholder',
    'savedLeadSaveNotes',
    'savedLeadInsightsLabel',
    'savedLeadInsightsHeading',
    'savedLeadNotAvailableYet',
    'savedLeadInsightsUnavailable',
    'savedLeadDiscardConfirm',
    'savedLeadBackToSearch',
    'savedLeadsHeading',
    'savedLeadStatusGroupLabel',
    'savedLeadLoadingLeads',
    'savedLeadLoadApplicationsError',
    'savedLeadLoadSavedError',
    'savedLeadRetryLeads',
    'savedLeadEmptyJobsSibling',
    'savedLeadEmptyJobs',
    'savedLeadEmptyLeadsSibling',
    'savedLeadEmptyLeads',
    'savedLeadOpenSavedJobs',
    'savedLeadListLabel',
    'savedLeadMatchPercent',
    'savedLeadRetryMore',
    'savedLeadMore',
    'savedLeadLoadMoreError',
    'savedLeadSelect',
    'savedLeadLoadingLead',
    'savedLeadOpenError',
    'savedLeadRetryLead',
  ] as const;
  for (const key of keys) {
    const translations = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      translations.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(translations).size, interfaceLocales.length, key);
  }
  // English stays byte-identical to the copy these screens shipped with,
  // including the lowercase confidence values and the status labels the
  // browser journeys select by name.
  assert.equal(localizedText('en', 'savedLeadsHeading'), 'Saved Leads');
  assert.equal(localizedText('en', 'saveJobButton'), 'Save Job');
  assert.equal(localizedText('en', 'saveJobOpenSaved'), 'Open Saved Lead');
  assert.equal(localizedText('en', 'leadStatusSaved'), 'Saved');
  assert.equal(localizedText('en', 'leadStatusInterviewing'), 'Interviewing');
  assert.equal(localizedText('en', 'savedLeadConfidenceMediumValue'), 'medium');
  assert.equal(localizedText('en', 'savedLeadMethodDefault'), 'Employer website');
  assert.equal(localizedText('en', 'savedLeadSelect'), 'Select a lead.');
  assert.equal(
    localizedValues('en', 'savedLeadStatusChangedFromTo', ['Saved', 'Applied']),
    'Changed from Saved to Applied',
  );
  assert.equal(
    localizedValues('en', 'savedLeadEmptyJobsSibling', ['Saved', 'Archived']),
    'No jobs with status \u201cSaved\u201d. That is this status filter only \u2014 \u201cArchived\u201d has jobs; choose it above to see them.',
  );
  // Two-slot filling is one pass: a substituted value that itself looks
  // like the second slot is never refilled by the second value.
  assert.equal(
    localizedValues('en', 'savedLeadResumeUploaded', ['{value2}', '1 Jan 2027']),
    '{value2} \u2014 uploaded 1 Jan 2027',
  );
  for (const locale of ['te', 'hi'] as const) {
    assert.ok(localizedText(locale, 'savedLeadStatusChangedFromTo').includes('{value}'));
    assert.ok(localizedText(locale, 'savedLeadStatusChangedFromTo').includes('{value2}'));
    assert.ok(localizedText(locale, 'savedLeadEmptyLeads').includes('{value}'));
  }
});

test('profile editor copy is localized with English unchanged', () => {
  const keys = [
    'profileSegmentStudent',
    'profileSegmentFresher',
    'profileSegmentExperienced',
    'profileStepContact',
    'profileStepContactDescription',
    'profileStepBackground',
    'profileStepBackgroundDescription',
    'profileStepPreferences',
    'profileStepPreferencesDescription',
    'profileStepApplication',
    'profileStepApplicationDescription',
    'profileStepAccessibility',
    'profileStepAccessibilityDescription',
    'profilePictureSaved',
    'profilePictureRemoved',
    'profileSelectEmploymentType',
    'profileMaxValues',
    'profileMaxEntries',
    'profileEntryTooLong',
    'profileCurrencyCodeInvalid',
    'profilePhotoTypeError',
    'profilePhotoSizeError',
    'profilePhotoUpdateError',
    'profileSaveError',
    'profileDiscardConfirm',
    'profileReplaceDraftConfirm',
    'profileLoadError',
    'profileLoading',
    'profileSaved',
    'profileSetupProgress',
    'profileStepStatus',
    'profileSaveTogetherNotice',
    'profilePicture',
    'profilePictureHelp',
    'profileUploading',
    'profileUploadPicture',
    'profileRemoving',
    'profileRemovePicture',
    'profileCareerStage',
    'profileChooseStage',
    'profileGraduationYear',
    'profileEducationHelp',
    'profileWorkExperience',
    'profileExperienceHelp',
    'profileProjectsHelp',
    'profileSegmentStudentHint',
    'profileSegmentFresherHint',
    'profileSegmentExperiencedHint',
    'profileSegmentHint',
    'profileJobPreferences',
    'profileTargetRoles',
    'profilePreferredLocations',
    'profileMinimumSalary',
    'profileCurrencyCode',
    'profileCurrencyPlaceholder',
    'profileSalaryHelp',
    'profileExcludedKeywords',
    'profileExcludedCompanies',
    'profileRemoteOnly',
    'profileEmploymentTypes',
    'profileApplicationDetails',
    'profileApplicationNote',
    'profileCurrentCompensation',
    'profileExpectedCompensation',
    'profileAvailability',
    'profileAvailabilityImmediate',
    'profileAvailabilityNotice',
    'profilePreferNotToSay',
    'profileNoticePeriod',
    'profileNoticePeriodHelp',
    'profilePreferredContact',
    'profileNoPreference',
    'profileYearsExperience',
    'profileYearsExperienceHelp',
    'profileWillingToRelocate',
    'profileReduceMotion',
    'profileReduceMotionHelp',
    'profileBack',
    'profileContinue',
    'profileSaving',
    'profileSaveFinish',
    'profileSave',
    'profileDiscardReload',
    'profileHeading',
    'profileBackToSearch',
  ] as const;
  for (const key of keys) {
    const translations = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      translations.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(translations).size, interfaceLocales.length, key);
  }
  // English stays byte-identical to the copy this screen shipped with,
  // including the heading and save button the browser journeys select
  // by name and the lowercase step titles in the guided setup.
  assert.equal(localizedText('en', 'profileHeading'), 'Candidate Profile');
  assert.equal(localizedText('en', 'profileSave'), 'Save Profile');
  assert.equal(localizedText('en', 'profileStepPreferences'), 'Job preferences');
  assert.equal(localizedText('en', 'profileJobPreferences'), 'Job Preferences');
  assert.equal(localizedText('en', 'profileLoading'), 'Loading profile...');
  assert.equal(localizedText('en', 'profileCurrencyPlaceholder'), 'INR');
  assert.equal(localizedValue('en', 'profileMaxValues', 25), 'Enter no more than 25 values.');
  assert.equal(
    localizedValues('en', 'profileStepStatus', [2, 5, 'Your background']),
    'Step 2 of 5: Your background',
  );
  // Three-slot filling is one pass: a substituted value that itself
  // looks like a later slot is never refilled by a later value.
  assert.equal(
    localizedValues('en', 'profileStepStatus', ['{value2}', 5, 'Contact']),
    'Step {value2} of 5: Contact',
  );
  for (const locale of ['te', 'hi'] as const) {
    assert.ok(localizedText(locale, 'profileStepStatus').includes('{value}'));
    assert.ok(localizedText(locale, 'profileStepStatus').includes('{value2}'));
    assert.ok(localizedText(locale, 'profileStepStatus').includes('{value3}'));
    assert.ok(localizedText(locale, 'profileMaxValues').includes('{value}'));
  }
});

test('resume panel and profile privacy claims copy is localized with English unchanged', () => {
  const keys = [
    'resumePanelFieldFullName',
    'resumePanelFieldEmail',
    'resumePanelFieldPhone',
    'resumePanelFieldLocation',
    'resumePanelFieldLinkedin',
    'resumePanelFieldGithub',
    'resumePanelFieldPortfolio',
    'resumePanelFieldSkills',
    'resumePanelFieldTitles',
    'resumePanelFieldYears',
    'resumePanelDraftNone',
    'resumePanelDraftLegend',
    'resumePanelDraftHelp',
    'resumePanelDraftReview',
    'resumePanelSelectToReview',
    'resumePanelFileSizeError',
    'resumePanelUploadFailed',
    'resumePanelGeneral',
    'resumePanelLabel',
    'resumePanelUnknownTime',
    'resumePanelLabelRef',
    'resumePanelHeading',
    'resumePanelRefreshError',
    'resumePanelLoadError',
    'resumePanelLoading',
    'resumePanelUploadsUnavailable',
    'resumePanelFileLabel',
    'resumePanelTargetRole',
    'resumePanelTargetRoleHint',
    'resumePanelNewVersionOf',
    'resumePanelNewSeries',
    'resumePanelContinueFrom',
    'resumePanelUpload',
    'resumePanelChooseFileFirst',
    'resumePanelNoneUploaded',
    'resumePanelFilterLabel',
    'resumePanelAll',
    'resumePanelStatusQueued',
    'resumePanelStatusUploading',
    'resumePanelStatusCancelling',
    'resumePanelStatusParsed',
    'resumePanelStatusRejected',
    'resumePanelRecover',
    'resumePanelRetryCleanup',
    'resumePanelCancelUpload',
    'resumePanelCancelConfirm',
    'resumePanelDelete',
    'resumePanelDeleteLabel',
    'resumePanelDeleteConfirm',
    'resumePanelDeleteError',
    'resumePanelRecovering',
    'resumePanelRecoverError',
    'resumePanelCancelling',
    'resumePanelCancelError',
    'resumePanelNoCompleteFile',
    'resumePanelLoadingOne',
    'resumePanelLoadOneError',
    'resumePanelRetrying',
    'resumePanelRetryDetails',
    'resumePanelProcessing',
    'resumePanelInvalidDocument',
    'resumePanelProcessingFailed',
    'resumePanelReady',
    'resumePanelDownloadOriginal',
    'resumePanelVersionName',
    'resumePanelCorrectFields',
    'resumePanelExtractedText',
    'resumePanelExtractedTextLabel',
    'privacyClaimTypeEducation',
    'privacyClaimTypeEmployment',
    'privacyClaimTypeCertification',
    'privacyClaimTypeIdentityDocument',
    'privacyClaimTypeProfileLink',
    'privacyClaimTypeOther',
    'privacyClaimUpdated',
    'privacyClaimAdded',
    'privacyClaimRemoved',
    'privacyVisibilitySaved',
    'privacyVisibilityHeading',
    'privacyVisibilityIntro',
    'privacyVisibilityPrivate',
    'privacyVisibilityRecruiters',
    'privacyVisibilityPublic',
    'privacyClaimsHeading',
    'privacyClaimsIntro',
    'privacyClaimsLoading',
    'privacyClaimsLoadError',
    'privacyClaimsNone',
    'privacyClaimNotVerified',
    'privacyClaimEdit',
    'privacyClaimDelete',
    'privacyClaimTypeLabel',
    'privacyClaimIssuer',
    'privacyClaimIssuerPlaceholder',
    'privacyClaimReference',
    'privacyClaimReferencePlaceholder',
    'privacyClaimDate',
    'privacyClaimSave',
    'privacyClaimAdd',
    'privacyClaimCancelEdit',
  ] as const;
  for (const key of keys) {
    const translations = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      translations.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(translations).size, interfaceLocales.length, key);
  }
  // English stays byte-identical to the copy these sections shipped
  // with, including the heading, upload and claim controls the browser
  // journeys select by name and the lowercase resume status values.
  assert.equal(localizedText('en', 'resumePanelHeading'), 'Resume');
  assert.equal(localizedText('en', 'resumePanelUpload'), 'Upload resume');
  assert.equal(localizedText('en', 'resumePanelStatusParsed'), 'parsed');
  assert.equal(localizedText('en', 'privacyVisibilityHeading'), 'Profile visibility');
  assert.equal(localizedText('en', 'privacyClaimsHeading'), 'Verification claims');
  assert.equal(localizedText('en', 'privacyClaimNotVerified'), 'Claimed — not verified');
  assert.equal(
    localizedValues('en', 'resumePanelLabel', ['General resume', 2, '2026-12-21 09:00:00 UTC']),
    'General resume · Version 2 · Uploaded 2026-12-21 09:00:00 UTC',
  );
  assert.equal(
    localizedValues('en', 'resumePanelContinueFrom', ['Frontend Engineer', 3]),
    'Frontend Engineer · continue from version 3',
  );
  assert.equal(
    localizedValue('en', 'resumePanelDeleteConfirm', 'General resume'),
    'Delete General resume and its extracted text? Saved profile fields will remain.',
  );
  // Slot filling is one pass: a substituted value that itself looks
  // like a later slot is never refilled by a later value.
  assert.equal(
    localizedValues('en', 'resumePanelLabel', ['{value2}', 2, 'today']),
    '{value2} · Version 2 · Uploaded today',
  );
  for (const locale of ['te', 'hi'] as const) {
    assert.ok(localizedText(locale, 'resumePanelLabel').includes('{value}'));
    assert.ok(localizedText(locale, 'resumePanelLabel').includes('{value2}'));
    assert.ok(localizedText(locale, 'resumePanelLabel').includes('{value3}'));
    assert.ok(localizedText(locale, 'resumePanelDeleteLabel').includes('{value}'));
    assert.ok(localizedText(locale, 'resumePanelProcessing').includes('{value}'));
  }
});

test('job search, resume corrections, matching, shell and brand copy is localized with English unchanged', () => {
  const keys = [
    'brandNavCompactLabel',
    'matchingEyebrow',
    'matchingHeading',
    'matchingIntro',
    'matchingScoreHeading',
    'matchingScoreIntro',
    'matchingLimitsHeading',
    'matchingLimitMissing',
    'matchingLimitExcluded',
    'matchingLimitSnippet',
    'matchingLimitRules',
    'matchingLimitChanges',
    'matchingBackLink',
    'matchDimension_skills',
    'matchDimension_title',
    'matchDimension_seniority',
    'matchDimension_experience',
    'matchDimension_education',
    'matchDimension_location',
    'matchDimension_industry',
    'matchDimension_compensation',
    'matchDimension_recency',
    'matchingDimension_skills',
    'matchingDimension_title',
    'matchingDimension_seniority',
    'matchingDimension_experience',
    'matchingDimension_education',
    'matchingDimension_location',
    'matchingDimension_industry',
    'matchingDimension_compensation',
    'matchingDimension_recency',
    'resumeCorrectionField_fullName',
    'resumeCorrectionField_email',
    'resumeCorrectionField_phone',
    'resumeCorrectionField_location',
    'resumeCorrectionField_linkedin',
    'resumeCorrectionField_github',
    'resumeCorrectionField_portfolio',
    'resumeCorrectionField_techStack',
    'resumeCorrectionField_titles',
    'resumeCorrectionField_yearsOfExperience',
    'resumeCorrectionField_education',
    'resumeCorrectionField_experience',
    'resumeCorrectionNone',
    'resumeCorrectionLegend',
    'resumeCorrectionIntro',
    'resumeCorrectionUndecided',
    'resumeCorrectionAccepted',
    'resumeCorrectionEdited',
    'resumeCorrectionRejected',
    'resumeCorrectionCorrectedLabel',
    'resumeCorrectionCorrectedLabelPerLine',
    'resumeCorrectionInvalid',
    'resumeCorrectionSave',
    'resumeCorrectionSaved',
    'resumeCorrectionSaveError',
    'searchSourcesLabel',
    'searchDownloadJson',
    'searchCancel',
    'searchCancelConfirm',
    'searchExportError',
    'searchDownloadStarted',
    'searchInProgress',
    'searchFailed',
    'searchFailedDetail',
    'searchPartialResults',
    'searchSourceOutcomesLabel',
    'searchOutcomeAccepted',
    'searchOutcomeComplete',
    'searchOutcomeEmpty',
    'searchOutcomeTimeout',
    'searchOutcomeInvalidResponse',
    'searchOutcomePermissionPending',
    'searchOutcomeSuspended',
    'searchOutcomeFailed',
    'searchOutcomeLimited',
    'searchRetryFailedSources',
    'searchFilterResults',
    'searchMatchPercent',
    'searchNotScored',
    'searchOpenPosting',
    'searchRunStatus_queued',
    'searchRunStatus_running',
    'searchRunStatus_completed',
    'searchRunStatus_partial',
    'searchRunStatus_failed',
    'searchRunStatus_cancelled',
  ] as const;
  for (const key of keys) {
    const translations = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      translations.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(translations).size, interfaceLocales.length, key);
  }
  // The brand name is a proper noun: identical in every interface
  // language, but still catalogue copy rather than a literal in the UI.
  for (const locale of interfaceLocales)
    assert.equal(localizedText(locale, 'brandName'), 'CareerScope');
  // English stays byte-identical to the shipped copy, including the
  // headings and controls the browser journeys select by name, the
  // lowercase run-status and source-outcome values, and the match
  // dimension labels the shared definitions carry.
  assert.equal(localizedText('en', 'brandNavCompactLabel'), 'CareerScope, compact');
  assert.equal(localizedText('en', 'matchingHeading'), 'How job matching works');
  assert.equal(localizedText('en', 'matchingBackLink'), 'Return to job discovery');
  assert.equal(localizedText('en', 'matchDimension_skills'), 'Skills');
  assert.equal(localizedText('en', 'matchDimension_title'), 'Role title');
  assert.equal(localizedText('en', 'matchDimension_industry'), 'Industry fit');
  assert.equal(localizedText('en', 'matchDimension_recency'), 'Freshness');
  assert.equal(localizedText('en', 'resumeCorrectionField_fullName'), 'Full name');
  assert.equal(localizedText('en', 'resumeCorrectionField_titles'), 'Role titles');
  assert.equal(localizedText('en', 'resumeCorrectionLegend'), 'Correct parsed fields');
  assert.equal(localizedText('en', 'resumeCorrectionSave'), 'Save corrections');
  assert.equal(localizedText('en', 'searchSourcesLabel'), 'Search sources');
  assert.equal(localizedText('en', 'searchDownloadJson'), 'Download all results as JSON');
  assert.equal(localizedText('en', 'searchCancelConfirm'), 'Cancel this search?');
  assert.equal(localizedText('en', 'searchInProgress'), 'Search in progress');
  assert.equal(localizedText('en', 'searchRetryFailedSources'), 'Retry failed sources');
  assert.equal(localizedText('en', 'searchFilterResults'), 'Filter results');
  assert.equal(localizedText('en', 'searchNotScored'), 'Not scored');
  assert.equal(localizedText('en', 'searchOpenPosting'), 'Open Posting');
  assert.equal(localizedText('en', 'searchRunStatus_completed'), 'completed');
  assert.equal(localizedText('en', 'searchOutcomeComplete'), 'complete');
  assert.equal(localizedText('en', 'searchOutcomeLimited'), 'collection limit reached');
  assert.equal(localizedValue('en', 'searchMatchPercent', 87), '87% match');
  assert.equal(localizedValue('en', 'searchOutcomeAccepted', 12), '12 accepted');
  assert.equal(
    localizedValue('en', 'resumeCorrectionCorrectedLabel', 'full name'),
    'Corrected full name',
  );
  assert.equal(
    localizedValue('en', 'resumeCorrectionCorrectedLabelPerLine', 'skills'),
    'Corrected skills, one entry per line',
  );
  assert.equal(
    localizedValue('en', 'resumeCorrectionInvalid', 'email'),
    'Enter a valid email value, or choose another decision.',
  );
  // Slot filling never rescans a substituted value: text that itself
  // looks like a slot marker stays literal.
  assert.equal(localizedValue('en', 'searchOutcomeAccepted', '{value}'), '{value} accepted');
  for (const locale of ['te', 'hi'] as const) {
    assert.ok(localizedText(locale, 'searchMatchPercent').includes('{value}'));
    assert.ok(localizedText(locale, 'searchOutcomeAccepted').includes('{value}'));
    assert.ok(localizedText(locale, 'resumeCorrectionCorrectedLabel').includes('{value}'));
    assert.ok(localizedText(locale, 'resumeCorrectionInvalid').includes('{value}'));
  }
});

test('skills and AI assistant copy is localized and honest about AI being off', () => {
  const keys = [
    'skillsTitle',
    'skillsIntro',
    'skillsLoading',
    'skillsLoadError',
    'skillsEmpty',
    'skillsInsightsLink',
    'assistantTitle',
    'assistantIntro',
    'assistantLoading',
    'assistantStatusTitle',
    'assistantStatusOff',
    'assistantStatusOn',
    'assistantStatusUnknown',
    'assistantStatusLoading',
    'assistantToolsTitle',
    'assistantBulletBody',
    'assistantBulletLink',
    'assistantPrepBody',
    'assistantPrepLink',
    'assistantEmailBody',
    'assistantEmailLink',
    'assistantMatchingBody',
    'assistantNoAutoApply',
  ] as const;
  for (const key of keys) {
    const translations = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      translations.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(translations).size, interfaceLocales.length, key);
  }
  assert.match(localizedText('en', 'assistantIntro'), /no chat assistant/);
  assert.match(localizedText('en', 'assistantStatusOff'), /AI help is off/);
  assert.match(localizedText('en', 'assistantNoAutoApply'), /never applies/);
  assert.match(localizedText('en', 'skillsIntro'), /no courses/);
});

test('compensation breakdown copy is localized in all three languages', () => {
  const keys = [
    'compensationBase',
    'compensationBonus',
    'compensationEquity',
    'compensationOther',
    'compensationNotQuantified',
    'compensationPerYear',
    'compensationTotal',
  ] as const;
  for (const key of keys) {
    const translations = interfaceLocales.map((locale) => localizedText(locale, key));
    assert.ok(
      translations.every((value) => value.trim().length > 0),
      key,
    );
    assert.equal(new Set(translations).size, interfaceLocales.length, key);
  }
  assert.equal(localizedText('en', 'compensationBase'), 'Base');
  assert.equal(localizedText('en', 'compensationNotQuantified'), 'not quantified');
});

test('admin content copy carries no process wording in any language', () => {
  for (const locale of interfaceLocales) {
    const note = localizedText(locale, 'adminContentNote');
    assert.ok(note.length > 0);
    assert.doesNotMatch(note, /code[- ]review|కోడ్ సమీక్ష|कोड-समीक्षित/i);
  }
});

test('sign-in closed note is sign-in copy in every language, not product-page copy', () => {
  for (const locale of interfaceLocales) {
    const note = localizedText(locale, 'signInClosedNote');
    assert.ok(note.length > 0);
    assert.notEqual(note, localizedText(locale, 'publicClosedNote'));
  }
  assert.match(localizedText('en', 'signInClosedNote'), /already have access/);
  assert.match(localizedText('en', 'signInClosedNote'), /one-time code/);
  assert.doesNotMatch(localizedText('en', 'signInClosedNote'), /does not collect/);
  const signInPage = readFileSync(
    fileURLToPath(new URL('../app/sign-in/page.tsx', import.meta.url)),
    'utf8',
  );
  assert.ok(signInPage.includes("t('signInClosedNote')"));
  assert.ok(!signInPage.includes("t('publicClosedNote')"));
});

test('features closing CTA never links to the features page itself', () => {
  const publicPage = readFileSync(
    fileURLToPath(new URL('../components/public-page.tsx', import.meta.url)),
    'utf8',
  );
  assert.ok(publicPage.includes("currentPath === '/features'"));
  assert.ok(publicPage.includes('href="/how-it-works"'));
  const featuresPage = readFileSync(
    fileURLToPath(new URL('../app/features/page.tsx', import.meta.url)),
    'utf8',
  );
  assert.ok(featuresPage.includes('currentPath="/features"'));
});
