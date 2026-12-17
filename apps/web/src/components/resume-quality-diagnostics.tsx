import { localizedText, localizedValue, useInterfaceLocale } from '../lib/locale';
import { assessResumeQuality } from '../lib/resume-quality';
import type { ResumeProposal } from '../lib/api-schemas';
import styles from './resume-quality-diagnostics.module.css';

export default function ResumeQualityDiagnostics({
  text,
  derived,
}: {
  text: string;
  derived: ResumeProposal;
}) {
  const locale = useInterfaceLocale();
  const report = assessResumeQuality(text, derived);
  const sectionLabels = {
    contact: localizedText(locale, 'resumeQualityContact'),
    skills: localizedText(locale, 'resumeQualitySkills'),
    experience: localizedText(locale, 'resumeQualityExperience'),
    education: localizedText(locale, 'resumeQualityEducation'),
  };
  const contactChannels = [
    report.contact.email ? 'email' : null,
    report.contact.phone ? 'phone' : null,
    report.contact.profileLink ? 'profile link' : null,
  ].filter(Boolean);

  return (
    <section
      className={styles.report}
      aria-labelledby="resume-quality-heading"
      aria-describedby="resume-quality-description"
    >
      <h3 id="resume-quality-heading">{localizedText(locale, 'resumeQualityHeading')}</h3>
      <p id="resume-quality-description">{localizedText(locale, 'resumeQualityDescription')}</p>
      <p>{localizedValue(locale, 'resumeQualityCharacterCount', report.extractedCharacters)}</p>
      <p>
        {localizedValue(
          locale,
          'resumeQualitySectionsDetected',
          `${report.sectionsDetected} of ${report.sectionsChecked}`,
        )}
      </p>
      <ul>
        {report.checks.map(({ section, detected }) => (
          <li key={section}>
            <span>{sectionLabels[section]}</span>
            <span>
              {localizedText(
                locale,
                detected ? 'resumeQualityDetected' : 'resumeQualityNotDetected',
              )}
            </span>
          </li>
        ))}
      </ul>
      <p>
        {localizedValue(
          locale,
          'resumeQualityContactChannels',
          contactChannels.length ? contactChannels.join(', ') : 'none',
        )}
      </p>
      <p>
        {localizedValue(
          locale,
          'resumeQualityDatedClaims',
          `${report.experienceClaims} work, ${report.educationClaimsWithYear} of ${report.educationClaims} education with a year`,
        )}
      </p>
      <p className={styles.guidance}>{localizedText(locale, 'resumeQualityGuidance')}</p>
    </section>
  );
}
