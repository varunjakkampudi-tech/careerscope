'use client';

/**
 * Skill gaps and the candidate-owned skill study plan (15.11), shared by
 * the Skills route and Career insights so both screens read and write the
 * same records through the same code. Descriptive only: gaps come from
 * match evidence on the candidate's own saved jobs, and the plan is the
 * candidate's own list — no courses or learning material are added.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { apiJson, apiParsed } from '@/lib/api';
import {
  parseSkillStudyPlan,
  parseSkillStudyPlans,
  type Insights,
  type SkillStudyPlan,
} from '@/lib/api-schemas';
import { localizedText, localizedValue, useInterfaceLocale } from '@/lib/locale';
import { ownerKey, useOwner } from '@/lib/session';
import { ErrorState, LoadingState, NoticeState } from './ui-states';
import styles from './insights-admin.module.css';

/** Study-plan query and mutations, shared by every screen that shows the plan. */
export function useSkillStudyPlan() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [planError, setPlanError] = useState('');
  const plan = useQuery({
    queryKey: ownerKey(owner, 'skill-study-plans'),
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/skill-study-plans', parseSkillStudyPlans, { signal }),
    retry: 1,
  });
  const refreshPlan = () =>
    void queryClient.invalidateQueries({ queryKey: ownerKey(owner, 'skill-study-plans') });
  const planFailed = () => setPlanError(t('studyPlanError'));
  const addToPlan = useMutation({
    mutationFn: (skill: string) =>
      apiParsed('/skill-study-plans', parseSkillStudyPlan, {
        method: 'POST',
        body: JSON.stringify({ skill }),
      }),
    onSuccess: () => {
      setPlanError('');
      refreshPlan();
    },
    onError: planFailed,
  });
  const updatePlan = useMutation({
    mutationFn: (input: { id: string; patch: Record<string, string | null> }) =>
      apiParsed(`/skill-study-plans/${input.id}`, parseSkillStudyPlan, {
        method: 'PATCH',
        body: JSON.stringify(input.patch),
      }),
    onSuccess: () => {
      setPlanError('');
      refreshPlan();
    },
    onError: planFailed,
  });
  const removeFromPlan = useMutation({
    mutationFn: (entry: SkillStudyPlan) =>
      apiJson(`/skill-study-plans/${entry.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setPlanError('');
      refreshPlan();
    },
    onError: planFailed,
  });
  const plannedSkills = new Set(
    (plan.data?.items ?? []).map((entry) => entry.skill.trim().toLowerCase()),
  );
  return { plan, addToPlan, updatePlan, removeFromPlan, planError, plannedSkills };
}

export type SkillStudyPlanState = ReturnType<typeof useSkillStudyPlan>;

/** Missing-skill list with add-to-plan, exactly as match evidence recorded it. */
export function SkillGapList({
  gaps,
  studyPlan,
}: {
  gaps: Insights['skillGaps'];
  studyPlan: SkillStudyPlanState;
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  if (gaps.length === 0) return <p className={styles.muted}>{t('insightsSkillGapsEmpty')}</p>;
  return (
    <ul className={styles.list}>
      {gaps.map((gap) => (
        <li key={gap.skill}>
          <div className={styles.row}>
            <strong>{gap.skill}</strong>
            <span className={styles.muted}>
              {localizedValue(locale, 'insightsSkillShare', `${Math.round(gap.share * 100)}%`)}
            </span>
          </div>
          <div className={styles.bar} aria-hidden="true">
            <span style={{ width: `${Math.min(100, Math.round(gap.share * 100))}%` }} />
          </div>
          <div className={styles.actions}>
            {studyPlan.plannedSkills.has(gap.skill.trim().toLowerCase()) ? (
              <span className={styles.badge}>{t('studyPlanAdded')}</span>
            ) : (
              <button
                type="button"
                disabled={studyPlan.addToPlan.isPending}
                onClick={() => studyPlan.addToPlan.mutate(gap.skill)}
              >
                <Plus size={16} aria-hidden="true" /> {t('studyPlanAdd')}
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The candidate's own study plan: status, target date, note, add and remove. */
export function SkillStudyPlanSection({
  headingId,
  studyPlan,
}: {
  headingId: string;
  studyPlan: SkillStudyPlanState;
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [newSkill, setNewSkill] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const { plan, addToPlan, updatePlan, removeFromPlan, planError } = studyPlan;
  const statusLabel = (status: SkillStudyPlan['status']) =>
    t(
      status === 'learning'
        ? 'studyPlanStatusLearning'
        : status === 'done'
          ? 'studyPlanStatusDone'
          : 'studyPlanStatusPlanned',
    );
  return (
    <section className={styles.card} aria-labelledby={headingId}>
      <h2 id={headingId}>{t('studyPlanTitle')}</h2>
      <p className={styles.muted}>{t('studyPlanIntro')}</p>
      {plan.isPending && <LoadingState variant="inline" message={t('studyPlanTitle')} />}
      {plan.error && (
        <ErrorState
          variant="inline"
          what={t('studyPlanLoadError')}
          detail={t('studyPlanLoadError')}
          action={
            <button type="button" onClick={() => void plan.refetch()}>
              {t('retry')}
            </button>
          }
        />
      )}
      {planError && (
        <NoticeState tone="alert" className={styles.error}>
          {planError}
        </NoticeState>
      )}
      {plan.data && plan.data.items.length === 0 && (
        <p className={styles.muted}>{t('studyPlanEmpty')}</p>
      )}
      {plan.data && plan.data.items.length > 0 && (
        <ul className={styles.list}>
          {plan.data.items.map((entry) => {
            const noteValue = noteDrafts[entry.id] ?? entry.note ?? '';
            return (
              <li key={entry.id}>
                <div className={styles.row}>
                  <strong>{entry.skill}</strong>
                  <span className={styles.badge}>{statusLabel(entry.status)}</span>
                </div>
                <div className={styles.grid}>
                  <label className={styles.field}>
                    <span>{localizedValue(locale, 'studyPlanStatusFor', entry.skill)}</span>
                    <select
                      aria-label={localizedValue(locale, 'studyPlanStatusFor', entry.skill)}
                      value={entry.status}
                      disabled={updatePlan.isPending}
                      onChange={(event) =>
                        updatePlan.mutate({
                          id: entry.id,
                          patch: { status: event.target.value },
                        })
                      }
                    >
                      {(['planned', 'learning', 'done'] as const).map((status) => (
                        <option key={status} value={status}>
                          {statusLabel(status)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.field}>
                    <span>{t('studyPlanTargetDate')}</span>
                    <input
                      type="date"
                      aria-label={localizedValue(locale, 'studyPlanTargetDateFor', entry.skill)}
                      value={entry.targetDate ?? ''}
                      disabled={updatePlan.isPending}
                      onChange={(event) =>
                        updatePlan.mutate({
                          id: entry.id,
                          patch: { targetDate: event.target.value || null },
                        })
                      }
                    />
                  </label>
                  <label className={styles.field}>
                    <span>{t('studyPlanNote')}</span>
                    <input
                      type="text"
                      maxLength={1000}
                      aria-label={localizedValue(locale, 'studyPlanNoteFor', entry.skill)}
                      placeholder={t('studyPlanNotePlaceholder')}
                      value={noteValue}
                      onChange={(event) =>
                        setNoteDrafts((drafts) => ({ ...drafts, [entry.id]: event.target.value }))
                      }
                    />
                  </label>
                </div>
                <div className={styles.actions}>
                  <button
                    type="button"
                    disabled={updatePlan.isPending || noteValue === (entry.note ?? '')}
                    onClick={() =>
                      updatePlan.mutate({
                        id: entry.id,
                        patch: { note: noteValue.trim() || null },
                      })
                    }
                  >
                    {t('studyPlanSaveNote')}
                  </button>
                  <button
                    type="button"
                    aria-label={localizedValue(locale, 'studyPlanDeleteFor', entry.skill)}
                    disabled={removeFromPlan.isPending}
                    onClick={() => removeFromPlan.mutate(entry)}
                  >
                    <Trash2 size={16} aria-hidden="true" /> {t('studyPlanDelete')}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className={styles.grid}>
        <label className={styles.field}>
          <span>{t('studyPlanSkillPlaceholder')}</span>
          <input
            type="text"
            maxLength={80}
            aria-label={t('studyPlanSkillPlaceholder')}
            placeholder={t('studyPlanSkillPlaceholder')}
            value={newSkill}
            onChange={(event) => setNewSkill(event.target.value)}
          />
        </label>
      </div>
      <div className={styles.actions}>
        <button
          type="button"
          className={styles.primary}
          disabled={addToPlan.isPending || newSkill.trim().length === 0}
          onClick={() => addToPlan.mutate(newSkill.trim(), { onSuccess: () => setNewSkill('') })}
        >
          <Plus size={16} aria-hidden="true" /> {t('studyPlanAdd')}
        </button>
      </div>
    </section>
  );
}
