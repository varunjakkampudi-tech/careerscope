'use client';

import { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { localizedText, useInterfaceLocale } from '../lib/locale';
import { EmptyState } from './ui-states';

const careerResources = [
  { name: 'Remote OK', categoryKey: 'careerLinksCategoryJobSources', url: 'https://remoteok.com/' },
  {
    name: 'Himalayas',
    categoryKey: 'careerLinksCategoryJobSources',
    url: 'https://himalayas.app/jobs',
  },
  {
    name: 'Microsoft Careers',
    categoryKey: 'careerLinksCategoryCompanyCareers',
    url: 'https://careers.microsoft.com/',
  },
  {
    name: 'Google Careers',
    categoryKey: 'careerLinksCategoryCompanyCareers',
    url: 'https://www.google.com/about/careers/applications/',
  },
  {
    name: 'Amazon Jobs',
    categoryKey: 'careerLinksCategoryCompanyCareers',
    url: 'https://www.amazon.jobs/',
  },
  {
    name: 'Harvard Resume Resources',
    categoryKey: 'careerLinksCategoryPreparation',
    url: 'https://careerservices.fas.harvard.edu/channels/create-a-resume-cv-or-cover-letter/',
  },
  {
    name: 'Microsoft Learn',
    categoryKey: 'careerLinksCategoryLearning',
    url: 'https://learn.microsoft.com/training/',
  },
  {
    name: 'MDN Web Docs',
    categoryKey: 'careerLinksCategoryLearning',
    url: 'https://developer.mozilla.org/',
  },
] as const;

export default function CareerLinksView() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [resourceFilter, setResourceFilter] = useState('');
  // The filter matches the resource name plus its category in the interface
  // language and in English, so a category typed in either language finds it.
  const filtered = careerResources.filter((resource) =>
    `${resource.name} ${t(resource.categoryKey)} ${localizedText('en', resource.categoryKey)}`
      .toLowerCase()
      .includes(resourceFilter.toLowerCase()),
  );
  return (
    <section className="results career-overview">
      <p className="eyebrow">{t('careerLinksEyebrow')}</p>
      <h1>{t('careerLinksTitle')}</h1>
      {/* CS-39 AC3 requires the "static/curated scope" be EXPLICIT. Everything
          else in that criterion was already satisfied — the list is a
          module-level constant with no fetch and no inference, and every link
          carries rel="noopener noreferrer" — but nothing on screen told the
          owner what they were looking at. A list of eight links under a heading
          reading "Resources" could reasonably be read as personalised, ranked,
          or kept current. It is none of those: it is hand-picked and fixed
          until someone edits this file. Saying so is the same honesty rule that
          makes the preparation screen report its real AI capability rather than
          a hardcoded caption. */}
      <p className="muted career-links-intro">{t('careerLinksIntro')}</p>
      <label className="resource-filter">
        {t('careerLinksFindLabel')}
        <input
          type="search"
          value={resourceFilter}
          onChange={(event) => setResourceFilter(event.target.value)}
          placeholder={t('careerLinksFilterPlaceholder')}
        />
      </label>
      <ul className="resource-list">
        {filtered.map((resource) => (
          <li key={resource.url}>
            <a href={resource.url} target="_blank" rel="noopener noreferrer">
              <span>
                <strong>{resource.name}</strong>
                <small>{t(resource.categoryKey)}</small>
              </span>
              <ExternalLink size={18} aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
      {filtered.length === 0 && (
        // This list is a fixed module-level constant, so it is never empty on
        // its own: the only way to see nothing here is the search box above.
        // Saying "No resources found." left that ambiguous — the message now
        // names the filter and the way back to the full list (AC3).
        <EmptyState
          variant="inline"
          announce
          reason="filtered"
          message={t('careerLinksNoMatches')
            .replace('{count}', String(careerResources.length))
            .replace('{value}', () => resourceFilter)}
        />
      )}
    </section>
  );
}
