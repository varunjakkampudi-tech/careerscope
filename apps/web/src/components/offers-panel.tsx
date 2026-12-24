'use client';

/**
 * Offer capture and comparison (11.14 / 15.08) with candidate-reported
 * decision tracking (9.11): annual figures exactly as read off the offer
 * letter, deterministic breakdowns from the API, a two-offer comparison
 * (cross-currency only with the candidate's own explicit dated exchange
 * rate, never a live rate), and a private decision status/deadline/note that
 * is never sent to an employer.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PREVIEW_MODE, apiJson, apiParsed } from '@/lib/api';
import {
  parseNegotiationGuidance,
  parseOffer,
  parseOfferComparison,
  parseOffers,
  type Offer,
} from '@/lib/api-schemas';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import { ErrorState, LoadingState, NoticeState } from './ui-states';
import cardStyles from './insights-admin.module.css';
import styles from './saved-searches-panel.module.css';

const fields = [
  ['baseSalary', 'offerBase'],
  ['variablePay', 'offerVariable'],
  ['joiningBonus', 'offerJoining'],
  ['employerPf', 'offerEmployerPf'],
  ['employeePf', 'offerEmployeePf'],
  ['estimatedAnnualTax', 'offerTax'],
] as const;

export default function OffersPanel() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [label, setLabel] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [guidanceFor, setGuidanceFor] = useState<string | null>(null);
  const [decisionStatus, setDecisionStatus] = useState('pending');
  const [decisionDeadline, setDecisionDeadline] = useState('');
  const [negotiationNote, setNegotiationNote] = useState('');
  const [fxRate, setFxRate] = useState('');
  const [fxDate, setFxDate] = useState('');
  const [fxSource, setFxSource] = useState('');
  const [fxApplied, setFxApplied] = useState<{
    pair: string;
    rate: string;
    date: string;
    source: string;
  } | null>(null);

  const list = useQuery({
    queryKey: ownerKey(owner, 'offers'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/offers', parseOffers, { signal }),
    retry: 1,
  });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'offers') });
  const money = (value: number, currency: string) =>
    new Intl.NumberFormat(locale === 'en' ? 'en-IN' : locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(value);

  const create = useMutation({
    mutationFn: () => {
      const components: Record<string, number> = {};
      for (const [field] of fields) {
        const raw = amounts[field]?.trim();
        if (raw) components[field] = Number(raw);
      }
      return apiParsed('/offers', parseOffer, {
        method: 'POST',
        body: JSON.stringify({
          label: label.trim(),
          currency: 'INR',
          components,
          decisionStatus,
          decisionDeadline: decisionDeadline || null,
          negotiationNote: negotiationNote.trim(),
        }),
      });
    },
    onSuccess: () => {
      setLabel('');
      setAmounts({});
      setDecisionStatus('pending');
      setDecisionDeadline('');
      setNegotiationNote('');
      setError('');
      refresh();
    },
    onError: () => setError(t('offerError')),
  });
  const updateDecision = useMutation({
    mutationFn: (offer: Offer) =>
      apiParsed(`/offers/${offer.id}`, parseOffer, {
        method: 'PATCH',
        body: JSON.stringify({ decisionStatus: offer.decisionStatus }),
      }),
    onSuccess: refresh,
    onError: () => setError(t('offerError')),
  });
  const remove = useMutation({
    mutationFn: (offer: Offer) => apiJson(`/offers/${offer.id}`, { method: 'DELETE' }),
    onSuccess: refresh,
    onError: () => setError(t('offerError')),
  });
  const selectedOffers = selected
    .map((id) => list.data?.items.find((offer) => offer.id === id))
    .filter((offer) => offer !== undefined);
  const crossCurrency =
    selectedOffers.length === 2 && selectedOffers[0]!.currency !== selectedOffers[1]!.currency;
  const pairKey = selected.join('-');
  const fxForPair = fxApplied && fxApplied.pair === pairKey ? fxApplied : null;
  const comparison = useQuery({
    queryKey: ownerKey(
      owner,
      `offers-compare-${pairKey}-${fxForPair ? `${fxForPair.rate}-${fxForPair.date}-${fxForPair.source}` : 'same'}`,
    ),
    enabled: !!owner && selected.length === 2 && (!crossCurrency || !!fxForPair),
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ a: selected[0]!, b: selected[1]! });
      if (fxForPair) {
        params.set('fxRate', fxForPair.rate);
        params.set('fxDate', fxForPair.date);
        params.set('fxSource', fxForPair.source);
      }
      return apiParsed(`/offers/compare?${params.toString()}`, parseOfferComparison, { signal });
    },
    retry: false,
  });

  const guidance = useQuery({
    queryKey: ownerKey(owner, `offer-negotiation-${guidanceFor ?? 'none'}`),
    enabled: !!owner && !!guidanceFor,
    queryFn: ({ signal }) =>
      apiParsed(`/offers/${guidanceFor}/negotiation`, parseNegotiationGuidance, { signal }),
    retry: false,
  });

  const toggleSelected = (id: string) =>
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current.slice(-1), id],
    );

  const decisionLabel = (status: Offer['decisionStatus']) =>
    t(
      status === 'negotiating'
        ? 'offerDecisionNegotiating'
        : status === 'accepted'
          ? 'offerDecisionAccepted'
          : status === 'declined'
            ? 'offerDecisionDeclined'
            : 'offerDecisionPending',
    );
  const deadlineLabel = (offer: Offer) =>
    offer.deadlineState === 'overdue'
      ? t('offerDeadlineOverdue')
      : offer.deadlineState === 'due-today'
        ? t('offerDeadlineDueToday')
        : offer.deadlineState === 'due-soon'
          ? t('offerDeadlineDueSoon')
          : null;

  return (
    <section className={cardStyles.card} aria-labelledby="offers-title">
      <h2 id="offers-title">{t('offersTitle')}</h2>
      <p className={cardStyles.muted}>{t('offersIntro')}</p>
      {list.isPending && <LoadingState variant="inline" message={t('offersTitle')} />}
      {list.error && (
        <ErrorState
          variant="inline"
          what={t('offerError')}
          detail={t('offerError')}
          action={
            <button type="button" onClick={() => void list.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {list.data && list.data.items.length === 0 && (
        <p className={cardStyles.muted}>{t('offerEmpty')}</p>
      )}
      {list.data && list.data.items.length > 0 && (
        <>
          <p className={cardStyles.muted}>{t('offerCompareHint')}</p>
          <ul className={cardStyles.list}>
            {list.data.items.map((offer) => (
              <li key={offer.id} className={cardStyles.row}>
                <span className={styles.itemText}>
                  <strong>{offer.label}</strong>
                  <span className={cardStyles.muted}>
                    {t('offerTotalCtc')}: {money(offer.breakdown.totalCtc, offer.currency)} ·{' '}
                    {t('offerMonthlyInHand')}:{' '}
                    {money(offer.breakdown.estimatedMonthlyInHand, offer.currency)}
                  </span>
                  <span className={cardStyles.muted}>
                    {t('offerDecision')}: {decisionLabel(offer.decisionStatus)}
                    {offer.decisionDeadline &&
                      ` · ${t('offerDeadlineOn')} ${offer.decisionDeadline}`}
                    {deadlineLabel(offer) && ` · ${deadlineLabel(offer)}`}
                  </span>
                  {offer.negotiationNote && (
                    <span className={cardStyles.muted}>{offer.negotiationNote}</span>
                  )}
                </span>
                <span className={cardStyles.actions}>
                  <label>
                    {t('offerDecision')}
                    <select
                      value={offer.decisionStatus}
                      disabled={PREVIEW_MODE || updateDecision.isPending}
                      onChange={(event) =>
                        updateDecision.mutate({
                          ...offer,
                          decisionStatus: event.target.value as Offer['decisionStatus'],
                        })
                      }
                    >
                      <option value="pending">{t('offerDecisionPending')}</option>
                      <option value="negotiating">{t('offerDecisionNegotiating')}</option>
                      <option value="accepted">{t('offerDecisionAccepted')}</option>
                      <option value="declined">{t('offerDecisionDeclined')}</option>
                    </select>
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.includes(offer.id)}
                      onChange={() => toggleSelected(offer.id)}
                    />{' '}
                    {t('offerCompare')}
                  </label>
                  <button
                    type="button"
                    aria-expanded={guidanceFor === offer.id}
                    onClick={() =>
                      setGuidanceFor((current) => (current === offer.id ? null : offer.id))
                    }
                  >
                    {t('offerNegotiation')}
                  </button>
                  <button
                    type="button"
                    disabled={PREVIEW_MODE || remove.isPending}
                    onClick={() => remove.mutate(offer)}
                  >
                    {t('offerDelete')}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {selected.length === 2 && crossCurrency && (
        <form
          className={styles.form}
          onSubmit={(event) => {
            event.preventDefault();
            if (fxRate.trim() && fxDate && fxSource.trim())
              setFxApplied({
                pair: pairKey,
                rate: fxRate.trim(),
                date: fxDate,
                source: fxSource.trim(),
              });
          }}
        >
          <h3>{t('offerFxTitle')}</h3>
          <p className={cardStyles.muted}>{t('offerFxIntro')}</p>
          <label>
            {t('offerFxRate')}
            <input
              type="number"
              min={0}
              step="any"
              required
              value={fxRate}
              onChange={(event) => setFxRate(event.target.value)}
            />
          </label>
          <label>
            {t('offerFxDate')}
            <input
              type="date"
              required
              value={fxDate}
              onChange={(event) => setFxDate(event.target.value)}
            />
          </label>
          <label>
            {t('offerFxSource')}
            <input
              required
              maxLength={80}
              value={fxSource}
              onChange={(event) => setFxSource(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className={cardStyles.primary}
            disabled={PREVIEW_MODE || !fxRate.trim() || !fxDate || !fxSource.trim()}
          >
            {t('offerFxApply')}
          </button>
        </form>
      )}
      {selected.length === 2 && comparison.error && (
        <NoticeState tone="alert" className={styles.error}>
          {t('offerCompareError')}
        </NoticeState>
      )}
      {comparison.data && (
        <>
          <p aria-live="polite">
            {comparison.data.b.label} − {comparison.data.a.label}: {t('offerTotalCtc')}{' '}
            {money(comparison.data.comparison.ctcDelta, comparison.data.a.currency)} ·{' '}
            {t('offerMonthlyInHand')}{' '}
            {money(comparison.data.comparison.monthlyInHandDelta, comparison.data.a.currency)}
          </p>
          {comparison.data.conversion && (
            <p className={cardStyles.muted}>
              {t('offerFxNote')
                .replace('{from}', comparison.data.conversion.fromCurrency)
                .replace('{to}', comparison.data.conversion.toCurrency)
                .replace('{rate}', String(comparison.data.conversion.rate))
                .replace('{date}', comparison.data.conversion.date)
                .replace('{source}', comparison.data.conversion.source)}
            </p>
          )}
        </>
      )}
      {guidanceFor && guidance.isError && (
        <ErrorState
          variant="inline"
          what={t('offerGuidanceError')}
          detail={t('offerGuidanceError')}
          action={
            <button type="button" onClick={() => void guidance.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {guidanceFor && guidance.data && (
        <div aria-live="polite">
          <h3>{t('offerNegotiation')}</h3>
          <p className={cardStyles.muted}>{t('offerNegotiationIntro')}</p>
          <ul className={cardStyles.list}>
            {[
              ...guidance.data.guidance.observations,
              ...guidance.data.guidance.levers,
              ...guidance.data.guidance.talkingPoints,
              ...guidance.data.guidance.cautions,
            ].map((line) => (
              <li key={line} className={cardStyles.row} lang="en">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault();
          if (!PREVIEW_MODE && label.trim() && amounts.baseSalary?.trim()) create.mutate();
        }}
      >
        <label>
          {t('offerLabel')}
          <input
            value={label}
            maxLength={120}
            required
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        {fields.map(([field, key]) => (
          <label key={field}>
            {t(key)}
            <input
              type="number"
              min={0}
              step="any"
              required={field === 'baseSalary'}
              value={amounts[field] ?? ''}
              onChange={(event) =>
                setAmounts((current) => ({ ...current, [field]: event.target.value }))
              }
            />
          </label>
        ))}
        <label>
          {t('offerDecision')}
          <select
            value={decisionStatus}
            onChange={(event) => setDecisionStatus(event.target.value)}
          >
            <option value="pending">{t('offerDecisionPending')}</option>
            <option value="negotiating">{t('offerDecisionNegotiating')}</option>
            <option value="accepted">{t('offerDecisionAccepted')}</option>
            <option value="declined">{t('offerDecisionDeclined')}</option>
          </select>
        </label>
        <label>
          {t('offerDeadline')}
          <input
            type="date"
            value={decisionDeadline}
            onChange={(event) => setDecisionDeadline(event.target.value)}
          />
        </label>
        <label>
          {t('offerNegotiationNote')}
          <input
            value={negotiationNote}
            maxLength={1000}
            onChange={(event) => setNegotiationNote(event.target.value)}
          />
        </label>
        <button
          type="submit"
          className={cardStyles.primary}
          disabled={
            PREVIEW_MODE || create.isPending || !label.trim() || !amounts.baseSalary?.trim()
          }
        >
          {t('offerAdd')}
        </button>
      </form>
      {error && (
        <NoticeState tone="alert" className={styles.error}>
          {error}
        </NoticeState>
      )}
    </section>
  );
}
