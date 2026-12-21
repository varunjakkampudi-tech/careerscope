'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ApiError, apiJson } from '../lib/api';
import {
  localizedAuthErrorMessage,
  localizedText,
  localizedValue,
  useInterfaceLocale,
} from '../lib/locale';
import { recoveryResendAt, recoveryResendSecondsRemaining } from '../lib/recovery-resend';
import { NoticeState } from './ui-states';

/**
 * Signs in with the confirmed recovery address when the sign-in email is lost (2.17). The request
 * reply is the same whether or not a code was sent, so this form cannot reveal whether an account
 * or recovery address exists. After a request, the code can be resent in place once the same
 * 60-second cooldown the API applies has passed, or a different address can be entered without
 * leaving the form (2.12); both keep the generic response.
 */
export default function RecoverySignIn({
  onAuthenticated,
  onBack,
}: {
  onAuthenticated: () => Promise<void> | void;
  onBack: () => void;
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1], value?: string | number) =>
    value === undefined ? localizedText(locale, key) : localizedValue(locale, key, value);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(0);
  const resendSeconds = recoveryResendSecondsRemaining(resendAt, now);

  useEffect(() => {
    if (!sent || resendSeconds <= 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [sent, resendSeconds]);

  async function request(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await apiJson('/recovery/request', {
        method: 'POST',
        body: JSON.stringify({ email, locale }),
      });
      const requestedAt = Date.now();
      setNow(requestedAt);
      setResendAt(recoveryResendAt(requestedAt));
      setCode('');
      setSent(true);
      setMessage(t('recoveryRequestNote'));
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? localizedAuthErrorMessage(locale, failure.status)
          : t('apiErrorDefault'),
      );
    } finally {
      setPending(false);
    }
  }

  function useDifferentEmail() {
    if (pending) return;
    setSent(false);
    setCode('');
    setMessage('');
    setError('');
    setResendAt(0);
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      await apiJson('/recovery/verify', {
        method: 'POST',
        body: JSON.stringify({ email, code }),
      });
      setCode('');
      await onAuthenticated();
    } catch (failure) {
      setError(
        failure instanceof ApiError
          ? localizedAuthErrorMessage(locale, failure.status)
          : t('couldNotVerifyCode'),
      );
      setCode('');
    } finally {
      setPending(false);
    }
  }

  return (
    <section aria-labelledby="recovery-sign-in-heading" lang={locale}>
      <h2 id="recovery-sign-in-heading">{t('recoveryFindTitle')}</h2>
      <p>{t('recoveryFindIntro')}</p>
      {!sent ? (
        <form onSubmit={request}>
          <label>
            {t('recoveryAddressLabel')}
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <button className="primary" type="submit" disabled={pending}>
            {pending ? t('sending') : t('recoverySignInButton')}
          </button>
        </form>
      ) : (
        <form onSubmit={verify}>
          <label>
            {t('recoveryCodeLabel')}
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              required
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
            />
          </label>
          <button className="primary" type="submit" disabled={pending || code.length !== 6}>
            {pending ? t('verifying') : t('recoveryVerify')}
          </button>
          <button
            type="button"
            onClick={() => void request()}
            disabled={pending || resendSeconds > 0}
          >
            {resendSeconds > 0 ? t('resendCodeIn', resendSeconds) : t('resendCode')}
          </button>
          <button type="button" onClick={useDifferentEmail} disabled={pending}>
            {t('useDifferentEmail')}
          </button>
        </form>
      )}
      {message && <NoticeState tone="status" message={message} />}
      {error && <NoticeState tone="alert" message={error} />}
      <button type="button" onClick={onBack}>
        {t('recoveryBack')}
      </button>
    </section>
  );
}
