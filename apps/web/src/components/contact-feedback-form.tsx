'use client';

import { useState } from 'react';
import { localizedText, useInterfaceLocale, type InterfaceMessage } from '@/lib/locale';
import {
  buildContactMailto,
  contactCategories,
  CONTACT_MESSAGE_MAX,
  type ContactCategory,
} from '@/lib/contact-feedback';
import styles from './public-page.module.css';

const categoryKeys: Record<ContactCategory, InterfaceMessage> = {
  question: 'publicContactCategoryQuestion',
  feedback: 'publicContactCategoryFeedback',
  problem: 'publicContactCategoryProblem',
  accessibility: 'publicContactCategoryAccessibility',
};

/**
 * Public contact/feedback composer (18.05). It collects nothing: submitting
 * only opens the visitor's own mail client with a structured draft they
 * review and send themselves. No account, ticket or server storage exists.
 */
export default function ContactFeedbackForm() {
  const locale = useInterfaceLocale();
  const t = (key: InterfaceMessage) => localizedText(locale, key);
  const [category, setCategory] = useState<ContactCategory>('question');
  const [message, setMessage] = useState('');
  return (
    <section className={styles.contactForm} aria-labelledby="contact-form-title">
      <h2 id="contact-form-title">{t('publicContactFormTitle')}</h2>
      <p>{t('publicContactFormIntro')}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!message.trim()) return;
          window.location.href = buildContactMailto(category, message);
        }}
      >
        <label>
          {t('publicContactCategory')}
          <select
            value={category}
            onChange={(event) => setCategory(event.target.value as ContactCategory)}
          >
            {contactCategories.map((value) => (
              <option key={value} value={value}>
                {t(categoryKeys[value])}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('publicContactMessage')}
          <textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            maxLength={CONTACT_MESSAGE_MAX}
            rows={6}
            required
            aria-describedby="contact-message-hint"
          />
        </label>
        <p id="contact-message-hint" className={styles.contactHint}>
          {t('publicContactMessageHint')}
        </p>
        <button type="submit" disabled={!message.trim()}>
          {t('publicContactOpenEmail')}
        </button>
      </form>
    </section>
  );
}
