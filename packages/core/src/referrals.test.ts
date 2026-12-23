import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canIntroduce,
  canMessageReferral,
  canSignalAvailability,
  companyAssociationVerified,
  isPaidReferralSolicitation,
  normalizeCompanyDomain,
  normalizeReferrerDirectoryQuery,
  referralOutcomeTransition,
  referralRequestAllowed,
  referralRevocationPlan,
  referralTransition,
  referrerDirectoryEligible,
  referrerVerificationTransition,
} from './referrals.js';

describe('verified referrals domain (Stage 14, flagged off)', () => {
  it('referrer verification passes through pending', () => {
    assert.equal(referrerVerificationTransition('unverified', 'verified'), false);
    assert.equal(referrerVerificationTransition('pending', 'verified'), true);
    assert.equal(referrerVerificationTransition('verified', 'suspended'), true);
  });

  it('company association needs a confirmed matching domain', () => {
    assert.equal(
      companyAssociationVerified({
        workEmailDomain: 'Example.com',
        companyDomain: 'www.example.com',
        domainConfirmed: true,
      }),
      true,
    );
    assert.equal(
      companyAssociationVerified({
        workEmailDomain: 'gmail.com',
        companyDomain: 'example.com',
        domainConfirmed: true,
      }),
      false,
    );
    assert.equal(
      companyAssociationVerified({
        workEmailDomain: 'example.com',
        companyDomain: 'example.com',
        domainConfirmed: false,
      }),
      false,
    );
  });

  it('claimed domains must be bare domains', () => {
    assert.equal(normalizeCompanyDomain(' www.Example.com. '), 'example.com');
    assert.equal(normalizeCompanyDomain('WWW.Example.COM'), 'example.com');
    assert.equal(normalizeCompanyDomain('example.com.'), 'example.com');
    assert.equal(normalizeCompanyDomain('careers.example.co.in'), 'careers.example.co.in');
    assert.equal(normalizeCompanyDomain('https://example.com/path'), null);
    assert.equal(normalizeCompanyDomain('example.com/path'), null);
    assert.equal(normalizeCompanyDomain('example.com:8080'), null);
    assert.equal(normalizeCompanyDomain('exam ple.com'), null);
    assert.equal(normalizeCompanyDomain('example .com'), null);
    assert.equal(normalizeCompanyDomain('person@example.com'), null);
    assert.equal(normalizeCompanyDomain('example'), null);
    assert.equal(normalizeCompanyDomain('example..com'), null);
    assert.equal(normalizeCompanyDomain('.example.com'), null);
    assert.equal(normalizeCompanyDomain('example.com..'), null);
    assert.equal(normalizeCompanyDomain('-bad.example'), null);
    assert.equal(normalizeCompanyDomain(`${'a'.repeat(64)}.example.com`), null);
    // A trailing dot or www. prefix never breaks a confirmed association.
    assert.equal(
      companyAssociationVerified({
        workEmailDomain: 'example.com.',
        companyDomain: 'www.example.com',
        domainConfirmed: true,
      }),
      true,
    );
  });

  it('availability needs verified identity, association and capacity', () => {
    assert.equal(
      canSignalAvailability({
        verification: 'verified',
        associationVerified: true,
        openRequests: 0,
      }),
      true,
    );
    assert.equal(
      canSignalAvailability({
        verification: 'pending',
        associationVerified: true,
        openRequests: 0,
      }),
      false,
    );
    assert.equal(
      canSignalAvailability({
        verification: 'verified',
        associationVerified: true,
        openRequests: 5,
      }),
      false,
    );
  });

  it('request lifecycle allows revocation but not resurrection', () => {
    assert.equal(referralTransition('pending', 'accepted'), true);
    assert.equal(referralTransition('accepted', 'introduced'), true);
    assert.equal(referralTransition('introduced', 'revoked'), true);
    assert.equal(referralTransition('revoked', 'accepted'), false);
    assert.equal(referralTransition('declined', 'accepted'), false);
  });

  it('introduction needs consent from both sides', () => {
    const base = {
      status: 'accepted' as const,
      candidateConsented: true,
      referrerConsented: true,
      revoked: false,
    };
    assert.equal(canIntroduce(base), true);
    assert.equal(canIntroduce({ ...base, candidateConsented: false }), false);
    assert.equal(canIntroduce({ ...base, referrerConsented: false }), false);
    assert.equal(canIntroduce({ ...base, revoked: true }), false);
    assert.equal(canMessageReferral('pending'), false);
    assert.equal(canMessageReferral('introduced'), true);
  });

  it('paid-referral solicitation and spam are rejected with reasons', () => {
    assert.equal(isPaidReferralSolicitation('I will pay for a referral'), true);
    assert.equal(isPaidReferralSolicitation('Referral fee is 5000'), true);
    assert.equal(isPaidReferralSolicitation('Please refer me for the backend role'), false);
    // Bypass wording: no word "referral", split lines, spaced letters.
    for (const message of [
      'pay me 500',
      'Please send money first',
      'paid referral available',
      'I will pay\nfor a referral',
      'p a y me for the referral',
      'charge is 2000',
      'send 500 rupees to my UPI',
      'referral for cash',
    ])
      assert.equal(isPaidReferralSolicitation(message), true, message);
    for (const message of [
      'Please send me your resume',
      'Give me 5 minutes to check the opening',
      'I work on the payments team and would love a referral',
    ])
      assert.equal(isPaidReferralSolicitation(message), false, message);
    assert.deepEqual(
      referralRequestAllowed({
        requestsToday: 0,
        message: 'pay for referral',
        referrerAvailable: true,
      }),
      { allowed: false, reason: 'paid_referral' },
    );
    assert.deepEqual(
      referralRequestAllowed({ requestsToday: 3, message: 'hello', referrerAvailable: true }),
      { allowed: false, reason: 'rate_limit' },
    );
    assert.deepEqual(
      referralRequestAllowed({ requestsToday: 0, message: 'hello', referrerAvailable: true }),
      { allowed: true, reason: null },
    );
  });

  it('outcomes move forward only and revocation deletes shared data', () => {
    assert.equal(referralOutcomeTransition('unknown', 'applied'), true);
    assert.equal(referralOutcomeTransition('offer', 'applied'), false);
    assert.equal(referralOutcomeTransition('hired', 'not_progressed'), false);
    assert.equal(referralRevocationPlan('pending').deleteMessages, true);
    assert.deepEqual(referralRevocationPlan('introduced'), {
      deleteMessages: true,
      deleteSharedDetails: true,
      keepAuditStub: true,
    });
  });
});

describe('consenting-referrer directory (14.04)', () => {
  const base = {
    verification: 'verified' as const,
    associationVerified: true,
    available: true,
    openRequests: 0,
    isSelf: false,
  };
  it('lists only available, verified, under-cap referrers, never self', () => {
    assert.equal(referrerDirectoryEligible(base), true);
    assert.equal(referrerDirectoryEligible({ ...base, available: false }), false);
    assert.equal(referrerDirectoryEligible({ ...base, verification: 'pending' }), false);
    assert.equal(referrerDirectoryEligible({ ...base, associationVerified: false }), false);
    assert.equal(referrerDirectoryEligible({ ...base, openRequests: 5 }), false);
    assert.equal(referrerDirectoryEligible({ ...base, isSelf: true }), false);
  });

  it('bounds directory search text', () => {
    assert.equal(normalizeReferrerDirectoryQuery(undefined), null);
    assert.equal(normalizeReferrerDirectoryQuery('  '), null);
    assert.equal(normalizeReferrerDirectoryQuery('  Example   Corp '), 'Example Corp');
    assert.equal(normalizeReferrerDirectoryQuery('x'.repeat(150))?.length, 100);
  });
});

describe('referral fail-closed hardening', () => {
  it('association needs bare domains and never a public mailbox provider', () => {
    for (const domain of ['gmail.com', 'mail.gmail.com', 'outlook.com'])
      assert.equal(
        companyAssociationVerified({
          workEmailDomain: domain,
          companyDomain: domain,
          domainConfirmed: true,
        }),
        false,
        domain,
      );
    // Equally malformed strings matching each other verify nothing.
    for (const domain of ['https://example.com', 'example.com/path', 'exam ple.com'])
      assert.equal(
        companyAssociationVerified({
          workEmailDomain: domain,
          companyDomain: domain,
          domainConfirmed: true,
        }),
        false,
        domain,
      );
    assert.equal(referrerVerificationTransition('bogus' as never, 'pending'), false);
    assert.equal(referralTransition('bogus' as never, 'accepted'), false);
    assert.equal(referralOutcomeTransition('bogus' as never, 'applied'), false);
    assert.equal(referralOutcomeTransition('unknown', 'bogus' as never), false);
  });
  it('malformed counts fail closed', () => {
    for (const openRequests of [Number.NaN, -1, 1.5])
      assert.equal(
        canSignalAvailability({
          verification: 'verified',
          associationVerified: true,
          openRequests,
        }),
        false,
        String(openRequests),
      );
    for (const requestsToday of [Number.NaN, -1, 1.5])
      assert.deepEqual(
        referralRequestAllowed({ requestsToday, message: 'hello', referrerAvailable: true }),
        { allowed: false, reason: 'rate_limit' },
        String(requestsToday),
      );
  });
  it('amount and UPI solicitation wording is rejected', () => {
    for (const message of [
      'referral for 500 rupees',
      '$50 for a referral',
      '500/- for referral',
      'my UPI id: someone@okhdfcbank',
      'send to someone@paytm please',
      'p@y me 500',
    ])
      assert.equal(isPaidReferralSolicitation(message), true, message);
    assert.equal(isPaidReferralSolicitation('Please send your resume to hr@example.com'), false);
  });
});

describe('referrals fail-closed hardening', () => {
  it('unknown and prototype values never transition, truthy is not consent', () => {
    assert.equal(referrerVerificationTransition('__proto__' as never, 'verified'), false);
    assert.equal(referralTransition('__proto__' as never, 'accepted'), false);
    assert.equal(
      canIntroduce({
        status: 'accepted',
        candidateConsented: 'yes',
        referrerConsented: 1,
        revoked: '',
      } as never),
      false,
    );
    assert.equal(
      canIntroduce({
        status: 'accepted',
        candidateConsented: true,
        referrerConsented: true,
        revoked: false,
      }),
      true,
    );
    assert.equal(normalizeCompanyDomain(42 as never), null);
  });

  it('bare-amount and punctuated price solicitation is refused', () => {
    for (const message of [
      'send 500',
      'transfer 2000 please',
      'give me 500',
      'price: 500',
      'cost is 500',
      'payment required',
      'charges apply',
      'pay-me 500',
      'p\u0430y me 500', // Cyrillic а look-alike,
    ])
      assert.equal(isPaidReferralSolicitation(message), true, message);
    for (const message of [
      'Give me 5 minutes to check the opening',
      'Please send me your resume',
      'I will give 100 percent effort in the interview',
    ])
      assert.equal(isPaidReferralSolicitation(message), false, message);
  });
});

describe('referral solicitation and directory query hardening', () => {
  it('joined, spaced-digit and spelled-amount solicitation is refused', () => {
    for (const message of [
      'payme500',
      'send 5 0 0 please',
      'pay five hundred rupees',
      'transfer two thousand',
    ])
      assert.equal(isPaidReferralSolicitation(message), true, message);
    assert.equal(isPaidReferralSolicitation('I can refer you for five roles'), false);
  });

  it('directory query truncation never splits a surrogate pair', () => {
    const query = normalizeReferrerDirectoryQuery(`${'a'.repeat(99)}\u{1f600}extra`);
    assert.equal(query, 'a'.repeat(99));
  });
});

describe('referrer directory query malformed-input hardening', () => {
  it('a non-string query is no filter, never a throw', () => {
    assert.equal(normalizeReferrerDirectoryQuery(123 as never), null);
    assert.equal(normalizeReferrerDirectoryQuery(['acme'] as never), null);
    assert.equal(normalizeReferrerDirectoryQuery(null as never), null);
    assert.equal(normalizeReferrerDirectoryQuery('  acme  '), 'acme');
  });
});

describe('paid-referral rails and dollar wording', () => {
  it('refuses payment-rail, crypto, gift-card and dollar solicitation', () => {
    for (const message of [
      'referral for 500 bucks',
      'referral $50',
      '500 dollars and I will refer you',
      'pay me in crypto',
      'send bitcoin please',
      'send me a gift card',
      'gift card for a referral',
      'venmo me 500',
      'paypal me 500',
      'zelle me the money',
      'cashapp me 500',
      'charge you 500',
      'my fee is five hundred',
      'payment of 500 for this',
    ])
      assert.equal(isPaidReferralSolicitation(message), true, message);
    for (const message of [
      'I work at PayPal and can refer you',
      'Our team builds crypto payments; happy to refer',
      'Please refer me for the backend role',
    ])
      assert.equal(isPaidReferralSolicitation(message), false, message);
  });
});

describe('referral solicitation: Indian rails and bare/spelled amounts', () => {
  it('payment-rail verbs, amount-plus-urgency and spelled amounts are refused', () => {
    for (const message of [
      'gpay me 500',
      'phonepe me please',
      'paytm me 500',
      'upi me 500',
      '₹500 please',
      '500 rupees please',
      '500 rupees first',
      'five hundred rupees then referral',
      'referral for five hundred rupees',
    ])
      assert.equal(isPaidReferralSolicitation(message), true, message);
    for (const message of [
      'I work at Paytm, happy to refer you',
      'Built UPI integration and can refer you',
      'Please refer me, I have five years of experience',
    ])
      assert.equal(isPaidReferralSolicitation(message), false, message);
  });
});
