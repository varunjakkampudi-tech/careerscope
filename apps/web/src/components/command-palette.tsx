'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import {
  OPEN_COMMAND_PALETTE_EVENT,
  filterCommands,
  isPaletteShortcut,
  nextPaletteIndex,
} from '@/lib/command-palette';
import styles from './command-palette.module.css';
import { NoticeState } from './ui-states';

/** Ctrl/Cmd+K palette over real workspace routes only (17.07), with shortcut help (17.08). */
export default function CommandPalette() {
  const router = useRouter();
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocus = useRef<HTMLElement | null>(null);

  const commands = useMemo(
    () => [
      { href: '/dashboard', label: t('dashboard'), keywords: 'home overview' },
      { href: '/jobs', label: t('jobs'), keywords: 'search roles' },
      {
        href: '/applications',
        label: t('applications'),
        keywords: 'pipeline track contacts networking follow-up people',
      },
      { href: '/saved', label: t('saved'), keywords: 'bookmark' },
      {
        href: '/resume',
        label: t('resume'),
        keywords: 'cv builder ats templates portfolio linkedin checklist',
      },
      {
        href: '/skills',
        label: t('skills'),
        keywords: 'skill gaps study plan learning career map path',
      },
      { href: '/ai-assistant', label: t('aiAssistant'), keywords: 'ai status tools help' },
      { href: '/matching', label: t('publicHow'), keywords: 'match score' },
      { href: '/preparation', label: t('preparation'), keywords: 'interview' },
      { href: '/career-resources', label: t('careerResources'), keywords: 'guides' },
      { href: '/insights', label: t('insights'), keywords: 'analytics salary skills funnel' },
      { href: '/admin', label: t('navAdmin'), keywords: 'moderation privacy audit roles' },
      { href: '/settings', label: t('settings'), keywords: 'profile language theme' },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale],
  );
  const results = filterCommands(commands, query);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isPaletteShortcut(event)) {
        event.preventDefault();
        restoreFocus.current = document.activeElement as HTMLElement | null;
        setQuery('');
        setActive(0);
        setOpen((value) => !value);
      }
    };
    const onOpenRequest = () => {
      restoreFocus.current = document.activeElement as HTMLElement | null;
      setQuery('');
      setActive(0);
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenRequest);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onOpenRequest);
    };
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  if (!open) return null;
  const close = () => {
    setOpen(false);
    restoreFocus.current?.focus();
  };
  const go = (href: string) => {
    close();
    router.push(href);
  };
  return (
    <div className={styles.backdrop}>
      <div
        className={styles.palette}
        role="dialog"
        aria-modal="true"
        aria-label={t('paletteTitle')}
        lang={locale}
      >
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((value) =>
                nextPaletteIndex(value, event.key === 'ArrowDown' ? 1 : -1, results.length),
              );
            }
            if (event.key === 'Enter' && results[active]) go(results[active].href);
          }}
          placeholder={t('palettePlaceholder')}
          aria-label={t('palettePlaceholder')}
          role="combobox"
          aria-expanded="true"
          aria-controls="command-palette-list"
          aria-activedescendant={results[active] ? `palette-${active}` : undefined}
        />
        <ul id="command-palette-list" role="listbox" aria-label={t('paletteTitle')}>
          {results.map((command, index) => (
            <li
              key={command.href}
              id={`palette-${index}`}
              role="option"
              aria-selected={index === active}
              className={index === active ? styles.active : undefined}
              onMouseEnter={() => setActive(index)}
            >
              <button type="button" tabIndex={-1} onClick={() => go(command.href)}>
                {command.label}
              </button>
            </li>
          ))}
        </ul>
        {results.length === 0 && <NoticeState tone="status" message={t('paletteEmpty')} />}
        <p className={styles.hint}>
          {t('shortcutsTitle')}: {t('shortcutsCatalogue')} · {t('paletteHint')}
        </p>
      </div>
    </div>
  );
}
