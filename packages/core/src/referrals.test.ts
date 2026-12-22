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
    assert.equal(normalizeCompanyDomain('https://example.com/path'), null);
    assert.equal(normalizeCompanyDomain('person@example.com'), null);
    assert.equal(normalizeCompanyDomain('example'), null);
    assert.equal(normalizeCompanyDomain('-bad.example'), null);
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
