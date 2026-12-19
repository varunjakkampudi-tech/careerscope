/** Interface language (English, Telugu, Hindi): message catalogue, stored preference and React hook. Used by every component. */

import { useEffect, useSyncExternalStore } from 'react';

export const interfaceLocales = ['en', 'te', 'hi'] as const;
type InterfaceLocale = (typeof interfaceLocales)[number];

// Key under which the chosen language is stored in localStorage.
const localeStorageKey = 'careerscope:interface-language';

// Message catalogue per locale. Entries are strings or functions of a count (plurals); `{value}` marks a substitution slot.
const messages = {
  en: {
    recoveryVerify: 'Sign in with recovery code',
    recoveryBack: 'Back to sign in',
    legalUpdatedTitle: 'Our terms have been updated',
    legalUpdatedBody:
      'Review the current terms and privacy notice, then accept the terms and acknowledge the privacy notice to continue.',
    legalTermsLink: 'Terms of service',
    legalPrivacyLink: 'Privacy notice',
    legalAcceptCheckbox:
      'I have read and accept the current terms and acknowledge the privacy notice.',
    legalAcceptButton: 'Accept and continue',
    recoverySetupTitle: 'Recovery address',
    recoverySetupIntro:
      'Add a second address to recover your account if you lose access to your sign-in email. Recovery sign-in is available 72 hours after you confirm it.',
    recoveryAddressLabel: 'Recovery email address',
    recoveryCodeLabel: 'Six-digit code',
    recoverySendCode: 'Send confirmation code',
    recoveryConfirm: 'Confirm recovery address',
    recoveryRemove: 'Remove recovery address',
    recoveryConfigured: 'A recovery address is confirmed.',
    recoveryNotConfigured: 'No recovery address is set.',
    recoveryCooldown:
      'Recovery sign-in is not yet available. It opens 72 hours after confirmation.',
    recoverySent: 'If the address can be used, check its inbox for a code.',
    recoveryFindTitle: 'Recover access',
    recoveryFindIntro:
      'If you no longer have access to your sign-in email, sign in with the recovery address you confirmed.',
    recoveryFindStart: 'Can’t access your email?',
    recoverySignInButton: 'Send recovery code',
    recoveryRequestNote:
      'If recovery is available for this account, check its recovery address for a code.',
    dashboard: 'Dashboard',
    jobs: 'Jobs',
    applications: 'Applications',
    saved: 'Saved',
    resume: 'Resume',
    resumeReviewHeading: 'Review extracted information',
    resumeReviewDescription:
      'Correct each value you want to use and select its checkbox. Unselected fields will not replace your profile information.',
    resumeSyncDescription:
      'Choose which values from this resume version should update your saved profile. Your saved values are shown for comparison; nothing changes until you save your profile.',
    resumeSyncUseField: 'Use this value to update my profile',
    resumeSyncConflictPolicy:
      'Your choice applies only to the selected resume version and checked fields. If the profile changed elsewhere, the save is rejected and you can reload before trying again.',
    resumeSyncCurrentValue: 'Current saved value: {value}',
    resumeSyncEmptyValue: '(empty)',
    resumeReviewNotice:
      'Resume extraction can be wrong. Work and education details are your claims and are not independently verified. Nothing is saved until you review and save your profile.',
    resumeReviewEmpty: 'No profile fields were extracted from this resume.',
    resumeReviewUseField: 'Use this corrected value in my profile draft',
    resumeReviewCorrectField: 'Correct {value}',
    resumeReviewInvalidField:
      'Check the value or entries for {value} and correct the highlighted limits.',
    resumeReviewField_fullName: 'Full Name',
    resumeReviewSource: 'View source text',
    resumeReviewSelectedSource: 'Selected resume: {value}',
    resumeReviewApply: 'Use selected fields in profile draft',
    resumeSyncApply: 'Apply selected values to profile',
    resumeReviewCancel: 'Cancel review',
    resumeReviewDiscardConfirm: 'Discard these resume corrections?',
    resumeReviewField_email: 'Email',
    resumeReviewField_phone: 'Phone',
    resumeReviewField_location: 'Location',
    resumeReviewField_linkedin: 'LinkedIn',
    resumeReviewField_github: 'GitHub',
    resumeReviewField_portfolio: 'Portfolio',
    resumeReviewField_techStack: 'Skills',
    resumeReviewField_titles: 'Job titles',
    resumeReviewField_yearsOfExperience: 'Years of experience',
    resumeReviewField_education: 'Education claims',
    resumeReviewField_experience: 'Work experience claims',
    skills: 'Skills',
    insights: 'Insights',
    aiAssistant: 'AI Assistant',
    careerResources: 'Career Resources',
    settings: 'Settings',
    preparation: 'Preparation',
    soon: 'Soon',
    unavailable: 'Not yet available in CareerScope',
    brandTagline: 'Discover · Prepare · Grow',
    motivationTitle: 'Small Steps, Big Opportunities',
    motivationBody: 'Your next chapter is closer than you think.',
    signedIn: 'Signed in',
    privateWorkspace: 'Private, single-owner workspace.',
    searchJobs: 'Search jobs in your workspace',
    switchLight: 'Switch to light theme',
    switchDark: 'Switch to dark theme',
    signOut: 'Sign out',
    confirmSignOut: 'Sign out?',
    skipContent: 'Skip to content',
    notifications: 'Notifications',
    unreadNotifications: (count: number) => `Notifications, ${count} unread`,
    reminderPrivacy:
      'Notifications appear here without private details. Open the linked item to see more.',
    loadingNotifications: 'Loading notifications…',
    notificationsError: 'Notifications could not be loaded.',
    retry: 'Retry',
    noReminders: 'No notifications yet.',
    upcomingInterview: 'You have an upcoming interview round.',
    notificationJobMatch: 'A new job matches your profile.',
    notificationApplicationReminder: 'An application has not moved in a while.',
    notificationSecurity: 'There is an update to your account security.',
    notificationDigestItem: 'You have updates waiting.',
    notificationGeneric: 'You have a new update.',
    notificationMatchPercent: (count: number) => `${count}% match`,
    viewJobs: 'View jobs',
    openApplication: 'Open application',
    markRead: 'Mark as read',
    notificationPreferencesHeading: 'Notification preferences',
    notificationPreferencesDescription:
      'Choose which notifications you receive in CareerScope and by email, and when.',
    notificationPreferencesLoading: 'Loading preferences…',
    notificationPreferencesLoadError: 'Notification preferences could not be loaded',
    notificationPreferencesUnconfirmed:
      'The saved value is not confirmed. Reload it before making another change.',
    notificationPreferencesConnection: 'Check your connection and try again.',
    notificationReminderToggle: 'Show upcoming interview reminders in CareerScope',
    notificationReminderNote:
      'Changes affect new notifications only. Existing notifications remain in your list.',
    notificationKindInterview: 'Interview reminders',
    notificationKindJobMatch: 'Job-match alerts',
    notificationKindApplication: 'Application reminders',
    notificationChannelInApp: 'In CareerScope',
    notificationChannelEmail: 'Email',
    notificationEmailNote:
      'Email goes to your verified account address and is sent only when email delivery is configured for this deployment. Push notifications are not available.',
    notificationSecurityNote:
      'Account security notices always appear in CareerScope and by email; they cannot be turned off.',
    notificationLocaleLabel: 'Notification language',
    notificationTimeZoneLabel: 'Time zone for quiet hours and digests',
    notificationQuietHoursToggle: 'Quiet hours for email',
    notificationQuietHoursStart: 'Quiet from',
    notificationQuietHoursEnd: 'Quiet until',
    notificationDigestLabel: 'Job-match and application email',
    notificationDigestImmediate: 'Send as they happen',
    notificationDigestDaily: 'One daily digest',
    notificationDigestTime: 'Digest time',
    notificationThresholdLabel: 'Minimum job-match score (%)',
    notificationThresholdHelp:
      'Job-match alerts use scheduled discovery results at or above this score.',
    notificationPreferenceSaving: 'Saving notification preference…',
    notificationPreferenceSaved: 'Notification preference saved.',
    notificationPreferenceReloaded: 'Current preference reloaded from the server.',
    languageHeading: 'Interface language',
    languageLabel: 'Choose interface language',
    languageHelp:
      'This preference translates workspace navigation, notification controls, Account Security, and selected job-search controls. Many screens remain in English.',
    english: 'English',
    telugu: 'తెలుగు',
    hindi: 'हिन्दी',
    languageSaved: 'Language preference saved on this device.',
    languageSavedThisPage:
      'Browser storage is unavailable. This preference remains active until this page is refreshed or closed.',
    sessionExpired: 'Your session expired. Unsaved changes will be lost. Continue to sign in?',
    loading: 'Loading…',
    loadingWorkspace: 'Loading workspace…',
    workspaceUnavailable: 'Workspace unavailable',
    localServiceError: 'Could not reach the local service.',
    searchHistoryHeading: 'Search History',
    loadingSearchHistory: 'Loading searches…',
    searchHistoryErrorTitle: 'Could not load your search history',
    searchHistoryErrorDetail: 'Check your connection and try again.',
    noSearchHistory: 'No searches yet.',
    searchHistoryLabel: 'Search history',
    sourceHealthHeading: 'Recent source outcomes',
    sourceHealthScope:
      'Based on your last 50 searches; this does not show live provider availability.',
    sourceHealthNone: 'No source outcomes recorded in recent searches.',
    sourceHealthObservations: 'Recorded observations',
    sourceHealthCompleted: 'completed',
    sourceHealthEmpty: 'no results',
    sourceHealthFailed: 'failed',
    sourceHealthPermissionPending: 'permission pending',
    sourceHealthAccepted: 'Accepted across searches (may include repeats)',
    sourceHealthLatest: 'Latest',
    sourceHealthLatestRun: 'Search run time',
    sourceHealthLatestDuration: 'Latest collection time',
    searchWorkspaceEyebrow: 'Search Workspace',
    findYourNextRole: 'Find Your Next Role',
    searchSourcesLegend: 'Sources',
    checkingApprovedSources: 'Checking approved job sources…',
    sourceAvailabilityError:
      'Job-source availability could not be checked. Retry after the connection is restored.',
    sourcePermissionPending:
      'Job discovery is unavailable until the selected source has an approved, current permission profile.',
    noApprovedSources: 'No job sources are currently available.',
    jobSourcesErrorTitle: 'Could not load job sources.',
    discoveryMode: 'Discovery mode',
    roleOrTechnology: 'Role or technology',
    savedTargetRoles: 'Saved target roles',
    searchButton: 'Search',
    searchStarting: 'Starting search…',
    searchConnectionError: 'Check your connection and try again.',
    searchStartError: 'Could not start that search',
    searchCancelError: 'Could not cancel that search',
    searchResultsError: 'Could not load these results',
    noSearchSelected: 'No search selected',
    startOrChooseSearch: 'Start a search above, or pick a previous one from Search History.',
    loadingSearchResults: 'Loading results…',
    noJobsFound: 'No jobs found',
    noMatchingJobs: 'No matching jobs',
    searchReturnedNoResults: 'This search returned no results. Try different keywords or sources.',
    noResultsMatchFilter: 'Nothing in this search matches your filter. Try clearing it.',
    clearSearchFilter: 'Clear filter',
    rerunWithCurrentProfile: 'Run again with current profile',
    rerunWithCurrentProfileHint:
      'Starts a separate search. The previous run stays in your history. If you have a saved profile, the new search uses it and any available parsed résumé.',
    searchResultPages: 'Search result pages',
    searchPreviousPage: 'Previous page',
    searchNextPage: 'Next page',
    searchPageLabel: 'Page',
    searchPageOf: 'of',
    jobClaimedDateChanged:
      'The posting date was reported as newer in a later search. This does not confirm a new vacancy.',
    jobFirstObserved: 'First seen in your searches',
    jobLastObserved: 'Last seen in your searches',
    sourceUnavailable: 'This source is not currently available.',
    jobDescriptionUnavailable: 'Description not available.',
    reportPostingIssue: 'Report a posting issue',
    chooseFeedbackReason: 'Choose a reason',
    feedbackIrrelevant: 'Not relevant to me',
    feedbackDuplicate: 'Duplicate posting',
    feedbackIncorrect: 'Posting details are incorrect',
    feedbackUnavailable: 'Posting is no longer available',
    feedbackSuspicious: 'Posting seems suspicious',
    savingFeedback: 'Saving…',
    updateFeedback: 'Update feedback',
    sendFeedback: 'Send feedback',
    feedbackSaveError: 'Could not save feedback. Please try again.',
    feedbackRecorded:
      'Your feedback was recorded. It does not change the posting or application status.',
    accountSecurity: 'Account security',
    backToSearch: 'Back to search',
    emailVerifiedOn: 'Email verified on {value}.',
    emailVerificationNotRecorded: 'Email verification is not recorded.',
    changeSignInEmail: 'Change sign-in email',
    currentEmail: 'Current email',
    notAvailable: 'Not available',
    newEmailAddress: 'New email address',
    sendingVerificationCodes: 'Sending verification codes…',
    sendVerificationCodes: 'Send verification codes',
    enterBothEmailCodes:
      'Enter each six-digit code. Both addresses must be verified before the change takes effect.',
    codeSentToCurrentEmail: 'Code sent to current email',
    currentEmailVerified: 'Current email verified',
    verifyCurrentEmail: 'Verify current email',
    codeSentToNewEmail: 'Code sent to new email',
    newEmailVerified: 'New email verified',
    verifyNewEmail: 'Verify new email',
    emailChangeCodesSent: 'Codes were sent to your current and new email addresses.',
    emailAddressUpdated:
      'Email address updated. The previous address received a verification notice.',
    currentAddressVerified: 'Current address verified. Now verify the new address.',
    newAddressVerified: 'New address verified. Now verify the current address.',
    sessionSignOutAllConfirm: 'Sign out all other sessions? This session will stay signed in.',
    otherSessionsSignedOut: 'Other sessions signed out. This session remains signed in.',
    signOutDeviceConfirm: 'Sign out {value}? That device will need to sign in again.',
    signOutDeviceLabel: 'Sign out {value}',
    deviceSignedOut: '{value} signed out.',
    pleaseTryAgain: 'Please try again.',
    pleaseTryConnection: 'Please try again when your connection is available.',
    apiError400: 'Check the information and try again.',
    apiError401:
      'The session or verification is no longer valid. Sign in again or request a new code.',
    apiError403: 'This action is not permitted.',
    apiError404: 'This account-security option is unavailable.',
    apiError409: 'This information changed or could not be updated. Refresh and try again.',
    apiError413: 'The submitted information is too large.',
    apiError429: 'Too many requests. Try again shortly.',
    apiError503: 'The service is temporarily unavailable. Please try again shortly.',
    apiError507: 'Resume storage is full. Remove an unneeded completed resume or try again later.',
    apiErrorDefault: 'Request failed. Please try again.',
    resumeUploadChanged:
      'This upload changed while it was being saved. Check your resume list, then upload again if needed.',
    resumeCancelUnavailable:
      'This upload can no longer be cancelled. Refresh to see its current status.',
    resumeQualityHeading: 'Resume quality check',
    resumeQualityDescription:
      'These checks show what the parser recognized. They do not verify accuracy or completeness.',
    resumeQualityCharacterCount: '{value} characters were extracted.',
    resumeQualityContact: 'Contact details',
    resumeQualitySectionsDetected: 'Parser detected something in {value} sections.',
    resumeQualityContactChannels: 'Contact channels found: {value}.',
    resumeQualityDatedClaims:
      'Structured entries with parsed dates: {value}. Entries without a parsed date may still be correct in the document.',
    resumeQualitySkills: 'Skills',
    resumeQualityExperience: 'Work experience',
    resumeQualityEducation: 'Education',
    resumeQualityDetected: 'Detected by parser',
    resumeQualityNotDetected: 'Not detected by parser',
    resumeQualityGuidance:
      'Review the extracted text below. If a section is missing or incorrect, add or correct it manually before using these fields.',
    accountSecurityBack: 'Back to search',
    emailVerificationUnrecorded: 'Email verification is not recorded.',
    emailChangeUnavailable: 'Change sign-in email',
    emailCodesSending: 'Sending verification codes…',
    emailCodesSend: 'Send verification codes',
    sessionSignOutOthersConfirm: 'Sign out all other sessions? This session will stay signed in.',
    signOutOthersLoading: 'Signing out other sessions',
    signOutOthers: 'Sign out other sessions',
    activeSessions: 'Active sessions',
    activeSessionsLoading: 'Loading active sessions…',
    couldNotLoadSessions: 'Could not load active sessions.',
    tryConnectionAgain: 'Try again when your connection is available.',
    retrying: 'Retrying…',
    noSessions: 'No active sessions are available to show.',
    activeDevicesLabel: 'Active devices and sessions',
    thisDevice: 'This device',
    started: 'Started',
    lastRefreshed: 'Last refreshed',
    signingOut: 'Signing out…',
    signOutThisDevice: 'Sign out this device',
    couldNotSignOutSessions: 'Could not sign out other sessions.',
    optionalProductUpdates: 'Optional product updates',
    loadingMarketingPreference: 'Loading marketing preference…',
    couldNotLoadMarketing: 'Could not load your marketing preference.',
    optedInProductUpdates: 'You opted in to optional product updates{value}.',
    versionInParentheses: ' under version {value}',
    notOptedInProductUpdates: 'You are not opted in to optional product updates.',
    couldNotUpdateMarketing: 'Could not update your marketing preference.',
    savingPreference: 'Saving preference…',
    withdrawMarketingConsent: 'Withdraw marketing consent',
    optInProductUpdates: 'Opt in to product updates',
    noticeRateLimited: 'Too many sign-in attempts. Try again shortly.',
    testModeBrandVersion: 'Test mode — select a role to continue',
    secureEmailSignIn: 'Secure email sign-in',
    signInUnavailable: 'Sign-in unavailable',
    couldNotRequestCode: 'Could not request a code. Try again.',
    couldNotVerifyCode: 'Could not verify the code. Try again.',
    codeInvalidOrExpired: 'The code is invalid or expired. Request a new code and try again.',
    signInTemporarilyUnavailable: 'Sign-in is temporarily unavailable. Please try again shortly.',
    selectTestAccount: 'Select test account',
    chooseRoleToEnter: 'Choose a role to enter the workspace. No password required.',
    sessionExpiredUnsaved: 'Your session has expired. Any unsaved changes were not saved.',
    roleAdmin: 'Admin',
    roleCandidate: 'Candidate',
    adminWorkspaceDescription:
      'Isolated admin test workspace; privileged administration is not enabled',
    candidateWorkspaceDescription: 'Search jobs and track your own applications',
    createCareerScopeAccount: 'Create your CareerScope account',
    signInToCareerScope: 'Sign in to CareerScope',
    verifyEmailSignUp: 'Verify your email to create a candidate-owned account.',
    verifyEmailSignIn: 'We’ll email a one-time verification code to the address on your account.',
    checkInboxForCode:
      'If the request can be completed, check your inbox for a verification code. Codes expire in five minutes.',
    emailAddress: 'Email address',
    sixDigitVerificationCode: 'Six-digit verification code',
    enterCodeHelp: 'Enter the code from your email. Never share it.',
    verifying: 'Verifying…',
    verifyAndCreateAccount: 'Verify and create account',
    verifyAndSignIn: 'Verify and sign in',
    sending: 'Sending…',
    resendCodeIn: 'Resend code in {value}s',
    resendCode: 'Resend code',
    useDifferentEmail: 'Use a different email',
    dateOfBirth: 'Date of birth',
    ageScreenHelp:
      'We use this only to check age eligibility. We do not retain your date of birth; only the screening result is kept.',
    legalNotices: 'Legal notices',
    acceptTermsPrefix: 'I accept the',
    acceptTermsSuffix: '',
    termsOfServiceWithVersion: 'Terms of Service ({value})',
    acknowledgePrivacyPrefix: 'I acknowledge the',
    privacyNoticeWithVersion: 'Privacy Notice ({value})',
    acknowledgePrivacySuffix: '',
    marketingOptInLabel:
      'Send me optional CareerScope product updates. This is not required and can be withdrawn later.',
    sendVerificationCode: 'Send verification code',
    signInExistingAccount: 'Sign in to an existing account',
    createAnAccount: 'Create an account',
    noSignInMethod: 'No sign-in method is enabled for this environment.',
    routeLoadingWorkspace: 'Loading your workspace…',
    routeLoadingCareerScope: 'Loading CareerScope',
    pageLoadErrorTitle: 'This page couldn’t load',
    pageLoadErrorBody: 'Something went wrong on our side. Your saved jobs and profile are safe.',
    tryAgain: 'Try again',
    goToDashboard: 'Go to dashboard',
    pageNotFoundTitle: 'Page not found',
    pageNotFoundBody: 'The page you are looking for does not exist or has moved.',
    findJobs: 'Find jobs',
    previewOnly: 'Preview only.',
    previewBannerBody:
      'This is the CareerScope frontend for UI review — registration and sign-in are disabled, no data is collected or saved, and the backend launches later.',
  },
  te: {
    recoveryVerify: 'రికవరీ కోడ్‌తో సైన్ ఇన్ చేయండి',
    recoveryBack: 'సైన్ ఇన్‌కు తిరిగి వెళ్ళండి',
    legalUpdatedTitle: 'మా నిబంధనలు నవీకరించబడ్డాయి',
    legalUpdatedBody:
      'ప్రస్తుత నిబంధనలు మరియు గోప్యతా నోటీసును సమీక్షించండి, తర్వాత కొనసాగడానికి నిబంధనలను అంగీకరించి గోప్యతా నోటీసును గుర్తించండి.',
    legalTermsLink: 'సేవా నిబంధనలు',
    legalPrivacyLink: 'గోప్యతా నోటీసు',
    legalAcceptCheckbox:
      'నేను ప్రస్తుత నిబంధనలను చదివి అంగీకరిస్తున్నాను మరియు గోప్యతా నోటీసును గుర్తిస్తున్నాను.',
    legalAcceptButton: 'అంగీకరించి కొనసాగండి',
    recoverySetupTitle: 'రికవరీ చిరునామా',
    recoverySetupIntro:
      'మీ సైన్-ఇన్ ఇమెయిల్ యాక్సెస్ కోల్పోతే ఖాతాను తిరిగి పొందడానికి రెండవ చిరునామాను జోడించండి. మీరు నిర్ధారించిన 72 గంటల తర్వాత రికవరీ సైన్-ఇన్ అందుబాటులో ఉంటుంది.',
    recoveryAddressLabel: 'రికవరీ ఇమెయిల్ చిరునామా',
    recoveryCodeLabel: 'ఆరు అంకెల కోడ్',
    recoverySendCode: 'నిర్ధారణ కోడ్ పంపండి',
    recoveryConfirm: 'రికవరీ చిరునామాను నిర్ధారించండి',
    recoveryRemove: 'రికవరీ చిరునామాను తీసివేయండి',
    recoveryConfigured: 'రికవరీ చిరునామా నిర్ధారించబడింది.',
    recoveryNotConfigured: 'రికవరీ చిరునామా సెట్ చేయబడలేదు.',
    recoveryCooldown:
      'రికవరీ సైన్-ఇన్ ఇంకా అందుబాటులో లేదు. నిర్ధారణ తర్వాత 72 గంటలకు అందుబాటులోకి వస్తుంది.',
    recoverySent: 'చిరునామా ఉపయోగించదగినదైతే, కోడ్ కోసం దాని ఇన్‌బాక్స్‌ను తనిఖీ చేయండి.',
    recoveryFindTitle: 'ఖాతాను తిరిగి పొందండి',
    recoveryFindIntro:
      'మీకు మీ సైన్-ఇన్ ఇమెయిల్ యాక్సెస్ లేకపోతే, మీరు నిర్ధారించిన రికవరీ చిరునామాతో సైన్ ఇన్ చేయండి.',
    recoveryFindStart: 'మీ ఇమెయిల్ యాక్సెస్ చేయలేరా?',
    recoverySignInButton: 'రికవరీ కోడ్ పంపండి',
    recoveryRequestNote:
      'ఈ ఖాతాకు రికవరీ అందుబాటులో ఉంటే, రికవరీ చిరునామా ఇన్‌బాక్స్‌లో కోడ్ చూడండి.',
    dashboard: 'డాష్‌బోర్డ్',
    jobs: 'ఉద్యోగాలు',
    applications: 'దరఖాస్తులు',
    saved: 'సేవ్ చేసినవి',
    resume: 'రెజ్యూమ్',
    resumeReviewHeading: 'సేకరించిన సమాచారాన్ని సమీక్షించండి',
    resumeReviewDescription:
      'ఉపయోగించాలనుకునే ప్రతి విలువను సరిచేసి, దాని చెక్‌బాక్స్‌ను ఎంచుకోండి. ఎంచుకోని వివరాలు మీ ప్రొఫైల్‌ను మార్చవు.',
    resumeSyncDescription:
      'ఈ రెజ్యూమ్ వెర్షన్ నుంచి మీ సేవ్ చేసిన ప్రొఫైల్‌లో ఏ విలువలను నవీకరించాలో ఎంచుకోండి. పోల్చడానికి ప్రస్తుతం సేవ్ చేసిన విలువలు చూపబడతాయి; ప్రొఫైల్‌ను సేవ్ చేసే వరకు ఏదీ మారదు.',
    resumeSyncUseField: 'నా ప్రొఫైల్‌ను నవీకరించడానికి ఈ విలువను ఉపయోగించండి',
    resumeSyncConflictPolicy:
      'మీ ఎంపిక ఎంచుకున్న రెజ్యూమ్ వెర్షన్ మరియు గుర్తించిన ఫీల్డ్‌లకే వర్తిస్తుంది. వేరే చోట ప్రొఫైల్ మారితే, సేవ్ తిరస్కరించబడుతుంది; మళ్లీ ప్రయత్నించే ముందు రీలోడ్ చేయండి.',
    resumeSyncCurrentValue: 'ప్రస్తుతం సేవ్ చేసిన విలువ: {value}',
    resumeSyncEmptyValue: '(ఖాళీ)',
    resumeReviewNotice:
      'రెజ్యూమ్ నుంచి సేకరించిన సమాచారం తప్పుగా ఉండవచ్చు. ఉద్యోగ మరియు విద్య వివరాలు మీ వాదనలు మాత్రమే; వాటిని స్వతంత్రంగా ధృవీకరించలేదు. ప్రొఫైల్‌ను సమీక్షించి సేవ్ చేసే వరకు ఏదీ సేవ్ కాదు.',
    resumeReviewEmpty: 'ఈ రెజ్యూమ్ నుంచి ప్రొఫైల్ వివరాలు సేకరించబడలేదు.',
    resumeReviewUseField: 'ఈ సరిచేసిన విలువను నా ప్రొఫైల్ డ్రాఫ్ట్‌లో ఉపయోగించండి',
    resumeReviewCorrectField: '{value} సరిచేయండి',
    resumeReviewInvalidField:
      '{value} విలువ లేదా నమోదులను తనిఖీ చేసి, చూపిన పరిమితుల ప్రకారం సరిచేయండి.',
    resumeReviewSource: 'మూల పాఠ్యాన్ని చూడండి',
    resumeReviewSelectedSource: 'ఎంచుకున్న రెజ్యూమ్: {value}',
    resumeReviewApply: 'ఎంచుకున్న వివరాలను ప్రొఫైల్ డ్రాఫ్ట్‌లో ఉపయోగించండి',
    resumeSyncApply: 'ఎంచుకున్న విలువలను ప్రొఫైల్‌కు వర్తింపజేయండి',
    resumeReviewCancel: 'సమీక్షను రద్దు చేయండి',
    resumeReviewDiscardConfirm: 'ఈ రెజ్యూమ్ సవరణలను తీసివేయాలా?',
    resumeReviewField_fullName: 'పూర్తి పేరు',
    resumeReviewField_email: 'ఇమెయిల్',
    resumeReviewField_phone: 'ఫోన్',
    resumeReviewField_location: 'ప్రాంతం',
    resumeReviewField_linkedin: 'LinkedIn',
    resumeReviewField_github: 'GitHub',
    resumeReviewField_portfolio: 'పోర్ట్‌ఫోలియో',
    resumeReviewField_techStack: 'నైపుణ్యాలు',
    resumeReviewField_titles: 'ఉద్యోగ హోదాలు',
    resumeReviewField_yearsOfExperience: 'అనుభవ సంవత్సరాలు',
    resumeReviewField_education: 'విద్య అర్హత వాదనలు',
    resumeReviewField_experience: 'పని అనుభవ వాదనలు',
    skills: 'నైపుణ్యాలు',
    insights: 'అంతర్దృష్టులు',
    aiAssistant: 'AI సహాయకుడు',
    careerResources: 'కెరీర్ వనరులు',
    settings: 'సెట్టింగ్‌లు',
    preparation: 'సన్నాహం',
    soon: 'త్వరలో',
    unavailable: 'CareerScope‌లో ఇంకా అందుబాటులో లేదు',
    brandTagline: 'అన్వేషించండి · సిద్ధం అవ్వండి · ఎదగండి',
    motivationTitle: 'చిన్న అడుగులు, గొప్ప అవకాశాలు',
    motivationBody: 'మీ తదుపరి అధ్యాయం మీరు అనుకున్నదానికంటే దగ్గరగా ఉంది.',
    signedIn: 'సైన్ ఇన్ అయ్యారు',
    privateWorkspace: 'వ్యక్తిగత, ఒకే వినియోగదారు వర్క్‌స్పేస్.',
    searchJobs: 'మీ వర్క్‌స్పేస్‌లో ఉద్యోగాలను వెతకండి',
    switchLight: 'లైట్ థీమ్‌కు మారండి',
    switchDark: 'డార్క్ థీమ్‌కు మారండి',
    signOut: 'సైన్ అవుట్',
    confirmSignOut: 'సైన్ అవుట్ చేయాలా?',
    skipContent: 'ప్రధాన కంటెంట్‌కు వెళ్లండి',
    notifications: 'నోటిఫికేషన్‌లు',
    unreadNotifications: (count: number) => `${count} చదవని నోటిఫికేషన్‌లు`,
    reminderPrivacy:
      'ప్రైవేట్ వివరాలు లేకుండా నోటిఫికేషన్‌లు ఇక్కడ కనిపిస్తాయి. మరింత చూడటానికి లింక్ చేసిన అంశాన్ని తెరవండి.',
    loadingNotifications: 'నోటిఫికేషన్‌లు లోడ్ అవుతున్నాయి…',
    notificationsError: 'నోటిఫికేషన్‌లను లోడ్ చేయలేకపోయాం.',
    retry: 'మళ్లీ ప్రయత్నించండి',
    noReminders: 'ఇంకా నోటిఫికేషన్‌లు లేవు.',
    upcomingInterview: 'మీకు రాబోయే ఇంటర్వ్యూ రౌండ్ ఉంది.',
    notificationJobMatch: 'కొత్త ఉద్యోగం మీ ప్రొఫైల్‌కు సరిపోతుంది.',
    notificationApplicationReminder: 'ఒక దరఖాస్తు కొంతకాలంగా ముందుకు సాగలేదు.',
    notificationSecurity: 'మీ ఖాతా భద్రతకు సంబంధించిన నవీకరణ ఉంది.',
    notificationDigestItem: 'మీకు నవీకరణలు ఉన్నాయి.',
    notificationGeneric: 'మీకు కొత్త నవీకరణ ఉంది.',
    notificationMatchPercent: (count: number) => `${count}% సరిపోలిక`,
    viewJobs: 'ఉద్యోగాలు చూడండి',
    openApplication: 'దరఖాస్తును తెరవండి',
    markRead: 'చదివినట్లు గుర్తించండి',
    notificationPreferencesHeading: 'నోటిఫికేషన్ ప్రాధాన్యతలు',
    notificationPreferencesDescription:
      'CareerScopeలో మరియు ఇమెయిల్ ద్వారా ఏ నోటిఫికేషన్‌లు, ఎప్పుడు రావాలో ఎంచుకోండి.',
    notificationPreferencesLoading: 'ప్రాధాన్యతలు లోడ్ అవుతున్నాయి…',
    notificationPreferencesLoadError: 'నోటిఫికేషన్ ప్రాధాన్యతలను లోడ్ చేయలేకపోయాం',
    notificationPreferencesUnconfirmed:
      'సేవ్ చేసిన విలువను నిర్ధారించలేకపోయాం. మరో మార్పు చేసే ముందు దాన్ని మళ్లీ లోడ్ చేయండి.',
    notificationPreferencesConnection: 'మీ కనెక్షన్‌ను తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.',
    notificationReminderToggle: 'CareerScope‌లో రాబోయే ఇంటర్వ్యూ రిమైండర్‌లను చూపించండి',
    notificationReminderNote:
      'మార్పులు కొత్త నోటిఫికేషన్‌లకే వర్తిస్తాయి. ఇప్పటికే ఉన్నవి మీ జాబితాలో ఉంటాయి.',
    notificationKindInterview: 'ఇంటర్వ్యూ రిమైండర్‌లు',
    notificationKindJobMatch: 'ఉద్యోగ సరిపోలిక హెచ్చరికలు',
    notificationKindApplication: 'దరఖాస్తు రిమైండర్‌లు',
    notificationChannelInApp: 'CareerScopeలో',
    notificationChannelEmail: 'ఇమెయిల్',
    notificationEmailNote:
      'ఇమెయిల్ మీ ధృవీకరించిన ఖాతా చిరునామాకు వెళుతుంది; ఈ డిప్లాయ్‌మెంట్‌కు ఇమెయిల్ డెలివరీ కాన్ఫిగర్ చేసినప్పుడే పంపబడుతుంది. పుష్ నోటిఫికేషన్‌లు అందుబాటులో లేవు.',
    notificationSecurityNote:
      'ఖాతా భద్రతా నోటీసులు ఎల్లప్పుడూ CareerScopeలో మరియు ఇమెయిల్ ద్వారా వస్తాయి; వాటిని ఆపలేరు.',
    notificationLocaleLabel: 'నోటిఫికేషన్ భాష',
    notificationTimeZoneLabel: 'నిశ్శబ్ద గంటలు మరియు డైజెస్ట్ కోసం సమయ మండలం',
    notificationQuietHoursToggle: 'ఇమెయిల్ కోసం నిశ్శబ్ద గంటలు',
    notificationQuietHoursStart: 'నిశ్శబ్దం ప్రారంభం',
    notificationQuietHoursEnd: 'నిశ్శబ్దం ముగింపు',
    notificationDigestLabel: 'ఉద్యోగ సరిపోలిక మరియు దరఖాస్తు ఇమెయిల్',
    notificationDigestImmediate: 'జరిగినప్పుడే పంపండి',
    notificationDigestDaily: 'రోజుకు ఒక డైజెస్ట్',
    notificationDigestTime: 'డైజెస్ట్ సమయం',
    notificationThresholdLabel: 'కనీస ఉద్యోగ సరిపోలిక స్కోర్ (%)',
    notificationThresholdHelp:
      'ఈ స్కోర్ లేదా అంతకంటే ఎక్కువ ఉన్న షెడ్యూల్ చేసిన శోధన ఫలితాలకు హెచ్చరికలు వస్తాయి.',
    notificationPreferenceSaving: 'నోటిఫికేషన్ ప్రాధాన్యతను సేవ్ చేస్తోంది…',
    notificationPreferenceSaved: 'నోటిఫికేషన్ ప్రాధాన్యత సేవ్ అయింది.',
    notificationPreferenceReloaded: 'ప్రస్తుత ప్రాధాన్యత సర్వర్ నుంచి మళ్లీ లోడ్ చేయబడింది.',
    languageHeading: 'ఇంటర్‌ఫేస్ భాష',
    languageLabel: 'ఇంటర్‌ఫేస్ భాషను ఎంచుకోండి',
    languageHelp:
      'ఈ ప్రాధాన్యత వర్క్‌స్పేస్ నావిగేషన్, నోటిఫికేషన్ నియంత్రణలు, ఖాతా భద్రత మరియు కొన్ని ఉద్యోగ శోధన నియంత్రణలను అనువదిస్తుంది. చాలా స్క్రీన్‌లు ఇంకా ఆంగ్లంలో ఉంటాయి.',
    english: 'English',
    telugu: 'తెలుగు',
    hindi: 'हिन्दी',
    languageSaved: 'భాషా ప్రాధాన్యత ఈ పరికరంలో సేవ్ చేయబడింది.',
    languageSavedThisPage:
      'బ్రౌజర్ నిల్వ అందుబాటులో లేదు. ఈ పేజీని రిఫ్రెష్ చేసే వరకు లేదా మూసే వరకు ఈ ప్రాధాన్యత అమల్లో ఉంటుంది.',
    sessionExpired: 'మీ సెషన్ ముగిసింది. సేవ్ చేయని మార్పులు పోతాయి. సైన్ ఇన్‌కు వెళ్లాలా?',
    loading: 'లోడ్ అవుతోంది…',
    loadingWorkspace: 'వర్క్‌స్పేస్ లోడ్ అవుతోంది…',
    workspaceUnavailable: 'వర్క్‌స్పేస్ అందుబాటులో లేదు',
    localServiceError: 'స్థానిక సేవను చేరుకోలేకపోయాం.',
    searchHistoryHeading: 'శోధన చరిత్ర',
    loadingSearchHistory: 'శోధనలను లోడ్ చేస్తోంది…',
    searchHistoryErrorTitle: 'మీ శోధన చరిత్రను లోడ్ చేయలేకపోయాం',
    searchHistoryErrorDetail: 'మీ కనెక్షన్‌ను తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.',
    noSearchHistory: 'ఇంకా శోధనలు లేవు.',
    searchHistoryLabel: 'శోధన చరిత్ర',
    sourceHealthHeading: 'ఇటీవలి మూల ఫలితాలు',
    sourceHealthScope: 'మీ చివరి 50 శోధనల ఆధారంగా; ఇది ప్రత్యక్ష ప్రొవైడర్ లభ్యతను చూపదు.',
    sourceHealthNone: 'ఇటీవలి శోధనల్లో మూల ఫలితాలు నమోదు కాలేదు.',
    sourceHealthObservations: 'నమోదైన పరిశీలనలు',
    sourceHealthCompleted: 'పూర్తయ్యాయి',
    sourceHealthEmpty: 'ఫలితాలు లేవు',
    sourceHealthFailed: 'విఫలమయ్యాయి',
    sourceHealthPermissionPending: 'అనుమతి సమీక్ష పెండింగ్‌లో ఉంది',
    sourceHealthAccepted: 'శోధనల్లో స్వీకరించినవి (మళ్లీ కనిపించినవి ఉండవచ్చు)',
    sourceHealthLatest: 'చివరిది',
    sourceHealthLatestRun: 'శోధన సమయం',
    sourceHealthLatestDuration: 'చివరి డేటా సేకరణకు పట్టిన సమయం',
    searchWorkspaceEyebrow: 'శోధన వర్క్‌స్పేస్',
    findYourNextRole: 'మీ తదుపరి పాత్రను కనుగొనండి',
    searchSourcesLegend: 'మూలాలు',
    checkingApprovedSources: 'ఆమోదించిన ఉద్యోగ మూలాలను తనిఖీ చేస్తోంది…',
    sourceAvailabilityError:
      'ఉద్యోగ మూలాల లభ్యతను తనిఖీ చేయలేకపోయాం. కనెక్షన్ పునరుద్ధరించిన తర్వాత మళ్లీ ప్రయత్నించండి.',
    sourcePermissionPending:
      'ఎంచుకున్న మూలానికి ఆమోదించిన, ప్రస్తుత అనుమతి ప్రొఫైల్ వచ్చే వరకు ఉద్యోగ శోధన అందుబాటులో ఉండదు.',
    noApprovedSources: 'ప్రస్తుతం ఉద్యోగ మూలాలు అందుబాటులో లేవు.',
    jobSourcesErrorTitle: 'ఉద్యోగ మూలాలను లోడ్ చేయలేకపోయాం.',
    discoveryMode: 'శోధన విధానం',
    roleOrTechnology: 'ఉద్యోగ పాత్ర లేదా సాంకేతికత',
    savedTargetRoles: 'సేవ్ చేసిన లక్ష్య పాత్రలు',
    searchButton: 'శోధించండి',
    searchStarting: 'శోధన ప్రారంభమవుతోంది…',
    searchConnectionError: 'మీ కనెక్షన్‌ను తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.',
    searchStartError: 'శోధన ప్రారంభించలేకపోయాం',
    searchCancelError: 'శోధనను రద్దు చేయలేకపోయాం',
    searchResultsError: 'ఫలితాలను లోడ్ చేయలేకపోయాం',
    noSearchSelected: 'శోధన ఎంచుకోలేదు',
    startOrChooseSearch: 'పైన శోధన ప్రారంభించండి లేదా శోధన చరిత్రలోని దాన్ని ఎంచుకోండి.',
    loadingSearchResults: 'ఫలితాలను లోడ్ చేస్తోంది…',
    noJobsFound: 'ఉద్యోగాలు కనబడలేదు',
    noMatchingJobs: 'సరిపోలే ఉద్యోగాలు లేవు',
    searchReturnedNoResults: 'ఈ శోధనలో ఫలితాలు లేవు. వేరే కీలకపదాలు లేదా మూలాలను ప్రయత్నించండి.',
    noResultsMatchFilter: 'ఈ శోధనలో మీ ఫిల్టర్‌కు సరిపోయేవి లేవు. ఫిల్టర్‌ను తొలగించి చూడండి.',
    clearSearchFilter: 'ఫిల్టర్ తొలగించండి',
    rerunWithCurrentProfile: 'ప్రస్తుత ప్రొఫైల్‌తో మళ్లీ వెతకండి',
    rerunWithCurrentProfileHint:
      'కొత్త శోధన విడిగా ప్రారంభమవుతుంది. మునుపటి శోధన మీ చరిత్రలో ఉంటుంది. సేవ్ చేసిన ప్రొఫైల్ ఉంటే, కొత్త శోధన దానిని మరియు అందుబాటులో ఉన్న పార్స్ చేసిన రెజ్యూమేను ఉపయోగిస్తుంది.',
    searchResultPages: 'శోధన ఫలితాల పేజీలు',
    searchPreviousPage: 'మునుపటి పేజీ',
    searchNextPage: 'తదుపరి పేజీ',
    searchPageLabel: 'పేజీ',
    searchPageOf: 'లో',
    jobClaimedDateChanged:
      'తర్వాతి శోధనలో ప్రకటన తేదీ మరింత కొత్తదిగా కనిపించింది. ఇది కొత్త ఖాళీని నిర్ధారించదు.',
    jobFirstObserved: 'మీ శోధనల్లో మొదట కనిపించిన తేదీ',
    jobLastObserved: 'మీ శోధనల్లో చివరిగా కనిపించిన తేదీ',
    sourceUnavailable: 'ఈ మూలం ప్రస్తుతం అందుబాటులో లేదు.',
    jobDescriptionUnavailable: 'వివరణ అందుబాటులో లేదు.',
    reportPostingIssue: 'ఉద్యోగ ప్రకటన సమస్యను నివేదించండి',
    chooseFeedbackReason: 'కారణాన్ని ఎంచుకోండి',
    feedbackIrrelevant: 'నాకు సంబంధం లేదు',
    feedbackDuplicate: 'నకలు ఉద్యోగ ప్రకటన',
    feedbackIncorrect: 'ఉద్యోగ వివరాలు తప్పుగా ఉన్నాయి',
    feedbackUnavailable: 'ఉద్యోగ ప్రకటన ఇక అందుబాటులో లేదు',
    feedbackSuspicious: 'ఉద్యోగ ప్రకటన అనుమానాస్పదంగా ఉంది',
    savingFeedback: 'సేవ్ చేస్తోంది…',
    updateFeedback: 'అభిప్రాయాన్ని నవీకరించండి',
    sendFeedback: 'అభిప్రాయాన్ని పంపండి',
    feedbackSaveError: 'అభిప్రాయాన్ని సేవ్ చేయలేకపోయాం. మళ్లీ ప్రయత్నించండి.',
    feedbackRecorded:
      'మీ అభిప్రాయం నమోదు అయింది. ఇది ఉద్యోగ ప్రకటనను లేదా దరఖాస్తు స్థితిని మార్చదు.',
    accountSecurity: 'ఖాతా భద్రత',
    backToSearch: 'శోధనకు తిరిగి వెళ్ళండి',
    emailVerifiedOn: `${'{value}'}న ఇమెయిల్ ధృవీకరించబడింది.`,
    emailVerificationNotRecorded: 'ఇమెయిల్ ధృవీకరణ నమోదు కాలేదు.',
    changeSignInEmail: 'సైన్-ఇన్ ఇమెయిల్ మార్చండి',
    currentEmail: 'ప్రస్తుత ఇమెయిల్',
    notAvailable: 'అందుబాటులో లేదు',
    newEmailAddress: 'కొత్త ఇమెయిల్ చిరునామా',
    sendingVerificationCodes: 'ధృవీకరణ కోడ్‌లను పంపుతోంది…',
    sendVerificationCodes: 'ధృవీకరణ కోడ్‌లను పంపండి',
    enterBothEmailCodes:
      'ఆరు అంకెల రెండు కోడ్‌లను నమోదు చేయండి. మార్పు అమలుకు రెండు చిరునామాలూ ధృవీకరించాలి.',
    codeSentToCurrentEmail: 'ప్రస్తుత ఇమెయిల్‌కు పంపిన కోడ్',
    currentEmailVerified: 'ప్రస్తుత ఇమెయిల్ ధృవీకరించబడింది',
    verifyCurrentEmail: 'ప్రస్తుత ఇమెయిల్ ధృవీకరించండి',
    codeSentToNewEmail: 'కొత్త ఇమెయిల్‌కు పంపిన కోడ్',
    newEmailVerified: 'కొత్త ఇమెయిల్ ధృవీకరించబడింది',
    verifyNewEmail: 'కొత్త ఇమెయిల్ ధృవీకరించండి',
    emailChangeCodesSent: 'మీ ప్రస్తుత మరియు కొత్త ఇమెయిల్ చిరునామాలకు కోడ్‌లు పంపబడ్డాయి.',
    emailAddressUpdated:
      'ఇమెయిల్ చిరునామా నవీకరించబడింది. పాత చిరునామాకు ధృవీకరణ సమాచారం పంపబడింది.',
    currentAddressVerified:
      'ప్రస్తుత చిరునామా ధృవీకరించబడింది. ఇప్పుడు కొత్త చిరునామాను ధృవీకరించండి.',
    newAddressVerified: 'కొత్త చిరునామా ధృవీకరించబడింది. ఇప్పుడు ప్రస్తుత చిరునామాను ధృవీకరించండి.',
    sessionSignOutAllConfirm:
      'ఇతర అన్ని సెషన్‌ల నుంచి సైన్ అవుట్ చేయాలా? ఈ సెషన్‌లో మీరు సైన్ ఇన్‌లోనే ఉంటారు.',
    otherSessionsSignedOut: 'ఇతర సెషన్‌ల నుంచి సైన్ అవుట్ అయ్యారు. ఈ సెషన్ కొనసాగుతుంది.',
    signOutDeviceConfirm: '{value} నుంచి సైన్ అవుట్ చేయాలా? ఆ పరికరం మళ్లీ సైన్ ఇన్ చేయాలి.',
    signOutDeviceLabel: '{value} నుంచి సైన్ అవుట్ చేయండి',
    deviceSignedOut: '{value} నుంచి సైన్ అవుట్ అయ్యారు.',
    pleaseTryAgain: 'దయచేసి మళ్లీ ప్రయత్నించండి.',
    pleaseTryConnection: 'మీ కనెక్షన్ అందుబాటులో ఉన్నప్పుడు మళ్లీ ప్రయత్నించండి.',
    apiError400: 'వివరాలను తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.',
    apiError401: 'సెషన్ లేదా ధృవీకరణ చెల్లదు. మళ్లీ సైన్ ఇన్ చేయండి లేదా కొత్త కోడ్ అడగండి.',
    apiError403: 'ఈ చర్యకు అనుమతి లేదు.',
    apiError404: 'ఈ ఖాతా-భద్రత ఎంపిక అందుబాటులో లేదు.',
    apiError409: 'ఈ సమాచారం మారింది లేదా నవీకరించలేకపోయాం. రిఫ్రెష్ చేసి మళ్లీ ప్రయత్నించండి.',
    apiError413: 'సమర్పించిన సమాచారం చాలా పెద్దది.',
    apiError429: 'చాలా ప్రయత్నాలు జరిగాయి. కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
    apiError503: 'సేవ తాత్కాలికంగా అందుబాటులో లేదు. కొద్దిసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
    apiError507:
      'రెజ్యూమ్ నిల్వ నిండింది. అనవసరమైన పూర్తయిన రెజ్యూమ్‌ను తొలగించండి లేదా తర్వాత మళ్లీ ప్రయత్నించండి.',
    apiErrorDefault: 'అభ్యర్థనను పూర్తి చేయలేకపోయాం. మళ్లీ ప్రయత్నించండి.',
    // Machine-drafted: requires native-speaker review before release.
    resumeUploadChanged:
      'సేవ్ అవుతున్నప్పుడు ఈ అప్‌లోడ్ మారింది. మీ రెజ్యూమ్ జాబితాను చూసి, అవసరమైతే మళ్లీ అప్‌లోడ్ చేయండి.',
    // Machine-drafted: requires native-speaker review before release.
    resumeCancelUnavailable:
      'ఈ అప్‌లోడ్‌ను ఇకపై రద్దు చేయలేరు. ప్రస్తుత స్థితిని చూడటానికి రిఫ్రెష్ చేయండి.',
    // AI-assisted translation; native-speaker review pending.
    resumeQualityHeading: 'రెజ్యూమ్ నాణ్యత తనిఖీ',
    resumeQualityDescription:
      'పార్సర్ గుర్తించిన విషయాలను ఈ తనిఖీలు చూపిస్తాయి. అవి ఖచ్చితత్వం లేదా సంపూర్ణతను నిర్ధారించవు.',
    resumeQualityCharacterCount: '{value} అక్షరాలు వెలికితీయబడ్డాయి.',
    resumeQualityContact: 'సంప్రదింపు వివరాలు',
    resumeQualitySectionsDetected: '{value} విభాగాల్లో పార్సర్ ఏదో గుర్తించింది.',
    resumeQualityContactChannels: 'కనుగొన్న సంప్రదింపు మార్గాలు: {value}.',
    resumeQualityDatedClaims:
      'పార్స్ చేసిన తేదీలు ఉన్న నిర్మాణాత్మక ఎంట్రీలు: {value}. పార్స్ చేసిన తేదీ లేని ఎంట్రీలు పత్రంలో సరైనవే కావచ్చు.',
    resumeQualitySkills: 'నైపుణ్యాలు',
    resumeQualityExperience: 'పని అనుభవం',
    resumeQualityEducation: 'విద్య',
    resumeQualityDetected: 'పార్సర్ గుర్తించింది',
    resumeQualityNotDetected: 'పార్సర్ గుర్తించలేదు',
    resumeQualityGuidance:
      'క్రింద ఉన్న వెలికితీసిన పాఠ్యాన్ని పరిశీలించండి. ఏదైనా విభాగం లేకపోతే లేదా తప్పుగా ఉంటే, ఈ వివరాలను ఉపయోగించే ముందు దాన్ని చేతితో జోడించండి లేదా సరిచేయండి.',
    accountSecurityBack: 'శోధనకు తిరిగి వెళ్ళండి',
    emailVerificationUnrecorded: 'ఇమెయిల్ ధృవీకరణ నమోదు కాలేదు.',
    emailChangeUnavailable: 'సైన్-ఇన్ ఇమెయిల్ మార్చండి',
    emailCodesSending: 'ధృవీకరణ కోడ్‌లను పంపుతోంది…',
    emailCodesSend: 'ధృవీకరణ కోడ్‌లను పంపండి',
    sessionSignOutOthersConfirm:
      'ఇతర అన్ని సెషన్‌ల నుంచి సైన్ అవుట్ చేయాలా? ఈ సెషన్‌లో మీరు సైన్ ఇన్‌లోనే ఉంటారు.',
    signOutOthersLoading: 'ఇతర సెషన్‌ల నుంచి సైన్ అవుట్ చేస్తోంది',
    signOutOthers: 'ఇతర సెషన్‌ల నుంచి సైన్ అవుట్ చేయండి',
    activeSessions: 'క్రియాశీల సెషన్‌లు',
    activeSessionsLoading: 'క్రియాశీల సెషన్‌లను లోడ్ చేస్తోంది…',
    couldNotLoadSessions: 'క్రియాశీల సెషన్‌లను లోడ్ చేయలేకపోయాం.',
    tryConnectionAgain: 'మీ కనెక్షన్ అందుబాటులో ఉన్నప్పుడు మళ్లీ ప్రయత్నించండి.',
    retrying: 'మళ్లీ ప్రయత్నిస్తోంది…',
    noSessions: 'చూపించడానికి క్రియాశీల సెషన్‌లు లేవు.',
    activeDevicesLabel: 'క్రియాశీల పరికరాలు మరియు సెషన్‌లు',
    thisDevice: 'ఈ పరికరం',
    started: 'ప్రారంభం',
    lastRefreshed: 'చివరిగా నవీకరించబడింది',
    signingOut: 'సైన్ అవుట్ చేస్తోంది…',
    signOutThisDevice: 'ఈ పరికరం నుంచి సైన్ అవుట్ చేయండి',
    couldNotSignOutSessions: 'ఇతర సెషన్‌ల నుంచి సైన్ అవుట్ చేయలేకపోయాం.',
    optionalProductUpdates: 'ఐచ్ఛిక ఉత్పత్తి నవీకరణలు',
    loadingMarketingPreference: 'మార్కెటింగ్ ప్రాధాన్యతను లోడ్ చేస్తోంది…',
    couldNotLoadMarketing: 'మీ మార్కెటింగ్ ప్రాధాన్యతను లోడ్ చేయలేకపోయాం.',
    optedInProductUpdates: 'మీరు ఐచ్ఛిక ఉత్పత్తి నవీకరణలకు అంగీకరించారు{value}.',
    versionInParentheses: ' (వెర్షన్ {value})',
    notOptedInProductUpdates: 'మీరు ఐచ్ఛిక ఉత్పత్తి నవీకరణలకు అంగీకరించలేదు.',
    couldNotUpdateMarketing: 'మీ మార్కెటింగ్ ప్రాధాన్యతను నవీకరించలేకపోయాం.',
    savingPreference: 'ప్రాధాన్యతను సేవ్ చేస్తోంది…',
    withdrawMarketingConsent: 'మార్కెటింగ్ అంగీకారాన్ని ఉపసంహరించండి',
    optInProductUpdates: 'ఉత్పత్తి నవీకరణలకు అంగీకరించండి',
    // Machine-drafted: requires native-speaker review before release.
    noticeRateLimited:
      'చాలా ఎక్కువ సైన్-ఇన్ ప్రయత్నాలు జరిగాయి. కాసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
    testModeBrandVersion: 'పరీక్ష విధానం — కొనసాగడానికి పాత్రను ఎంచుకోండి',
    secureEmailSignIn: 'సురక్షిత ఇమెయిల్ సైన్-ఇన్',
    signInUnavailable: 'సైన్-ఇన్ అందుబాటులో లేదు',
    couldNotRequestCode: 'కోడ్‌ను అభ్యర్థించలేకపోయాం. మళ్లీ ప్రయత్నించండి.',
    couldNotVerifyCode: 'కోడ్‌ను ధృవీకరించలేకపోయాం. మళ్లీ ప్రయత్నించండి.',
    codeInvalidOrExpired:
      'కోడ్ చెల్లదు లేదా గడువు ముగిసింది. కొత్త కోడ్‌ను అభ్యర్థించి మళ్లీ ప్రయత్నించండి.',
    signInTemporarilyUnavailable:
      'సైన్-ఇన్ తాత్కాలికంగా అందుబాటులో లేదు. కాసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
    selectTestAccount: 'పరీక్ష ఖాతాను ఎంచుకోండి',
    chooseRoleToEnter:
      'వర్క్‌స్పేస్‌లోకి ప్రవేశించడానికి పాత్రను ఎంచుకోండి. పాస్‌వర్డ్ అవసరం లేదు.',
    sessionExpiredUnsaved: 'మీ సెషన్ ముగిసింది. సేవ్ చేయని మార్పులు ఏవీ సేవ్ కాలేదు.',
    roleAdmin: 'నిర్వాహకుడు',
    roleCandidate: 'అభ్యర్థి',
    adminWorkspaceDescription:
      'వేరు చేయబడిన అడ్మిన్ పరీక్ష వర్క్‌స్పేస్; ప్రత్యేక అధికార పరిపాలన ప్రారంభించబడలేదు',
    candidateWorkspaceDescription: 'ఉద్యోగాలను వెతకండి మరియు మీ స్వంత దరఖాస్తులను ట్రాక్ చేయండి',
    createCareerScopeAccount: 'మీ CareerScope ఖాతాను సృష్టించండి',
    signInToCareerScope: 'CareerScope‌లోకి సైన్ ఇన్ చేయండి',
    verifyEmailSignUp: 'అభ్యర్థి యాజమాన్యంలోని ఖాతాను సృష్టించడానికి మీ ఇమెయిల్‌ను ధృవీకరించండి.',
    verifyEmailSignIn:
      'మేము మీ ఖాతాలోని చిరునామాకు ఒక్కసారి మాత్రమే ఉపయోగించే ధృవీకరణ కోడ్‌ను ఇమెయిల్ చేస్తాము.',
    checkInboxForCode:
      'అభ్యర్థన పూర్తయితే, ధృవీకరణ కోడ్ కోసం మీ ఇన్‌బాక్స్‌ను తనిఖీ చేయండి. కోడ్‌లు ఐదు నిమిషాల్లో ముగుస్తాయి.',
    emailAddress: 'ఇమెయిల్ చిరునామా',
    sixDigitVerificationCode: 'ఆరు అంకెల ధృవీకరణ కోడ్',
    enterCodeHelp: 'మీ ఇమెయిల్ నుండి కోడ్‌ను నమోదు చేయండి. దీన్ని ఎవరితోనూ పంచుకోవద్దు.',
    verifying: 'ధృవీకరిస్తోంది…',
    verifyAndCreateAccount: 'ధృవీకరించి ఖాతాను సృష్టించండి',
    verifyAndSignIn: 'ధృవీకరించి సైన్ ఇన్ చేయండి',
    sending: 'పంపుతోంది…',
    resendCodeIn: '{value} సెకన్లలో కోడ్‌ను మళ్లీ పంపండి',
    resendCode: 'కోడ్‌ను మళ్లీ పంపండి',
    useDifferentEmail: 'మరొక ఇమెయిల్‌ను ఉపయోగించండి',
    dateOfBirth: 'పుట్టిన తేదీ',
    ageScreenHelp:
      'వయో అర్హతను తనిఖీ చేయడానికి మాత్రమే మేము దీన్ని ఉపయోగిస్తాము. మేము మీ పుట్టిన తేదీని ఉంచము; వయో తనిఖీ ఫలితం మాత్రమే ఉంచబడుతుంది.',
    legalNotices: 'చట్టపరమైన నోటీసులు',
    acceptTermsPrefix: 'నేను',
    acceptTermsSuffix: 'ను అంగీకరిస్తున్నాను',
    termsOfServiceWithVersion: 'సేవా నిబంధనలు ({value})',
    acknowledgePrivacyPrefix: 'నేను',
    privacyNoticeWithVersion: 'గోప్యతా నోటీసు ({value})',
    acknowledgePrivacySuffix: 'ను గుర్తిస్తున్నాను',
    marketingOptInLabel:
      'నాకు ఐచ్ఛిక CareerScope ఉత్పత్తి నవీకరణలను పంపండి. ఇది తప్పనిసరి కాదు మరియు తర్వాత ఉపసంహరించుకోవచ్చు.',
    sendVerificationCode: 'ధృవీకరణ కోడ్‌ను పంపండి',
    signInExistingAccount: 'ఇప్పటికే ఉన్న ఖాతాలోకి సైన్ ఇన్ చేయండి',
    createAnAccount: 'ఖాతాను సృష్టించండి',
    noSignInMethod: 'ఈ వాతావరణం కోసం సైన్-ఇన్ విధానం ఏదీ ప్రారంభించబడలేదు.',
    routeLoadingWorkspace: 'మీ వర్క్‌స్పేస్ లోడ్ అవుతోంది…',
    routeLoadingCareerScope: 'CareerScope లోడ్ అవుతోంది',
    pageLoadErrorTitle: 'ఈ పేజీని లోడ్ చేయలేకపోయాం',
    pageLoadErrorBody:
      'మా వైపు ఏదో తప్పు జరిగింది. మీ సేవ్ చేసిన ఉద్యోగాలు మరియు ప్రొఫైల్ సురక్షితంగా ఉన్నాయి.',
    tryAgain: 'మళ్లీ ప్రయత్నించండి',
    goToDashboard: 'డాష్‌బోర్డ్‌కు వెళ్లండి',
    pageNotFoundTitle: 'పేజీ కనబడలేదు',
    pageNotFoundBody: 'మీరు వెతుకుతున్న పేజీ లేదు లేదా మార్చబడింది.',
    findJobs: 'ఉద్యోగాలను కనుగొనండి',
    previewOnly: 'ప్రివ్యూ మాత్రమే.',
    previewBannerBody:
      'ఇది UI సమీక్ష కోసం CareerScope ఫ్రంట్‌ఎండ్ — నమోదు మరియు సైన్-ఇన్ నిలిపివేయబడ్డాయి, డేటా సేకరించబడదు లేదా సేవ్ చేయబడదు, బ్యాక్‌ఎండ్ తర్వాత ప్రారంభమవుతుంది.',
  },
  hi: {
    recoveryVerify: 'रिकवरी कोड से साइन इन करें',
    recoveryBack: 'साइन इन पर वापस जाएँ',
    legalUpdatedTitle: 'हमारी शर्तें अपडेट की गई हैं',
    legalUpdatedBody:
      'वर्तमान शर्तें और गोपनीयता सूचना पढ़ें, फिर जारी रखने के लिए शर्तें स्वीकार करें और गोपनीयता सूचना की प्राप्ति की पुष्टि करें।',
    legalTermsLink: 'सेवा की शर्तें',
    legalPrivacyLink: 'गोपनीयता सूचना',
    legalAcceptCheckbox:
      'मैंने वर्तमान शर्तें पढ़कर स्वीकार की हैं और गोपनीयता सूचना की प्राप्ति की पुष्टि करता/करती हूँ।',
    legalAcceptButton: 'स्वीकार करें और जारी रखें',
    recoverySetupTitle: 'रिकवरी पता',
    recoverySetupIntro:
      'अगर आप अपना साइन-इन ईमेल खो दें तो खाता वापस पाने के लिए दूसरा पता जोड़ें। पुष्टि के 72 घंटे बाद रिकवरी साइन-इन उपलब्ध होता है।',
    recoveryAddressLabel: 'रिकवरी ईमेल पता',
    recoveryCodeLabel: 'छह अंकों का कोड',
    recoverySendCode: 'पुष्टि कोड भेजें',
    recoveryConfirm: 'रिकवरी पते की पुष्टि करें',
    recoveryRemove: 'रिकवरी पता हटाएँ',
    recoveryConfigured: 'रिकवरी पते की पुष्टि हो गई है।',
    recoveryNotConfigured: 'कोई रिकवरी पता सेट नहीं है।',
    recoveryCooldown: 'रिकवरी साइन-इन अभी उपलब्ध नहीं है। पुष्टि के 72 घंटे बाद यह खुलता है।',
    recoverySent: 'अगर यह पता उपयोग किया जा सकता है, तो कोड के लिए इसका इनबॉक्स देखें।',
    recoveryFindTitle: 'खाता वापस पाएँ',
    recoveryFindIntro:
      'अगर आपकी साइन-इन ईमेल तक पहुँच नहीं है, तो अपने पुष्ट किए गए रिकवरी पते से साइन इन करें।',
    recoveryFindStart: 'अपनी ईमेल तक पहुँच नहीं है?',
    recoverySignInButton: 'रिकवरी कोड भेजें',
    recoveryRequestNote: 'अगर इस खाते के लिए रिकवरी उपलब्ध है, तो उसके रिकवरी पते पर कोड देखें।',
    dashboard: 'डैशबोर्ड',
    jobs: 'नौकरियाँ',
    applications: 'आवेदन',
    saved: 'सहेजे गए',
    resume: 'रिज़्यूमे',
    resumeReviewHeading: 'निकाली गई जानकारी की समीक्षा करें',
    resumeReviewDescription:
      'जिस मान का उपयोग करना चाहते हैं उसे सुधारें और उसका चेकबॉक्स चुनें। बिना चुने गए फ़ील्ड आपकी प्रोफ़ाइल को नहीं बदलेंगे।',
    resumeSyncDescription:
      'चुनें कि इस रिज़्यूमे संस्करण से कौन-से मान आपकी सहेजी गई प्रोफ़ाइल में अपडेट हों। तुलना के लिए मौजूदा सहेजे गए मान दिखते हैं; प्रोफ़ाइल सहेजने तक कोई बदलाव नहीं होगा।',
    resumeSyncUseField: 'मेरी प्रोफ़ाइल अपडेट करने के लिए इस मान का उपयोग करें',
    resumeSyncConflictPolicy:
      'आपकी पसंद केवल चुने गए रिज़्यूमे संस्करण और चिह्नित फ़ील्ड पर लागू होगी। यदि प्रोफ़ाइल कहीं और बदली है, तो सेव अस्वीकार होगा; दोबारा कोशिश करने से पहले रीलोड करें।',
    resumeSyncCurrentValue: 'मौजूदा सहेजा गया मान: {value}',
    resumeSyncEmptyValue: '(खाली)',
    resumeReviewNotice:
      'रिज़्यूमे से निकाली गई जानकारी गलत हो सकती है। काम और शिक्षा का विवरण आपके दावे हैं; इनकी स्वतंत्र पुष्टि नहीं हुई है। प्रोफ़ाइल की समीक्षा करके सहेजने तक कुछ भी सहेजा नहीं जाएगा।',
    resumeReviewEmpty: 'इस रिज़्यूमे से प्रोफ़ाइल फ़ील्ड नहीं निकाले गए।',
    resumeReviewUseField: 'इस सुधारे गए मान को मेरी प्रोफ़ाइल ड्राफ़्ट में उपयोग करें',
    resumeReviewCorrectField: '{value} सुधारें',
    resumeReviewInvalidField:
      '{value} का मान या प्रविष्टियाँ जाँचें और दिखाई गई सीमाओं के अनुसार सुधारें।',
    resumeReviewSource: 'स्रोत पाठ देखें',
    resumeReviewSelectedSource: 'चुना गया रिज़्यूमे: {value}',
    resumeReviewApply: 'चुने गए फ़ील्ड प्रोफ़ाइल ड्राफ़्ट में उपयोग करें',
    resumeSyncApply: 'चुने गए मान प्रोफ़ाइल पर लागू करें',
    resumeReviewCancel: 'समीक्षा रद्द करें',
    resumeReviewDiscardConfirm: 'इन रिज़्यूमे सुधारों को छोड़ें?',
    resumeReviewField_fullName: 'पूरा नाम',
    resumeReviewField_email: 'ईमेल',
    resumeReviewField_phone: 'फ़ोन',
    resumeReviewField_location: 'स्थान',
    resumeReviewField_linkedin: 'LinkedIn',
    resumeReviewField_github: 'GitHub',
    resumeReviewField_portfolio: 'पोर्टफ़ोलियो',
    resumeReviewField_techStack: 'कौशल',
    resumeReviewField_titles: 'नौकरी के पद',
    resumeReviewField_yearsOfExperience: 'अनुभव के वर्ष',
    resumeReviewField_education: 'शिक्षा के दावे',
    resumeReviewField_experience: 'कार्य अनुभव के दावे',
    skills: 'कौशल',
    insights: 'जानकारियाँ',
    aiAssistant: 'AI सहायक',
    careerResources: 'करियर संसाधन',
    settings: 'सेटिंग्स',
    preparation: 'तैयारी',
    soon: 'जल्द',
    unavailable: 'CareerScope में अभी उपलब्ध नहीं है',
    brandTagline: 'खोजें · तैयारी करें · आगे बढ़ें',
    motivationTitle: 'छोटे कदम, बड़े अवसर',
    motivationBody: 'आपका अगला अध्याय आपकी सोच से अधिक करीब है।',
    signedIn: 'साइन इन हैं',
    privateWorkspace: 'निजी, एकल-उपयोगकर्ता कार्यक्षेत्र।',
    searchJobs: 'अपने कार्यक्षेत्र में नौकरियाँ खोजें',
    switchLight: 'लाइट थीम पर जाएँ',
    switchDark: 'डार्क थीम पर जाएँ',
    signOut: 'साइन आउट',
    confirmSignOut: 'साइन आउट करें?',
    skipContent: 'मुख्य सामग्री पर जाएँ',
    notifications: 'सूचनाएँ',
    unreadNotifications: (count: number) => `${count} अपठित सूचनाएँ`,
    reminderPrivacy:
      'सूचनाएँ यहाँ निजी विवरण के बिना दिखाई देती हैं। अधिक देखने के लिए लिंक किया गया आइटम खोलें।',
    loadingNotifications: 'सूचनाएँ लोड हो रही हैं…',
    notificationsError: 'सूचनाएँ लोड नहीं हो सकीं।',
    retry: 'फिर कोशिश करें',
    noReminders: 'अभी कोई सूचना नहीं है।',
    upcomingInterview: 'आपका एक इंटरव्यू राउंड आने वाला है।',
    notificationJobMatch: 'एक नई नौकरी आपकी प्रोफ़ाइल से मेल खाती है।',
    notificationApplicationReminder: 'एक आवेदन में कुछ समय से कोई बदलाव नहीं हुआ है।',
    notificationSecurity: 'आपकी खाता सुरक्षा के बारे में एक अपडेट है।',
    notificationDigestItem: 'आपके लिए अपडेट हैं।',
    notificationGeneric: 'आपके लिए एक नया अपडेट है।',
    notificationMatchPercent: (count: number) => `${count}% मैच`,
    viewJobs: 'नौकरियाँ देखें',
    openApplication: 'आवेदन खोलें',
    markRead: 'पढ़ा हुआ चिह्नित करें',
    notificationPreferencesHeading: 'सूचना प्राथमिकताएँ',
    notificationPreferencesDescription:
      'चुनें कि CareerScope में और ईमेल से कौन सी सूचनाएँ, कब मिलें।',
    notificationPreferencesLoading: 'प्राथमिकताएँ लोड हो रही हैं…',
    notificationPreferencesLoadError: 'सूचना प्राथमिकताएँ लोड नहीं हो सकीं',
    notificationPreferencesUnconfirmed:
      'सहेजे गए मान की पुष्टि नहीं हुई है। कोई और बदलाव करने से पहले इसे फिर से लोड करें।',
    notificationPreferencesConnection: 'अपना कनेक्शन जाँचें और फिर कोशिश करें।',
    notificationReminderToggle: 'CareerScope में आने वाले इंटरव्यू रिमाइंडर दिखाएँ',
    notificationReminderNote:
      'बदलाव केवल नई सूचनाओं पर लागू होते हैं। मौजूदा सूचनाएँ आपकी सूची में रहेंगी।',
    notificationKindInterview: 'इंटरव्यू रिमाइंडर',
    notificationKindJobMatch: 'नौकरी मैच अलर्ट',
    notificationKindApplication: 'आवेदन रिमाइंडर',
    notificationChannelInApp: 'CareerScope में',
    notificationChannelEmail: 'ईमेल',
    notificationEmailNote:
      'ईमेल आपके सत्यापित खाता पते पर जाता है और तभी भेजा जाता है जब इस डिप्लॉयमेंट के लिए ईमेल डिलीवरी कॉन्फ़िगर हो। पुश सूचनाएँ उपलब्ध नहीं हैं।',
    notificationSecurityNote:
      'खाता सुरक्षा नोटिस हमेशा CareerScope में और ईमेल से आते हैं; इन्हें बंद नहीं किया जा सकता।',
    notificationLocaleLabel: 'सूचना भाषा',
    notificationTimeZoneLabel: 'शांत घंटों और डाइजेस्ट के लिए समय क्षेत्र',
    notificationQuietHoursToggle: 'ईमेल के लिए शांत घंटे',
    notificationQuietHoursStart: 'शांत शुरू',
    notificationQuietHoursEnd: 'शांत समाप्त',
    notificationDigestLabel: 'नौकरी मैच और आवेदन ईमेल',
    notificationDigestImmediate: 'होते ही भेजें',
    notificationDigestDaily: 'रोज़ एक डाइजेस्ट',
    notificationDigestTime: 'डाइजेस्ट समय',
    notificationThresholdLabel: 'न्यूनतम नौकरी मैच स्कोर (%)',
    notificationThresholdHelp: 'इस स्कोर या उससे अधिक के शेड्यूल खोज परिणामों पर अलर्ट आते हैं।',
    notificationPreferenceSaving: 'सूचना प्राथमिकता सहेजी जा रही है…',
    notificationPreferenceSaved: 'सूचना प्राथमिकता सहेजी गई।',
    notificationPreferenceReloaded: 'वर्तमान प्राथमिकता सर्वर से फिर लोड की गई।',
    languageHeading: 'इंटरफ़ेस भाषा',
    languageLabel: 'इंटरफ़ेस भाषा चुनें',
    languageHelp:
      'यह प्राथमिकता कार्यक्षेत्र नेविगेशन, सूचना नियंत्रण, खाता सुरक्षा और कुछ नौकरी-खोज नियंत्रणों का अनुवाद करती है। कई स्क्रीन अभी अंग्रेज़ी में हैं।',
    english: 'English',
    telugu: 'తెలుగు',
    hindi: 'हिन्दी',
    languageSaved: 'भाषा प्राथमिकता इस डिवाइस पर सहेजी गई।',
    languageSavedThisPage:
      'ब्राउज़र संग्रहण उपलब्ध नहीं है। यह प्राथमिकता इस पृष्ठ को रीफ़्रेश या बंद करने तक सक्रिय रहेगी।',
    sessionExpired: 'आपका सत्र समाप्त हो गया। सहेजे नहीं गए बदलाव खो जाएँगे। साइन इन पर जाएँ?',
    loading: 'लोड हो रहा है…',
    loadingWorkspace: 'कार्यस्थान लोड हो रहा है…',
    workspaceUnavailable: 'कार्यस्थान उपलब्ध नहीं है',
    localServiceError: 'स्थानीय सेवा से संपर्क नहीं हो सका।',
    searchHistoryHeading: 'खोज इतिहास',
    loadingSearchHistory: 'खोजें लोड हो रही हैं…',
    searchHistoryErrorTitle: 'आपका खोज इतिहास लोड नहीं हो सका',
    searchHistoryErrorDetail: 'अपना कनेक्शन जाँचें और फिर कोशिश करें।',
    noSearchHistory: 'अभी कोई खोज नहीं है।',
    searchHistoryLabel: 'खोज इतिहास',
    sourceHealthHeading: 'हाल के स्रोत परिणाम',
    sourceHealthScope: 'आपकी पिछली 50 खोजों पर आधारित; यह लाइव प्रदाता उपलब्धता नहीं दिखाता।',
    sourceHealthNone: 'हाल की खोजों में स्रोत परिणाम दर्ज नहीं हैं।',
    sourceHealthObservations: 'दर्ज परिणाम',
    sourceHealthCompleted: 'पूरी हुईं',
    sourceHealthEmpty: 'कोई परिणाम नहीं',
    sourceHealthFailed: 'विफल',
    sourceHealthPermissionPending: 'अनुमति समीक्षा लंबित',
    sourceHealthAccepted: 'खोजों में स्वीकार किए गए (दोहराव संभव)',
    sourceHealthLatest: 'नवीनतम',
    sourceHealthLatestRun: 'खोज का समय',
    sourceHealthLatestDuration: 'पिछले डेटा संग्रह में लगा समय',
    searchWorkspaceEyebrow: 'खोज कार्यक्षेत्र',
    findYourNextRole: 'अपनी अगली भूमिका खोजें',
    searchSourcesLegend: 'स्रोत',
    checkingApprovedSources: 'स्वीकृत नौकरी स्रोत जाँचे जा रहे हैं…',
    sourceAvailabilityError:
      'नौकरी स्रोतों की उपलब्धता जाँची नहीं जा सकी। कनेक्शन बहाल होने पर फिर कोशिश करें।',
    sourcePermissionPending:
      'चुने गए स्रोत की स्वीकृत, वर्तमान अनुमति प्रोफ़ाइल मिलने तक नौकरी खोज उपलब्ध नहीं है।',
    noApprovedSources: 'अभी कोई नौकरी स्रोत उपलब्ध नहीं है।',
    jobSourcesErrorTitle: 'नौकरी स्रोत लोड नहीं हो सके।',
    discoveryMode: 'खोज का तरीका',
    roleOrTechnology: 'भूमिका या तकनीक',
    savedTargetRoles: 'सहेजी गई लक्ष्य भूमिकाएँ',
    searchButton: 'खोजें',
    searchStarting: 'खोज शुरू हो रही है…',
    searchConnectionError: 'अपना कनेक्शन जाँचें और फिर कोशिश करें।',
    searchStartError: 'खोज शुरू नहीं हो सकी',
    searchCancelError: 'खोज रद्द नहीं हो सकी',
    searchResultsError: 'ये परिणाम लोड नहीं हो सके',
    noSearchSelected: 'कोई खोज नहीं चुनी गई',
    startOrChooseSearch: 'ऊपर खोज शुरू करें या खोज इतिहास से पिछली खोज चुनें।',
    loadingSearchResults: 'परिणाम लोड हो रहे हैं…',
    noJobsFound: 'कोई नौकरी नहीं मिली',
    noMatchingJobs: 'कोई मेल खाती नौकरी नहीं है',
    searchReturnedNoResults: 'इस खोज में परिणाम नहीं मिले। दूसरे शब्द या स्रोत आज़माएँ।',
    noResultsMatchFilter: 'इस खोज में फ़िल्टर से मेल नहीं मिला। फ़िल्टर हटाकर देखें।',
    clearSearchFilter: 'फ़िल्टर हटाएँ',
    rerunWithCurrentProfile: 'वर्तमान प्रोफ़ाइल से फिर खोजें',
    rerunWithCurrentProfileHint:
      'एक अलग खोज शुरू होगी। पिछली खोज आपके इतिहास में रहेगी। अगर आपकी प्रोफ़ाइल सहेजी हुई है, तो नई खोज उसका और उपलब्ध पार्स किए गए रिज़्यूमे का उपयोग करेगी।',
    searchResultPages: 'खोज परिणाम पृष्ठ',
    searchPreviousPage: 'पिछला पृष्ठ',
    searchNextPage: 'अगला पृष्ठ',
    searchPageLabel: 'पृष्ठ',
    searchPageOf: 'में से',
    jobClaimedDateChanged:
      'बाद की खोज में पोस्टिंग की तारीख़ नई बताई गई। इससे नई रिक्ति की पुष्टि नहीं होती।',
    jobFirstObserved: 'आपकी खोजों में पहली बार दिखा',
    jobLastObserved: 'आपकी खोजों में आख़िरी बार दिखा',
    sourceUnavailable: 'यह स्रोत अभी उपलब्ध नहीं है।',
    jobDescriptionUnavailable: 'विवरण उपलब्ध नहीं है।',
    reportPostingIssue: 'नौकरी पोस्ट की समस्या बताएँ',
    chooseFeedbackReason: 'कारण चुनें',
    feedbackIrrelevant: 'मेरे लिए प्रासंगिक नहीं',
    feedbackDuplicate: 'डुप्लिकेट पोस्ट',
    feedbackIncorrect: 'पोस्ट की जानकारी गलत है',
    feedbackUnavailable: 'पोस्ट अब उपलब्ध नहीं है',
    feedbackSuspicious: 'पोस्ट संदिग्ध लगती है',
    savingFeedback: 'सहेजा जा रहा है…',
    updateFeedback: 'फ़ीडबैक अपडेट करें',
    sendFeedback: 'फ़ीडबैक भेजें',
    feedbackSaveError: 'फ़ीडबैक सहेजा नहीं जा सका। फिर कोशिश करें।',
    feedbackRecorded: 'आपका फ़ीडबैक दर्ज हुआ। इससे पोस्ट या आवेदन की स्थिति नहीं बदलती।',
    accountSecurity: 'खाता सुरक्षा',
    backToSearch: 'खोज पर वापस जाएँ',
    emailVerifiedOn: '{value} को ईमेल सत्यापित हुआ।',
    emailVerificationNotRecorded: 'ईमेल सत्यापन दर्ज नहीं है।',
    changeSignInEmail: 'साइन-इन ईमेल बदलें',
    currentEmail: 'वर्तमान ईमेल',
    notAvailable: 'उपलब्ध नहीं',
    newEmailAddress: 'नया ईमेल पता',
    sendingVerificationCodes: 'सत्यापन कोड भेजे जा रहे हैं…',
    sendVerificationCodes: 'सत्यापन कोड भेजें',
    enterBothEmailCodes:
      'दोनों छह-अंकीय कोड दर्ज करें। बदलाव लागू होने से पहले दोनों पतों का सत्यापन आवश्यक है।',
    codeSentToCurrentEmail: 'वर्तमान ईमेल पर भेजा गया कोड',
    currentEmailVerified: 'वर्तमान ईमेल सत्यापित',
    verifyCurrentEmail: 'वर्तमान ईमेल सत्यापित करें',
    codeSentToNewEmail: 'नए ईमेल पर भेजा गया कोड',
    newEmailVerified: 'नया ईमेल सत्यापित',
    verifyNewEmail: 'नया ईमेल सत्यापित करें',
    emailChangeCodesSent: 'आपके वर्तमान और नए ईमेल पतों पर कोड भेजे गए।',
    emailAddressUpdated: 'ईमेल पता अपडेट हुआ। पिछले पते पर सत्यापन सूचना भेजी गई।',
    currentAddressVerified: 'वर्तमान पता सत्यापित है। अब नए पते का सत्यापन करें।',
    newAddressVerified: 'नया पता सत्यापित है। अब वर्तमान पते का सत्यापन करें।',
    sessionSignOutAllConfirm: 'क्या अन्य सभी सत्रों से साइन आउट करें? यह सत्र चालू रहेगा।',
    otherSessionsSignedOut: 'अन्य सत्रों से साइन आउट हो गया। यह सत्र चालू रहेगा।',
    signOutDeviceConfirm: 'क्या {value} से साइन आउट करें? उस डिवाइस पर फिर से साइन इन करना होगा।',
    signOutDeviceLabel: '{value} से साइन आउट करें',
    deviceSignedOut: '{value} से साइन आउट हो गया।',
    pleaseTryAgain: 'कृपया फिर कोशिश करें।',
    pleaseTryConnection: 'कनेक्शन उपलब्ध होने पर फिर कोशिश करें।',
    apiError400: 'जानकारी जाँचें और फिर कोशिश करें।',
    apiError401: 'सत्र या सत्यापन अब मान्य नहीं है। फिर साइन इन करें या नया कोड माँगें।',
    apiError403: 'इस कार्रवाई की अनुमति नहीं है।',
    apiError404: 'खाता-सुरक्षा का यह विकल्प उपलब्ध नहीं है।',
    apiError409: 'यह जानकारी बदल गई या अपडेट नहीं हो सकी। रीफ़्रेश करके फिर कोशिश करें।',
    apiError413: 'दी गई जानकारी बहुत बड़ी है।',
    apiError429: 'बहुत अधिक प्रयास हुए। थोड़ी देर बाद फिर कोशिश करें।',
    apiError503: 'सेवा अस्थायी रूप से उपलब्ध नहीं है। थोड़ी देर बाद फिर कोशिश करें।',
    apiError507:
      'रिज़्यूमे स्टोरेज भर गया है। कोई अनावश्यक पूरा रिज़्यूमे हटाएँ या बाद में कोशिश करें।',
    apiErrorDefault: 'अनुरोध पूरा नहीं हो सका। फिर कोशिश करें।',
    // Machine-drafted: requires native-speaker review before release.
    resumeUploadChanged:
      'सहेजते समय यह अपलोड बदल गया। अपनी रिज़्यूमे सूची देखें और ज़रूरत हो तो फिर अपलोड करें।',
    // Machine-drafted: requires native-speaker review before release.
    resumeCancelUnavailable:
      'इस अपलोड को अब रद्द नहीं किया जा सकता। मौजूदा स्थिति देखने के लिए रीफ़्रेश करें।',
    // AI-assisted translation; native-speaker review pending.
    resumeQualityHeading: 'रिज़्यूमे गुणवत्ता जाँच',
    resumeQualityDescription:
      'ये जाँचें दिखाती हैं कि पार्सर ने क्या पहचाना। ये सटीकता या पूर्णता की पुष्टि नहीं करतीं।',
    resumeQualityCharacterCount: '{value} अक्षर निकाले गए।',
    resumeQualityContact: 'संपर्क विवरण',
    resumeQualitySectionsDetected: 'पार्सर ने {value} अनुभागों में कुछ पहचाना।',
    resumeQualityContactChannels: 'मिले संपर्क माध्यम: {value}।',
    resumeQualityDatedClaims:
      'पार्स की गई तिथियों वाली संरचित प्रविष्टियाँ: {value}। बिना पार्स तिथि वाली प्रविष्टियाँ दस्तावेज़ में सही हो सकती हैं।',
    resumeQualitySkills: 'कौशल',
    resumeQualityExperience: 'कार्य अनुभव',
    resumeQualityEducation: 'शिक्षा',
    resumeQualityDetected: 'पार्सर ने पहचाना',
    resumeQualityNotDetected: 'पार्सर ने नहीं पहचाना',
    resumeQualityGuidance:
      'नीचे निकाले गए पाठ की समीक्षा करें। यदि कोई अनुभाग छूटा है या गलत है, तो इन फ़ील्ड का उपयोग करने से पहले उसे स्वयं जोड़ें या सुधारें।',
    accountSecurityBack: 'खोज पर वापस जाएँ',
    emailVerificationUnrecorded: 'ईमेल सत्यापन दर्ज नहीं है।',
    emailChangeUnavailable: 'साइन-इन ईमेल बदलें',
    emailCodesSending: 'सत्यापन कोड भेजे जा रहे हैं…',
    emailCodesSend: 'सत्यापन कोड भेजें',
    sessionSignOutOthersConfirm: 'क्या अन्य सभी सत्रों से साइन आउट करें? यह सत्र चालू रहेगा।',
    signOutOthersLoading: 'अन्य सत्रों से साइन आउट हो रहा है',
    signOutOthers: 'अन्य सत्रों से साइन आउट करें',
    activeSessions: 'सक्रिय सत्र',
    activeSessionsLoading: 'सक्रिय सत्र लोड हो रहे हैं…',
    couldNotLoadSessions: 'सक्रिय सत्र लोड नहीं हो सके।',
    tryConnectionAgain: 'कनेक्शन जाँचकर फिर कोशिश करें।',
    retrying: 'फिर कोशिश हो रही है…',
    noSessions: 'दिखाने के लिए कोई सक्रिय सत्र उपलब्ध नहीं है।',
    activeDevicesLabel: 'सक्रिय डिवाइस और सत्र',
    thisDevice: 'यह डिवाइस',
    started: 'शुरू हुआ',
    lastRefreshed: 'अंतिम बार अपडेट',
    signingOut: 'साइन आउट हो रहा है…',
    signOutThisDevice: 'इस डिवाइस से साइन आउट करें',
    couldNotSignOutSessions: 'अन्य सत्रों से साइन आउट नहीं हो सका।',
    optionalProductUpdates: 'वैकल्पिक उत्पाद अपडेट',
    loadingMarketingPreference: 'मार्केटिंग प्राथमिकता लोड हो रही है…',
    couldNotLoadMarketing: 'आपकी मार्केटिंग प्राथमिकता लोड नहीं हो सकी।',
    optedInProductUpdates: 'आपने वैकल्पिक उत्पाद अपडेट के लिए सहमति दी{value}।',
    versionInParentheses: ' (संस्करण {value})',
    notOptedInProductUpdates: 'आपने वैकल्पिक उत्पाद अपडेट के लिए सहमति नहीं दी है।',
    couldNotUpdateMarketing: 'आपकी मार्केटिंग प्राथमिकता अपडेट नहीं हो सकी।',
    savingPreference: 'प्राथमिकता सहेजी जा रही है…',
    withdrawMarketingConsent: 'मार्केटिंग सहमति वापस लें',
    optInProductUpdates: 'उत्पाद अपडेट के लिए सहमति दें',
    // Machine-drafted: requires native-speaker review before release.
    noticeRateLimited: 'बहुत अधिक साइन-इन प्रयास। थोड़ी देर बाद फिर कोशिश करें।',
    testModeBrandVersion: 'परीक्षण मोड — जारी रखने के लिए एक भूमिका चुनें',
    secureEmailSignIn: 'सुरक्षित ईमेल साइन-इन',
    signInUnavailable: 'साइन-इन उपलब्ध नहीं है',
    couldNotRequestCode: 'कोड का अनुरोध नहीं किया जा सका। फिर कोशिश करें।',
    couldNotVerifyCode: 'कोड सत्यापित नहीं किया जा सका। फिर कोशिश करें।',
    codeInvalidOrExpired: 'कोड अमान्य है या समाप्त हो गया है। नया कोड माँगकर फिर कोशिश करें।',
    signInTemporarilyUnavailable:
      'साइन-इन अस्थायी रूप से उपलब्ध नहीं है। थोड़ी देर बाद फिर कोशिश करें।',
    selectTestAccount: 'परीक्षण खाता चुनें',
    chooseRoleToEnter:
      'कार्यक्षेत्र में प्रवेश के लिए एक भूमिका चुनें। पासवर्ड की आवश्यकता नहीं है।',
    sessionExpiredUnsaved: 'आपका सत्र समाप्त हो गया है। सहेजे नहीं गए बदलाव खो गए हैं।',
    roleAdmin: 'व्यवस्थापक',
    roleCandidate: 'उम्मीदवार',
    adminWorkspaceDescription:
      'पृथक व्यवस्थापक परीक्षण कार्यक्षेत्र; विशेषाधिकार प्राप्त प्रशासन सक्षम नहीं है',
    candidateWorkspaceDescription: 'नौकरियाँ खोजें और अपने आवेदनों को ट्रैक करें',
    createCareerScopeAccount: 'अपना CareerScope खाता बनाएँ',
    signInToCareerScope: 'CareerScope में साइन इन करें',
    verifyEmailSignUp: 'उम्मीदवार के स्वामित्व वाला खाता बनाने के लिए अपना ईमेल सत्यापित करें।',
    verifyEmailSignIn: 'हम आपके खाते के पते पर एक बार इस्तेमाल होने वाला सत्यापन कोड ईमेल करेंगे।',
    checkInboxForCode:
      'यदि अनुरोध पूरा किया जा सकता है, तो सत्यापन कोड के लिए अपना इनबॉक्स देखें। कोड पाँच मिनट में समाप्त हो जाते हैं।',
    emailAddress: 'ईमेल पता',
    sixDigitVerificationCode: 'छह अंकों का सत्यापन कोड',
    enterCodeHelp: 'अपने ईमेल से कोड दर्ज करें। इसे कभी साझा न करें।',
    verifying: 'सत्यापित किया जा रहा है…',
    verifyAndCreateAccount: 'सत्यापित करें और खाता बनाएँ',
    verifyAndSignIn: 'सत्यापित करें और साइन इन करें',
    sending: 'भेजा जा रहा है…',
    resendCodeIn: '{value} सेकंड में कोड फिर भेजें',
    resendCode: 'कोड फिर भेजें',
    useDifferentEmail: 'दूसरे ईमेल का उपयोग करें',
    dateOfBirth: 'जन्म तिथि',
    ageScreenHelp:
      'हम इसका उपयोग केवल आयु पात्रता जाँचने के लिए करते हैं। हम आपकी जन्म तिथि नहीं रखते; केवल स्क्रीनिंग परिणाम रखा जाता है।',
    legalNotices: 'कानूनी नोटिस',
    acceptTermsPrefix: 'मैं',
    acceptTermsSuffix: 'स्वीकार करता/करती हूँ',
    termsOfServiceWithVersion: 'सेवा की शर्तें ({value})',
    acknowledgePrivacyPrefix: 'मैं',
    privacyNoticeWithVersion: 'गोपनीयता सूचना ({value})',
    acknowledgePrivacySuffix: 'की प्राप्ति की पुष्टि करता/करती हूँ',
    marketingOptInLabel:
      'मुझे वैकल्पिक CareerScope उत्पाद अपडेट भेजें। यह आवश्यक नहीं है और इसे बाद में वापस लिया जा सकता है।',
    sendVerificationCode: 'सत्यापन कोड भेजें',
    signInExistingAccount: 'मौजूदा खाते में साइन इन करें',
    createAnAccount: 'खाता बनाएँ',
    noSignInMethod: 'इस वातावरण के लिए कोई साइन-इन विधि सक्षम नहीं है।',
    routeLoadingWorkspace: 'आपका कार्यक्षेत्र लोड हो रहा है…',
    routeLoadingCareerScope: 'CareerScope लोड हो रहा है',
    pageLoadErrorTitle: 'यह पेज लोड नहीं हो सका',
    pageLoadErrorBody: 'हमारी ओर से कुछ गलत हो गया। आपकी सहेजी नौकरियाँ और प्रोफ़ाइल सुरक्षित हैं।',
    tryAgain: 'फिर कोशिश करें',
    goToDashboard: 'डैशबोर्ड पर जाएँ',
    pageNotFoundTitle: 'पेज नहीं मिला',
    pageNotFoundBody: 'आप जिस पेज को खोज रहे हैं वह मौजूद नहीं है या स्थानांतरित हो गया है।',
    findJobs: 'नौकरियाँ खोजें',
    previewOnly: 'केवल पूर्वावलोकन।',
    previewBannerBody:
      'यह UI समीक्षा के लिए CareerScope फ्रंटएंड है — पंजीकरण और साइन-इन अक्षम हैं, कोई डेटा एकत्र या सहेजा नहीं जाता, और बैकएंड बाद में शुरू होगा।',
  },
} as const;

export type InterfaceMessage = keyof typeof messages.en;

/** Type guard for a supported locale code. */
export function isInterfaceLocale(value: unknown): value is InterfaceLocale {
  return typeof value === 'string' && (interfaceLocales as readonly string[]).includes(value);
}

/** BCP-47 tag for Intl date/number formatting in the interface language (Indian conventions). */
export function interfaceLocaleTag(locale: InterfaceLocale): 'en-IN' | 'te-IN' | 'hi-IN' {
  return locale === 'en' ? 'en-IN' : locale === 'te' ? 'te-IN' : 'hi-IN';
}

/**
 * Keeps `<html lang>` in sync with the interface language. Screen readers
 * pick pronunciation from it, and native form-validation messages follow
 * it, so a stored Telugu/Hindi preference must apply on page load — not
 * only when the user re-selects the language in settings.
 */
export function syncDocumentLanguage(locale: InterfaceLocale): void {
  if (typeof document !== 'undefined') document.documentElement.lang = locale;
}

/** Raw catalogue entry: a string, or a function of a count for plural forms. */
export function interfaceMessage(
  locale: InterfaceLocale,
  key: InterfaceMessage,
): string | ((count: number) => string) {
  return messages[locale][key];
}

/** Resolved text for a key; `count` is used only by plural entries. */
export function localizedText(locale: InterfaceLocale, key: InterfaceMessage, count = 0): string {
  const message = interfaceMessage(locale, key);
  return typeof message === 'string' ? message : message(count);
}

/** Text with `{value}` replaced by `value`. */
export function localizedValue(
  locale: InterfaceLocale,
  key: InterfaceMessage,
  value: string | number,
): string {
  return localizedText(locale, key).replace('{value}', () => String(value));
}

/** Localised message for an HTTP status, with a generic fallback for statuses without one. */
export function localizedApiErrorMessage(locale: InterfaceLocale, status: number): string {
  const keyByStatus: Partial<Record<number, InterfaceMessage>> = {
    400: 'apiError400',
    401: 'apiError401',
    403: 'apiError403',
    404: 'apiError404',
    409: 'apiError409',
    413: 'apiError413',
    429: 'apiError429',
    503: 'apiError503',
    507: 'apiError507',
  };
  return localizedText(locale, keyByStatus[status] ?? 'apiErrorDefault');
}

/**
 * Localised message for a failed sign-in, code or recovery request. The auth
 * screens use this instead of the API client's English `Error.message`, so an
 * invalid/expired code, a rate limit and an unavailable sign-in read the same
 * in every interface language and never echo server text.
 */
export function localizedAuthErrorMessage(locale: InterfaceLocale, status: number): string {
  const keyByStatus: Partial<Record<number, InterfaceMessage>> = {
    400: 'apiError400',
    401: 'codeInvalidOrExpired',
    403: 'apiError403',
    404: 'signInTemporarilyUnavailable',
    429: 'noticeRateLimited',
    503: 'signInTemporarilyUnavailable',
  };
  return localizedText(locale, keyByStatus[status] ?? 'apiErrorDefault');
}

// Subscribers notified on change; the native `storage` event covers other tabs but not this one.
const localeListeners = new Set<() => void>();
let fallbackLocale: InterfaceLocale = 'en';
// Holds the choice for this page load when localStorage is unavailable.
let pageLocaleOverride: InterfaceLocale | undefined;

function readInterfaceLocale(): InterfaceLocale {
  if (pageLocaleOverride) return pageLocaleOverride;
  try {
    const stored = window.localStorage.getItem(localeStorageKey);
    return isInterfaceLocale(stored) ? stored : fallbackLocale;
  } catch {
    return fallbackLocale;
  }
}

function subscribeInterfaceLocale(listener: () => void) {
  localeListeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === localeStorageKey || event.key === null) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    localeListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** Applies and persists a locale. Returns false if storage failed, in which case it applies to this page only. */
export function setInterfaceLocale(locale: InterfaceLocale): boolean {
  fallbackLocale = locale;
  syncDocumentLanguage(locale);
  try {
    window.localStorage.setItem(localeStorageKey, locale);
    pageLocaleOverride = undefined;
    for (const listener of localeListeners) listener();
    return true;
  } catch {
    // Keep the selection available for the current page when browser storage is disabled.
    pageLocaleOverride = locale;
    for (const listener of localeListeners) listener();
    return false;
  }
}

/**
 * Current locale. Renders 'en' on the server so hydration matches, then
 * follows the stored choice. The effect syncs `<html lang>` once the stored
 * choice is known, so assistive technology and native validation messages
 * use the right language without waiting for a settings visit.
 */
export function useInterfaceLocale(): InterfaceLocale {
  const locale = useSyncExternalStore<InterfaceLocale>(
    subscribeInterfaceLocale,
    readInterfaceLocale,
    () => 'en',
  );
  useEffect(() => {
    syncDocumentLanguage(locale);
  }, [locale]);
  return locale;
}
