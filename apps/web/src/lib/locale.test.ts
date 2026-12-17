import assert from 'node:assert/strict';
import test from 'node:test';
import {
  interfaceMessage,
  interfaceLocales,
  isInterfaceLocale,
  localizedApiErrorMessage,
  localizedAuthErrorMessage,
  localizedText,
  localizedValue,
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
