import '../lib/zod-config';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ImagePlus, LoaderCircle, RefreshCw, Save, Trash2 } from 'lucide-react';
import {
  INDUSTRIES,
  type ApplicationDetails,
  type Industry,
  type ResumeImportField,
  type WritableProfile,
} from '@careerscope/shared';
import { apiJson, apiParsed, offersDiscardAndReload } from '../lib/api';
import { parseProfileResponse, type ProfileResponse } from '../lib/api-schemas';
import {
  localizedErrorDetail,
  localizedText,
  localizedValue,
  localizedValues,
  useInterfaceLocale,
  type InterfaceMessage,
} from '../lib/locale';
import { PROFILE_PHOTO_UPDATED_EVENT } from '../lib/profile-photo';
import { useOwner, ownerKey } from '../lib/session';
import styles from './profile-editor.module.css';
import ProfilePrivacyClaims from './profile-privacy-claims';
import ResumePanel, { type ResumeProposal } from './resume-panel';
import ResumeProposalReview, { type AcceptedResumeProposal } from './resume-proposal-review';
import { ErrorState, LoadingState, NoticeState } from './ui-states';

const maximumProfilePhotoUploadBytes = 5 * 1024 * 1024;
const profilePhotoTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

const employmentOptions = [
  ['fulltime', 'employment_fulltime'],
  ['parttime', 'employment_parttime'],
  ['contract', 'employment_contract'],
  ['internship', 'employment_internship'],
  ['temporary', 'employment_temporary'],
] as const satisfies ReadonlyArray<readonly [string, InterfaceMessage]>;
const careerSegments = [
  ['student', 'profileSegmentStudent'],
  ['fresher', 'profileSegmentFresher'],
  ['experienced', 'profileSegmentExperienced'],
] as const satisfies ReadonlyArray<readonly [string, InterfaceMessage]>;

const onboardingSteps = [
  { title: 'profileStepContact', description: 'profileStepContactDescription' },
  { title: 'profileStepBackground', description: 'profileStepBackgroundDescription' },
  { title: 'profileStepPreferences', description: 'profileStepPreferencesDescription' },
  { title: 'profileStepApplication', description: 'profileStepApplicationDescription' },
  { title: 'profileStepAccessibility', description: 'profileStepAccessibilityDescription' },
] as const satisfies ReadonlyArray<{
  title: InterfaceMessage;
  description: InterfaceMessage;
}>;

function ProfileForm({
  record,
  proposal,
  csrf,
  resumeId,
  resumeImportFields,
  onSaved,
  onDirty,
  onReload,
}: {
  record: ProfileResponse;
  proposal?: AcceptedResumeProposal;
  csrf: string;
  resumeId: string | null;
  resumeImportFields: ResumeImportField[];
  onSaved: (record: ProfileResponse) => void;
  onDirty: () => void;
  onReload: () => void;
}) {
  const locale = useInterfaceLocale();
  const guided = record.profile === null;
  const [step, setStep] = useState(0);
  const [careerSegment, setCareerSegment] = useState(record.profile?.candidate.segment ?? '');
  const formElement = useRef<HTMLFormElement | null>(null);
  const stepSections = useRef<Array<HTMLFieldSetElement | null>>([]);
  const invalidFieldToFocus = useRef<
    HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null
  >(null);
  const [photoMessage, setPhotoMessage] = useState('');
  const [photoValidationError, setPhotoValidationError] = useState('');

  const save = useMutation({
    mutationFn: (profile: WritableProfile) =>
      apiParsed('/profile', parseProfileResponse, {
        method: 'PUT',
        headers: { 'x-csrf-token': csrf },
        body: JSON.stringify({ revision: record.revision, profile }),
      }),
    onSuccess: onSaved,
  });
  const photoUpload = useMutation({
    mutationFn: (file: File) =>
      apiJson('/profile/photo', {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      }),
    onSuccess: () => {
      setPhotoMessage(localizedText(locale, 'profilePictureSaved'));
      window.dispatchEvent(new Event(PROFILE_PHOTO_UPDATED_EVENT));
    },
  });
  const photoDelete = useMutation({
    mutationFn: () => apiJson('/profile/photo', { method: 'DELETE' }),
    onSuccess: () => {
      setPhotoMessage(localizedText(locale, 'profilePictureRemoved'));
      window.dispatchEvent(new Event(PROFILE_PHOTO_UPDATED_EVENT));
    },
  });
  const candidate = {
    ...record.profile?.candidate,
    ...(proposal
      ? Object.fromEntries(
          (
            ['fullName', 'email', 'phone', 'location', 'linkedin', 'github', 'portfolio'] as const
          ).flatMap((field) => {
            const value = proposal[field];
            return Object.hasOwn(proposal, field) && typeof value === 'string'
              ? [[field, value]]
              : [];
          }),
        )
      : {}),
    ...(proposal?.education !== undefined ? { education: proposal.education } : {}),
    ...(proposal?.experience !== undefined ? { experience: proposal.experience } : {}),
  };
  const preferences = {
    ...record.profile?.preferences,
    ...(proposal?.techStack !== undefined ? { techStack: proposal.techStack } : {}),
    ...(proposal?.titles !== undefined ? { titles: proposal.titles } : {}),
  };
  const application = {
    ...record.profile?.application,
    ...(proposal?.yearsOfExperience !== undefined
      ? { yearsOfExperience: proposal.yearsOfExperience }
      : {}),
  };
  const [availabilityStatus, setAvailabilityStatus] = useState<
    ApplicationDetails['availabilityStatus']
  >(
    application.availabilityStatus ??
      ((application.noticePeriodDays ?? 0) === 0 ? 'immediate' : 'notice_period'),
  );

  function invalidFieldInSection(section: HTMLFieldSetElement | null, index: number) {
    if (!section) return null;
    const controls = Array.from(
      section.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
        'input, select, textarea',
      ),
    );
    if (index === 2) {
      const employment = controls.filter(
        (control) => control instanceof HTMLInputElement && control.name.startsWith('employment:'),
      ) as HTMLInputElement[];
      if (employment.length && !employment.some((control) => control.checked)) {
        employment[0]!.setCustomValidity(localizedText(locale, 'profileSelectEmploymentType'));
        return employment[0]!;
      }
    }
    return controls.find((control) => control.willValidate && !control.checkValidity()) ?? null;
  }

  useEffect(() => {
    const invalid = invalidFieldToFocus.current;
    if (!invalid) return;
    invalidFieldToFocus.current = null;
    requestAnimationFrame(() => {
      invalid.focus();
      invalid.reportValidity();
    });
  }, [step]);

  function moveToStep(nextStep: number, form: HTMLFormElement) {
    if (nextStep > step) {
      const invalid = invalidFieldInSection(stepSections.current[step] ?? null, step);
      if (invalid) {
        invalid.reportValidity();
        return;
      }
    }
    if (nextStep !== step) setStep(nextStep);
    form.querySelector('[aria-live="polite"]')?.scrollIntoView({ block: 'nearest' });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (guided) {
      for (let index = 0; index < onboardingSteps.length; index += 1) {
        const invalid = invalidFieldInSection(stepSections.current[index] ?? null, index);
        if (invalid) {
          invalidFieldToFocus.current = invalid;
          setStep(index);
          if (index === step) {
            invalidFieldToFocus.current = null;
            invalid.focus();
            invalid.reportValidity();
          }
          return;
        }
      }
    }
    const data = new FormData(form);
    const text = (name: string) => String(data.get(name) ?? '').trim();
    const normalizeTextareaValue = (value: string) => value.replace(/\r\n?/g, '\n');
    const defaultLists = {
      titles: preferences.titles,
      techStack: preferences.techStack,
      locations: preferences.locations,
      excludeKeywords: preferences.excludeKeywords,
      excludeCompanies: preferences.excludeCompanies,
    };
    const list = (name: keyof typeof defaultLists) => {
      const original = defaultLists[name];
      const raw = normalizeTextareaValue(String(data.get(name) ?? ''));
      // Re-use saved/imported entries if the control was not edited. A literal
      // comma in an existing entry is not an invitation to split that entry.
      if (original && raw === normalizeTextareaValue(original.join('\n'))) return original;
      return [
        ...new Set(
          raw
            .split(/[\n,]/)
            .map((value) => value.trim())
            .filter(Boolean),
        ),
      ];
    };
    const defaultLineLists = {
      education: candidate.education,
      experience: candidate.experience,
      projects: candidate.projects,
    };
    const lines = (name: keyof typeof defaultLineLists) => {
      const original = defaultLineLists[name];
      const raw = normalizeTextareaValue(String(data.get(name) ?? ''));
      if (original && raw === normalizeTextareaValue(original.join('\n'))) return original;
      return [
        ...new Set(
          raw
            .split('\n')
            .map((value) => value.trim())
            .filter(Boolean),
        ),
      ];
    };
    const listLimits = {
      titles: 25,
      techStack: 120,
      locations: 25,
      excludeKeywords: 60,
      excludeCompanies: 200,
    };
    for (const name of Object.keys(listLimits) as Array<keyof typeof listLimits>) {
      const limit = listLimits[name];
      if (list(name).length > limit) {
        const field = form.elements.namedItem(name) as HTMLTextAreaElement;
        field.setCustomValidity(localizedValue(locale, 'profileMaxValues', limit));
        field.reportValidity();
        return;
      }
    }
    for (const name of ['education', 'experience', 'projects'] as const) {
      const entries = lines(name);
      const field = form.elements.namedItem(name) as HTMLTextAreaElement;
      if (entries.length > 20) {
        field.setCustomValidity(localizedText(locale, 'profileMaxEntries'));
        field.reportValidity();
        return;
      }
      if (entries.some((entry) => entry.length > 200)) {
        field.setCustomValidity(localizedText(locale, 'profileEntryTooLong'));
        field.reportValidity();
        return;
      }
    }
    const employmentTypes = employmentOptions
      .map(([value]) => value)
      .filter((value) => data.has(`employment:${value}`));
    const preferredIndustries = INDUSTRIES.filter((value) =>
      data.has(`industry:${value}`),
    ) as Industry[];
    const segment = careerSegments.find(([value]) => value === text('segment'))?.[0];
    const graduationYear = text('graduationYear');
    if (!employmentTypes.length) {
      const field = form.elements.namedItem('employment:fulltime') as HTMLInputElement;
      field.setCustomValidity(localizedText(locale, 'profileSelectEmploymentType'));
      field.reportValidity();
      return;
    }
    const salaryCurrency = text('minSalaryCurrency').trim();
    if (text('minSalary') && salaryCurrency && !/^[A-Za-z]{3}$/.test(salaryCurrency)) {
      const field = form.elements.namedItem('minSalaryCurrency') as HTMLInputElement;
      field.setCustomValidity(localizedText(locale, 'profileCurrencyCodeInvalid'));
      field.reportValidity();
      return;
    }
    save.mutate({
      candidate: {
        fullName: text('fullName'),
        email: text('email'),
        phone: text('phone'),
        location: text('location'),
        ...(segment ? { segment } : {}),
        education: lines('education'),
        experience: lines('experience'),
        ...(graduationYear ? { graduationYear: Number(graduationYear) } : {}),
        projects: lines('projects'),
        linkedin: text('linkedin'),
        github: text('github'),
        portfolio: text('portfolio'),
      },
      preferences: {
        titles: list('titles'),
        techStack: list('techStack'),
        locations: list('locations'),
        remoteOnly: data.has('remoteOnly'),
        minSalary: text('minSalary') ? Number(text('minSalary')) : null,
        minSalaryCurrency: text('minSalary')
          ? text('minSalaryCurrency').trim().toUpperCase() || null
          : null,
        employmentTypes,
        excludeKeywords: list('excludeKeywords'),
        excludeCompanies: list('excludeCompanies'),
        preferredIndustries,
      },
      application: {
        currentCtc: text('currentCtc'),
        expectedCtc: text('expectedCtc'),
        availabilityStatus,
        noticePeriodDays:
          availabilityStatus === 'notice_period' ? Number(text('noticePeriodDays')) : 0,
        preferredContactMethod: text(
          'preferredContactMethod',
        ) as ApplicationDetails['preferredContactMethod'],
        yearsOfExperience: text('yearsOfExperience').trim()
          ? Number(text('yearsOfExperience'))
          : null,
        willingToRelocate: data.has('willingToRelocate'),
      },
      accessibility: {
        reducedMotion: data.has('reducedMotion'),
      },
      // Managed by their own endpoints; echoed here for the profile shape.
      // The server preserves the stored values on update regardless.
      verificationClaims: record.profile?.verificationClaims ?? [],
      privacy: record.profile?.privacy ?? { visibility: 'private' },
      resumeId,
      resumeImportFields,
    });
  }
  return (
    <form
      ref={formElement}
      className={`${styles.scope} profile-form`}
      lang={locale}
      noValidate={guided}
      onSubmit={submit}
      onChange={(event) => {
        onDirty();
        const target = event.target;
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
          target.setCustomValidity('');
        const employment = event.currentTarget.elements.namedItem('employment:fulltime');
        if (employment instanceof HTMLInputElement) employment.setCustomValidity('');
      }}
    >
      {guided && (
        <div className={styles.onboarding}>
          <nav aria-label={localizedText(locale, 'profileSetupProgress')}>
            <ol className={styles.progressList}>
              {onboardingSteps.map(({ title }, index) => (
                <li key={title}>
                  {index < step ? (
                    <button
                      type="button"
                      onClick={() => formElement.current && moveToStep(index, formElement.current)}
                    >
                      <span className={styles.stepNumber}>{index + 1}</span>
                      <span className={styles.stepLabel}>{localizedText(locale, title)}</span>
                    </button>
                  ) : (
                    <span aria-current={index === step ? 'step' : undefined}>
                      <span className={styles.stepNumber}>{index + 1}</span>
                      <span className={styles.stepLabel}>{localizedText(locale, title)}</span>
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </nav>
          <NoticeState className={styles.stepStatus} tone="status" ariaLive="polite">
            {localizedValues(locale, 'profileStepStatus', [
              step + 1,
              onboardingSteps.length,
              localizedText(locale, onboardingSteps[step]!.title),
            ])}
          </NoticeState>
          <p className={styles.saveNotice}>{localizedText(locale, 'profileSaveTogetherNotice')}</p>
        </div>
      )}
      <fieldset
        ref={(element) => {
          stepSections.current[0] = element;
        }}
        hidden={guided && step !== 0}
        disabled={save.isPending}
      >
        <legend>{localizedText(locale, 'profileStepContact')}</legend>
        <div className="field-grid">
          <label>
            {localizedText(locale, 'resumeReviewField_fullName')}
            <input
              name="fullName"
              autoComplete="name"
              required
              maxLength={120}
              defaultValue={candidate?.fullName ?? ''}
            />
          </label>
          <label>
            {localizedText(locale, 'resumeReviewField_email')}
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              defaultValue={candidate?.email ?? ''}
            />
          </label>
          <label>
            {localizedText(locale, 'resumeReviewField_phone')}
            <input
              name="phone"
              type="tel"
              autoComplete="tel"
              maxLength={40}
              defaultValue={candidate?.phone ?? ''}
            />
          </label>
          <label>
            {localizedText(locale, 'resumeReviewField_location')}
            <input
              name="location"
              autoComplete="address-level2"
              required
              maxLength={120}
              defaultValue={candidate?.location ?? ''}
            />
          </label>
        </div>
        <section className={styles.photoField} aria-labelledby="profile-photo-heading">
          <h3 id="profile-photo-heading">{localizedText(locale, 'profilePicture')}</h3>
          <p id="profile-photo-help">{localizedText(locale, 'profilePictureHelp')}</p>
          <div className={styles.photoActions}>
            <label className="button-secondary">
              <ImagePlus size={16} aria-hidden="true" />
              {photoUpload.isPending
                ? localizedText(locale, 'profileUploading')
                : localizedText(locale, 'profileUploadPicture')}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-label={localizedText(locale, 'profileUploadPicture')}
                aria-describedby="profile-photo-help"
                disabled={photoUpload.isPending || photoDelete.isPending}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) {
                    setPhotoMessage('');
                    setPhotoValidationError('');
                    photoDelete.reset();
                    photoUpload.reset();
                    if (!profilePhotoTypes.has(file.type)) {
                      setPhotoValidationError(localizedText(locale, 'profilePhotoTypeError'));
                      return;
                    }
                    if (file.size > maximumProfilePhotoUploadBytes) {
                      setPhotoValidationError(localizedText(locale, 'profilePhotoSizeError'));
                      return;
                    }
                    photoUpload.mutate(file);
                  }
                }}
              />
            </label>
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setPhotoMessage('');
                setPhotoValidationError('');
                photoUpload.reset();
                photoDelete.mutate();
              }}
              disabled={photoUpload.isPending || photoDelete.isPending}
            >
              <Trash2 size={16} aria-hidden="true" />
              {photoDelete.isPending
                ? localizedText(locale, 'profileRemoving')
                : localizedText(locale, 'profileRemovePicture')}
            </button>
          </div>
          {(photoValidationError || photoUpload.error || photoDelete.error) && (
            <NoticeState tone="alert" className={styles.photoError}>
              {photoValidationError ||
                ((photoUpload.error ?? photoDelete.error)
                  ? localizedErrorDetail(locale, (photoUpload.error ?? photoDelete.error)!)
                  : undefined) ||
                localizedText(locale, 'profilePhotoUpdateError')}
            </NoticeState>
          )}
          {photoMessage && (
            <NoticeState tone="status" className={styles.photoStatus}>
              {photoMessage}
            </NoticeState>
          )}
        </section>
      </fieldset>
      <fieldset
        ref={(element) => {
          stepSections.current[1] = element;
        }}
        hidden={guided && step !== 1}
        disabled={save.isPending}
      >
        <legend>{localizedText(locale, 'profileStepBackground')}</legend>
        {guided && (
          <p className={styles.stepDescription}>
            {localizedText(locale, onboardingSteps[1].description)}
          </p>
        )}
        <div className="field-grid">
          <label>
            {localizedText(locale, 'profileCareerStage')}
            <select
              name="segment"
              defaultValue={candidate?.segment ?? ''}
              onChange={(event) => setCareerSegment(event.currentTarget.value)}
            >
              <option value="">{localizedText(locale, 'profileChooseStage')}</option>
              {careerSegments.map(([value, label]) => (
                <option key={value} value={value}>
                  {localizedText(locale, label)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {localizedText(locale, 'profileGraduationYear')}
            <input
              name="graduationYear"
              type="number"
              min={1900}
              max={2100}
              step={1}
              defaultValue={candidate?.graduationYear ?? ''}
            />
          </label>
          <label>
            <span id="education-label">{localizedText(locale, 'builderEducation')}</span>
            <textarea
              name="education"
              rows={3}
              maxLength={5000}
              aria-labelledby="education-label"
              aria-describedby="education-help"
              defaultValue={candidate?.education?.join('\n') ?? ''}
            />
            <span id="education-help">{localizedText(locale, 'profileEducationHelp')}</span>
          </label>
          <label>
            <span id="experience-label">{localizedText(locale, 'profileWorkExperience')}</span>
            <textarea
              name="experience"
              rows={3}
              maxLength={5000}
              aria-labelledby="experience-label"
              aria-describedby="experience-help"
              defaultValue={candidate?.experience?.join('\n') ?? ''}
            />
            <span id="experience-help">{localizedText(locale, 'profileExperienceHelp')}</span>
          </label>
          <label>
            <span id="projects-label">{localizedText(locale, 'builderProjects')}</span>
            <textarea
              name="projects"
              rows={3}
              maxLength={5000}
              aria-labelledby="projects-label"
              aria-describedby="projects-help"
              defaultValue={candidate?.projects?.join('\n') ?? ''}
            />
            <span id="projects-help">{localizedText(locale, 'profileProjectsHelp')}</span>
          </label>
          {(['linkedin', 'github', 'portfolio'] as const).map((name) => (
            <label key={name}>
              {localizedText(
                locale,
                name === 'linkedin'
                  ? 'resumeReviewField_linkedin'
                  : name === 'github'
                    ? 'resumeReviewField_github'
                    : 'resumeReviewField_portfolio',
              )}
              <input
                name={name}
                type="url"
                pattern="https://.*"
                maxLength={2000}
                defaultValue={candidate?.[name] ?? ''}
              />
            </label>
          ))}
        </div>
        {guided && (
          <p className={styles.stepDescription}>
            {localizedText(
              locale,
              careerSegment === 'student'
                ? 'profileSegmentStudentHint'
                : careerSegment === 'fresher'
                  ? 'profileSegmentFresherHint'
                  : careerSegment === 'experienced'
                    ? 'profileSegmentExperiencedHint'
                    : 'profileSegmentHint',
            )}
          </p>
        )}
      </fieldset>
      <fieldset
        ref={(element) => {
          stepSections.current[2] = element;
        }}
        hidden={guided && step !== 2}
        disabled={save.isPending}
      >
        <legend>{localizedText(locale, 'profileJobPreferences')}</legend>
        {guided && (
          <p className={styles.stepDescription}>
            {localizedText(locale, onboardingSteps[2].description)}
          </p>
        )}
        <div className="field-grid">
          <label>
            {localizedText(locale, 'profileTargetRoles')}
            <textarea
              name="titles"
              required
              rows={3}
              maxLength={4000}
              defaultValue={preferences.titles?.join('\n') ?? ''}
            />
          </label>
          <label>
            {localizedText(locale, 'skills')}
            <textarea
              name="techStack"
              required
              rows={3}
              maxLength={8000}
              defaultValue={preferences.techStack?.join('\n') ?? ''}
            />
          </label>
          <label>
            {localizedText(locale, 'profilePreferredLocations')}
            <textarea
              name="locations"
              rows={3}
              maxLength={4000}
              defaultValue={preferences.locations?.join('\n') ?? ''}
            />
          </label>
          <div className="field-with-hint">
            <label>
              {localizedText(locale, 'profileMinimumSalary')}
              <input
                name="minSalary"
                type="number"
                min={0}
                step={1}
                defaultValue={preferences?.minSalary ?? ''}
                aria-describedby="minSalary-help"
              />
            </label>
            <label htmlFor="minSalaryCurrency">
              {localizedText(locale, 'profileCurrencyCode')}
            </label>
            <input
              id="minSalaryCurrency"
              name="minSalaryCurrency"
              type="text"
              maxLength={3}
              pattern="[A-Za-z]{3}"
              autoCapitalize="characters"
              placeholder={localizedText(locale, 'profileCurrencyPlaceholder')}
              defaultValue={preferences?.minSalaryCurrency ?? ''}
              aria-describedby="minSalary-help"
            />
            <small id="minSalary-help">{localizedText(locale, 'profileSalaryHelp')}</small>
          </div>
          <label>
            {localizedText(locale, 'profileExcludedKeywords')}
            <textarea
              name="excludeKeywords"
              rows={3}
              maxLength={4000}
              defaultValue={preferences.excludeKeywords?.join('\n') ?? ''}
            />
          </label>
          <label>
            {localizedText(locale, 'profileExcludedCompanies')}
            <textarea
              name="excludeCompanies"
              rows={3}
              maxLength={8000}
              defaultValue={preferences.excludeCompanies?.join('\n') ?? ''}
            />
          </label>
        </div>
        <div className="check-row">
          <label>
            <input
              name="remoteOnly"
              type="checkbox"
              defaultChecked={preferences?.remoteOnly ?? false}
            />
            {localizedText(locale, 'profileRemoteOnly')}
          </label>
        </div>
        <fieldset className="employment">
          <legend>{localizedText(locale, 'profileEmploymentTypes')}</legend>
          <div className="check-row">
            {employmentOptions.map(([value, label]) => (
              <label key={value}>
                <input
                  name={`employment:${value}`}
                  type="checkbox"
                  defaultChecked={(preferences?.employmentTypes ?? ['fulltime']).includes(value)}
                />
                {localizedText(locale, label)}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="employment">
          <legend>{localizedText(locale, 'preferredIndustriesHeading')}</legend>
          <p>{localizedText(locale, 'preferredIndustriesHelp')}</p>
          <div className="check-row">
            {INDUSTRIES.map((value) => (
              <label key={value}>
                <input
                  name={`industry:${value}`}
                  type="checkbox"
                  defaultChecked={(preferences?.preferredIndustries ?? []).includes(value)}
                  onChange={(event) => {
                    const form = event.currentTarget.form;
                    if (!form) return;
                    const checked = INDUSTRIES.filter((industry) => {
                      const control = form.elements.namedItem(`industry:${industry}`);
                      return control instanceof HTMLInputElement && control.checked;
                    });
                    if (checked.length > 12) event.currentTarget.checked = false;
                  }}
                />
                {localizedText(
                  locale,
                  `industry_${value.replaceAll('-', '_')}` as Parameters<typeof localizedText>[1],
                )}
              </label>
            ))}
          </div>
        </fieldset>
      </fieldset>
      <fieldset
        ref={(element) => {
          stepSections.current[3] = element;
        }}
        hidden={guided && step !== 3}
        disabled={save.isPending}
      >
        <legend>{localizedText(locale, 'profileApplicationDetails')}</legend>
        {guided && (
          <p className={styles.stepDescription}>
            {localizedText(locale, onboardingSteps[3].description)}
          </p>
        )}
        <p>{localizedText(locale, 'profileApplicationNote')}</p>
        <div className="field-grid">
          <label>
            {localizedText(locale, 'profileCurrentCompensation')}
            <input name="currentCtc" maxLength={40} defaultValue={application?.currentCtc ?? ''} />
          </label>
          <label>
            {localizedText(locale, 'profileExpectedCompensation')}
            <input
              name="expectedCtc"
              maxLength={40}
              defaultValue={application?.expectedCtc ?? ''}
            />
          </label>
          <label>
            {localizedText(locale, 'profileAvailability')}
            <select
              name="availabilityStatus"
              value={availabilityStatus}
              onChange={(event) =>
                setAvailabilityStatus(
                  event.target.value as ApplicationDetails['availabilityStatus'],
                )
              }
            >
              <option value="immediate">
                {localizedText(locale, 'profileAvailabilityImmediate')}
              </option>
              <option value="notice_period">
                {localizedText(locale, 'profileAvailabilityNotice')}
              </option>
              <option value="not_specified">
                {localizedText(locale, 'profilePreferNotToSay')}
              </option>
            </select>
          </label>
          <label hidden={availabilityStatus !== 'notice_period'}>
            {localizedText(locale, 'profileNoticePeriod')}
            <input
              name="noticePeriodDays"
              type="number"
              required={availabilityStatus === 'notice_period'}
              min={1}
              max={365}
              step={1}
              disabled={availabilityStatus !== 'notice_period'}
              defaultValue={application?.noticePeriodDays || ''}
              aria-describedby="noticePeriodDays-help"
            />
            <small id="noticePeriodDays-help">
              {localizedText(locale, 'profileNoticePeriodHelp')}
            </small>
          </label>
          <label>
            {localizedText(locale, 'profilePreferredContact')}
            <select name="preferredContactMethod" defaultValue={application.preferredContactMethod}>
              <option value="no_preference">{localizedText(locale, 'profileNoPreference')}</option>
              <option value="email">{localizedText(locale, 'resumeReviewField_email')}</option>
              <option value="phone">{localizedText(locale, 'resumeReviewField_phone')}</option>
            </select>
          </label>
          <div className="field-with-hint">
            <label>
              {localizedText(locale, 'profileYearsExperience')}
              <input
                name="yearsOfExperience"
                type="number"
                min={0}
                max={60}
                step={0.1}
                defaultValue={application?.yearsOfExperience ?? ''}
                aria-describedby="yearsOfExperience-help"
              />
            </label>
            <small id="yearsOfExperience-help">
              {localizedText(locale, 'profileYearsExperienceHelp')}
            </small>
          </div>
        </div>
        <div className="check-row">
          <label>
            <input
              name="willingToRelocate"
              type="checkbox"
              defaultChecked={application?.willingToRelocate ?? true}
            />
            {localizedText(locale, 'profileWillingToRelocate')}
          </label>
        </div>
      </fieldset>
      <fieldset
        ref={(element) => {
          stepSections.current[4] = element;
        }}
        hidden={guided && step !== 4}
        disabled={save.isPending}
      >
        <legend>{localizedText(locale, 'profileStepAccessibility')}</legend>
        <div className="check-row">
          <label>
            <input
              name="reducedMotion"
              type="checkbox"
              defaultChecked={record.profile?.accessibility?.reducedMotion ?? false}
            />
            {localizedText(locale, 'profileReduceMotion')}
          </label>
        </div>
        <p>{localizedText(locale, 'profileReduceMotionHelp')}</p>
      </fieldset>
      {guided && (
        <div className={styles.stepActions}>
          {step > 0 && (
            <button type="button" onClick={() => setStep((current) => current - 1)}>
              {localizedText(locale, 'profileBack')}
            </button>
          )}
          {step < onboardingSteps.length - 1 ? (
            <button
              key="continue"
              type="button"
              className="primary"
              onClick={(event) => {
                event.preventDefault();
                const form = event.currentTarget.form;
                if (form) moveToStep(step + 1, form);
              }}
            >
              {localizedText(locale, 'profileContinue')}
            </button>
          ) : (
            <button key="finish" className="primary" type="submit" disabled={save.isPending}>
              {save.isPending ? (
                <>
                  <LoaderCircle className="spin" size={18} aria-hidden="true" />{' '}
                  {localizedText(locale, 'profileSaving')}
                </>
              ) : (
                <>
                  <Save size={18} aria-hidden="true" /> {localizedText(locale, 'profileSaveFinish')}
                </>
              )}
            </button>
          )}
        </div>
      )}
      <div className="profile-actions">
        {!guided && (
          <button className="primary" disabled={save.isPending}>
            {save.isPending ? <LoaderCircle className="spin" size={18} /> : <Save size={18} />}
            {localizedText(locale, 'profileSave')}
          </button>
        )}
        {/* CS-35: only a revision conflict is repaired by reloading. Offering
            it for, say, PROFILE_NOT_SAVED would invite the owner to destroy
            edits that are not stale. */}
        {offersDiscardAndReload(save.error) && (
          <button type="button" onClick={onReload}>
            <RefreshCw size={16} />
            {localizedText(locale, 'profileDiscardReload')}
          </button>
        )}
      </div>
      {save.error && (
        <ErrorState
          variant="inline"
          what={localizedText(locale, 'profileSaveError')}
          detail={
            localizedErrorDetail(locale, save.error) ?? localizedText(locale, 'profileSaveError')
          }
        />
      )}
    </form>
  );
}

export default function ProfileEditor({
  csrf,
  onBack,
  onDirty,
}: {
  csrf: string;
  onBack: () => void;
  onDirty: (dirty: boolean) => void;
}) {
  const cache = useQueryClient();
  // CS-61: owner-scoped query keys. Present exactly when authenticated.
  const owner = useOwner();
  const locale = useInterfaceLocale();
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [proposal, setProposal] = useState<AcceptedResumeProposal>();
  const [proposalForReview, setProposalForReview] = useState<ResumeProposal>();
  const [proposalResumeId, setProposalResumeId] = useState<string>();
  const [proposalResumeName, setProposalResumeName] = useState('');
  const [reviewBaseline, setReviewBaseline] = useState<ProfileResponse>();
  const [acceptedResumeImport, setAcceptedResumeImport] = useState<{
    resumeId: string;
    fields: ResumeImportField[];
  }>();
  useEffect(() => {
    if (!dirty) return;
    const preventUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', preventUnload);
    return () => window.removeEventListener('beforeunload', preventUnload);
  }, [dirty]);
  // CS-36: clears the caller's dirty signal when this whole screen unmounts
  // (e.g. the sidebar's plain <Link> navigation away from /resume), the
  // same reasoning as saved-leads.tsx's equivalent cleanup.
  useEffect(() => () => onDirty(false), [onDirty]);
  const profile = useQuery({
    queryKey: ownerKey(owner, 'profile'),
    // CS-61: MANDATORY. Without this the query can run before the session
    // resolves, building `[name, undefined, ...]` - which merges every owner
    // back into one bucket and looks owner-scoped in the source.
    enabled: !!owner,
    queryFn: ({ signal }) => apiParsed('/profile', parseProfileResponse, { signal }),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  async function reload() {
    const result = await profile.refetch();
    if (result.isSuccess) {
      setProposal(undefined);
      setProposalForReview(undefined);
      setProposalResumeId(undefined);
      setProposalResumeName('');
      setReviewBaseline(undefined);
      setAcceptedResumeImport(undefined);
      setDirty(false);
      onDirty(false);
      setSaved(false);
      setGeneration((value) => value + 1);
    }
  }
  return (
    <section className={`${styles.scope} results profile-page`}>
      <div className="section-heading" lang={locale}>
        <h1>{localizedText(locale, 'profileHeading')}</h1>
        <button
          type="button"
          onClick={() => {
            if (!dirty || window.confirm(localizedText(locale, 'profileDiscardConfirm'))) onBack();
          }}
        >
          <ArrowLeft size={17} />
          {localizedText(locale, 'profileBackToSearch')}
        </button>
      </div>
      <ResumePanel
        csrf={csrf}
        onReviewDraft={(derived) => {
          if (dirty && !window.confirm(localizedText(locale, 'profileReplaceDraftConfirm'))) return;
          setProposalForReview(undefined);
          setProposalResumeId(undefined);
          setProposalResumeName('');
          setReviewBaseline(undefined);
          setAcceptedResumeImport(undefined);
          setProposal(derived);
          setGeneration((value) => value + 1);
          setDirty(true);
          onDirty(true);
          setSaved(false);
        }}
        onReview={(derived, resumeId, resumeName) => {
          if (dirty && !window.confirm(localizedText(locale, 'profileReplaceDraftConfirm'))) return;
          setProposal(undefined);
          setAcceptedResumeImport(undefined);
          setReviewBaseline(profile.data);
          setProposalForReview(derived);
          setProposalResumeId(resumeId);
          setProposalResumeName(resumeName);
          setGeneration((value) => value + 1);
          setDirty(false);
          onDirty(false);
          setSaved(false);
        }}
      />
      {profile.isPending ? (
        <LoadingState variant="inline" message={localizedText(locale, 'profileLoading')} />
      ) : profile.isError ? (
        <NoticeState as="div" tone="alert" lang={locale}>
          <p>
            {localizedText(locale, 'profileLoadError')}{' '}
            <span>
              {localizedErrorDetail(locale, profile.error) ??
                localizedText(locale, 'apiErrorDefault')}
            </span>
          </p>
          <button onClick={reload}>
            <RefreshCw size={16} />
            {localizedText(locale, 'retry')}
          </button>
        </NoticeState>
      ) : proposalForReview ? (
        <ResumeProposalReview
          key={generation}
          proposal={proposalForReview}
          sourceName={proposalResumeName}
          currentProfile={(reviewBaseline ?? profile.data).profile}
          onApply={(accepted) => {
            if (!proposalResumeId) return;
            // Save against the same snapshot that supplied the comparison.
            setReviewBaseline(reviewBaseline ?? profile.data);
            setAcceptedResumeImport({
              resumeId: proposalResumeId,
              fields: Object.keys(accepted) as ResumeImportField[],
            });
            setProposal(accepted);
            setProposalForReview(undefined);
            setProposalResumeId(undefined);
            setGeneration((value) => value + 1);
            setDirty(true);
            onDirty(true);
          }}
          onDirty={() => {
            setDirty(true);
            onDirty(true);
          }}
          onCancel={() => {
            if (dirty && !window.confirm(localizedText(locale, 'resumeReviewDiscardConfirm')))
              return;
            setProposalForReview(undefined);
            setProposalResumeId(undefined);
            setProposalResumeName('');
            setReviewBaseline(undefined);
            setProposal(undefined);
            setAcceptedResumeImport(undefined);
            setGeneration((value) => value + 1);
            setDirty(false);
            onDirty(false);
          }}
        />
      ) : (
        <ProfileForm
          key={`${profile.data.revision}:${generation}`}
          record={acceptedResumeImport && reviewBaseline ? reviewBaseline : profile.data}
          proposal={proposal}
          csrf={csrf}
          resumeId={acceptedResumeImport?.resumeId ?? profile.data.profile?.resumeId ?? null}
          resumeImportFields={
            acceptedResumeImport?.fields ?? profile.data.profile?.resumeImportFields ?? []
          }
          onDirty={() => {
            setDirty(true);
            onDirty(true);
            setSaved(false);
          }}
          onReload={reload}
          onSaved={(record) => {
            setProposal(undefined);
            setAcceptedResumeImport(undefined);
            cache.setQueryData(ownerKey(owner, 'profile'), record);
            cache.setQueryData(ownerKey(owner, 'profile-accessibility'), {
              reducedMotion: record.profile?.accessibility?.reducedMotion ?? false,
            });
            setDirty(false);
            onDirty(false);
            setSaved(true);
          }}
        />
      )}
      {saved && (
        <NoticeState tone="status" className="saved">
          <span lang={locale}>{localizedText(locale, 'profileSaved')}</span>
        </NoticeState>
      )}
      {profile.data && profile.data.profile !== null && !proposalForReview && (
        <ProfilePrivacyClaims csrf={csrf} />
      )}
    </section>
  );
}
