'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  Bookmark,
  Briefcase,
  ClipboardCheck,
  ChevronDown,
  CircleHelp,
  ClipboardList,
  FileText,
  GraduationCap,
  Home,
  LogOut,
  Moon,
  MoreHorizontal,
  Mountain,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  UserRound,
} from 'lucide-react';
import BrandLogo from './brand-logo';
import { apiJson, apiParsed } from '@/lib/api';
import { parseNotificationList, type NotificationItem } from '@/lib/api-schemas';
import { PROFILE_PHOTO_UPDATED_EVENT } from '@/lib/profile-photo';
import { ownerKey, useOwner } from '@/lib/session';
import { localizedText, useInterfaceLocale } from '@/lib/locale';
import { notificationLeadHref } from '@/lib/notification-link';
import { OPEN_COMMAND_PALETTE_EVENT } from '@/lib/command-palette';
import styles from './dashboard-shell.module.css';
import { NoticeState } from './ui-states';

function NotificationCenter() {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1], count?: number) =>
    localizedText(locale, key, count);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  // A failed mark-as-read is about one item, so it must not reuse the list
  // load flag above and hide every reminder.
  const [markError, setMarkError] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const mounted = useRef(false);
  const activeLoad = useRef<{
    controller: AbortController;
    promise: Promise<void>;
  } | null>(null);

  const loadNotifications = useCallback(async (showLoading = false, refreshAfterActive = false) => {
    if (!mounted.current) return;
    // Focus, visibility, the polling timer, and opening the panel may all ask
    // for the same read at once. Keep one request for this mounted shell so
    // an older navigation's background request cannot accumulate beside a
    // newer refresh.
    const current = activeLoad.current;
    if (current) {
      if (!refreshAfterActive) return current.promise;
      await current.promise;
      if (!mounted.current) return;

      // A lifecycle signal may have started a newer request while the caller
      // waited. That request began after the mutation and is therefore the
      // refresh this caller needs; share it instead of issuing a duplicate.
      const newer = activeLoad.current;
      if (newer) return newer.promise;
    }

    const controller = new AbortController();
    if (showLoading) setLoading(true);
    const active = { controller, promise: Promise.resolve() };
    const promise = Promise.resolve().then(async () => {
      try {
        const result = await apiParsed('/notifications', parseNotificationList, {
          signal: controller.signal,
        });
        setError(false);
        setItems(result.items);
        setUnreadCount(result.unreadCount);
        setLoaded(true);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (activeLoad.current === active) activeLoad.current = null;
        if (!controller.signal.aborted) setLoading(false);
      }
    });
    active.promise = promise;
    activeLoad.current = active;
    return promise;
  }, []);

  useEffect(() => {
    mounted.current = true;
    const initialLoad = window.setTimeout(() => void loadNotifications(), 0);
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void loadNotifications();
    };
    const refreshInterval = window.setInterval(refreshWhenVisible, 30_000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      mounted.current = false;
      window.clearTimeout(initialLoad);
      window.clearInterval(refreshInterval);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
      activeLoad.current?.controller.abort();
      activeLoad.current = null;
    };
  }, [loadNotifications]);

  async function markRead(id: string) {
    setMarkError(null);
    try {
      await apiJson(`/notifications/${id}/read`, { method: 'PUT' });
      if (mounted.current) await loadNotifications(false, true);
    } catch {
      if (mounted.current) setMarkError(id);
    }
  }

  return (
    <details
      className={styles.notificationControl}
      lang={locale}
      onToggle={(event) => {
        if (event.currentTarget.open) void loadNotifications();
      }}
    >
      <summary
        className={styles.iconButton}
        aria-label={unreadCount ? t('unreadNotifications', unreadCount) : t('notifications')}
        title={t('notifications')}
      >
        <Bell size={17} aria-hidden="true" />
        {unreadCount > 0 && <span className={styles.notificationCount}>{unreadCount}</span>}
      </summary>
      <section className={styles.notificationPanel} aria-label={t('notifications')} lang={locale}>
        <h2>{t('notifications')}</h2>
        <p className={styles.notificationPrivacy}>{t('reminderPrivacy')}</p>
        <div aria-live="polite" aria-busy={loading}>
          {loading && <NoticeState tone="status" message={t('loadingNotifications')} />}
          {!loading && error && (
            <NoticeState as="div" tone="alert">
              <p>{t('notificationsError')}</p>
              <button type="button" onClick={() => void loadNotifications(true)}>
                {t('retry')}
              </button>
            </NoticeState>
          )}
          {!loading && !error && loaded && items.length === 0 && <p>{t('noReminders')}</p>}
          {!loading && !error && items.length > 0 && (
            <ul className={styles.notificationList}>
              {items.map((item) => {
                const scorePercent = Number(item.payload.scorePercent);
                const label =
                  item.kind === 'interview'
                    ? t('upcomingInterview')
                    : item.kind === 'job_match'
                      ? `${t('notificationJobMatch')}${
                          Number.isFinite(scorePercent) && item.payload.scorePercent
                            ? ` ${t('notificationMatchPercent', scorePercent)}`
                            : ''
                        }`
                      : item.kind === 'application'
                        ? t('notificationApplicationReminder')
                        : item.kind === 'recruiter'
                          ? t('notificationRecruiterUpdate')
                          : item.kind === 'security'
                            ? t('notificationSecurity')
                            : item.kind === 'digest'
                              ? t('notificationDigestItem')
                              : t('notificationGeneric');
                return (
                  <li key={item.id} data-read={item.readAt !== null}>
                    <span>{label}</span>
                    <time dateTime={item.createdAt}>
                      {new Date(item.createdAt).toLocaleString(locale)}
                    </time>
                    <div>
                      {item.leadId && (
                        <Link
                          href={notificationLeadHref(item.leadId, item.payload.status)}
                          prefetch={false}
                        >
                          {t('openApplication')}
                        </Link>
                      )}
                      {item.kind === 'job_match' && (
                        <Link href="/jobs" prefetch={false}>
                          {t('viewJobs')}
                        </Link>
                      )}
                      {item.readAt === null && (
                        <button type="button" onClick={() => void markRead(item.id)}>
                          {t('markRead')}
                        </button>
                      )}
                    </div>
                    {markError === item.id && (
                      <NoticeState tone="alert" message={t('pleaseTryAgain')} />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </details>
  );
}

// Every entry here was seen consistently across the approved design handoff
// under design/, in this order, plus "Preparation" (real existing
// functionality with no design mockup and no exact match to any design nav
// label — added as its own honestly-labelled item). Every entry is a real,
// dedicated Next.js route rather than a `?view=` deep-link into one shared
// page — a label must reach the screen it names. "Skills" reaches the
// candidate's own missing skills and study plan; "AI Assistant" reaches an
// honest AI-status page linking the tools that already exist, with no chat
// or model claim. "Preparation" is placed last, after every item the design
// mockups show, rather than inserted in the middle — inserting it earlier
// would shift every item below it down by one row and out of the position
// the design puts it at, for a page the design never depicted in the first
// place.
// Mobile 1 (selected mobile dashboard) icon set, used identically on
// desktop, tablet and mobile: home, briefcase, clipboard, bookmark, file,
// trend, chart, sparkles, graduation cap, profile and prep check.
const navItems = [
  { key: 'dashboard', message: 'dashboard', icon: Home, href: '/dashboard' },
  { key: 'jobs', message: 'jobs', icon: Briefcase, href: '/jobs' },
  { key: 'applications', message: 'applications', icon: ClipboardList, href: '/applications' },
  { key: 'saved', message: 'saved', icon: Bookmark, href: '/saved' },
  { key: 'resume', message: 'resume', icon: FileText, href: '/resume' },
  { key: 'skills', message: 'skills', icon: TrendingUp, href: '/skills' },
  { key: 'insights', message: 'insights', icon: BarChart3, href: '/insights' },
  { key: 'ai-assistant', message: 'aiAssistant', icon: Sparkles, href: '/ai-assistant' },
  {
    key: 'career-resources',
    message: 'careerResources',
    icon: GraduationCap,
    href: '/career-resources',
  },
  { key: 'settings', message: 'settings', icon: UserRound, href: '/settings' },
  { key: 'preparation', message: 'preparation', icon: ClipboardCheck, href: '/preparation' },
  { key: 'admin', message: 'navAdmin', icon: ShieldCheck, href: '/admin' },
] as const;
type NavKey = (typeof navItems)[number]['key'];

// Derives the active sidebar item straight from the URL — the single place
// that mapping lives, rather than each page passing its own `active` literal
// (which drifts the moment a route is renamed and nothing catches it).
export function navKeyForPath(pathname: string): NavKey {
  const match = navItems.find((item) => item.href === pathname);
  return match?.key ?? 'dashboard';
}

// A real initials avatar derived from the signed-in owner's own verified contact
// (never a fabricated photo/portrait of anyone) — ChatGPT-reviewed choice,
// 2026-09-23, for the avatar position both the sidebar footer and topbar
// show in the owner-supplied design. Falls back to a generic mark when the
// identity genuinely isn't available yet (still loading, or none returned).
function initialsFrom(identity: string | undefined) {
  if (!identity) return '·';
  const local = identity.split('@')[0] ?? identity;
  const parts = local.split(/[._-]+/).filter(Boolean);
  const letters = parts.length > 1 ? `${parts[0]![0]}${parts[1]![0]}` : local.slice(0, 2);
  return letters.toUpperCase();
}

function ProfileAvatar({ identity }: { identity: string | undefined }) {
  const locale = useInterfaceLocale();
  const owner = useOwner();
  const queryClient = useQueryClient();
  const [photoVersion, setPhotoVersion] = useState(0);
  const queryKey = ownerKey(owner, 'profile-photo', photoVersion);
  const photo = useQuery({
    queryKey,
    enabled: !!owner,
    queryFn: async ({ signal }): Promise<string | null> => {
      const response = await fetch(`/api/profile/photo?v=${photoVersion}`, {
        cache: 'no-store',
        credentials: 'same-origin',
        signal,
      });
      if (response.status === 204) return null;
      if (!response.ok) throw new Error('Profile photo could not be loaded');

      const reader = new FileReader();
      return new Promise<string>((resolve, reject) => {
        reader.onload = () => {
          if (typeof reader.result === 'string') resolve(reader.result);
          else reject(new Error('Profile photo could not be read'));
        };
        reader.onerror = () => reject(new Error('Profile photo could not be read'));
        void response.blob().then((blob) => reader.readAsDataURL(blob), reject);
      });
    },
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
  useEffect(() => {
    const update = () => {
      queryClient.removeQueries({ queryKey: ownerKey(owner, 'profile-photo') });
      setPhotoVersion((version) => version + 1);
    };
    window.addEventListener(PROFILE_PHOTO_UPDATED_EVENT, update);
    return () => window.removeEventListener(PROFILE_PHOTO_UPDATED_EVENT, update);
  }, [owner, queryClient]);
  const photoDataUrl = photo.data ?? null;
  return (
    <span
      className={styles.avatar}
      aria-hidden="true"
      title={identity ?? localizedText(locale, 'signedIn')}
    >
      {photoDataUrl ? (
        <Image
          src={photoDataUrl}
          alt=""
          width={42}
          height={42}
          unoptimized
          onError={() => queryClient.setQueryData<string | null>(queryKey, null)}
        />
      ) : (
        initialsFrom(identity)
      )}
    </span>
  );
}

export function DashboardSidebar({
  active,
}: {
  active: (typeof navItems)[number]['key'];
  identity?: string;
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <nav className={styles.sidebar} aria-label={t('brandName')} lang="en">
      {/* Selected Muse 5 sidebar: brand mark and name only, no tagline
          row under it; the nav starts directly below the brand. */}
      <div className={styles.brandRow}>
        <BrandLogo compact />
      </div>
      {/* tabIndex -1: Firefox puts overflowing scroll containers in the Tab
          order; the links inside are already tabbable, so the container
          itself must not become an extra, unlabelled tab stop. */}
      <div className={styles.nav} lang={locale} tabIndex={-1}>
        {navItems.map(({ key, message, icon: Icon, href }) => (
          <Link
            key={key}
            href={href}
            prefetch={false}
            tabIndex={0}
            className={styles.navItem}
            title={t(message)}
            aria-current={key === active ? 'page' : undefined}
          >
            <Icon size={18} aria-hidden="true" />
            {t(message)}
          </Link>
        ))}
      </div>
      {/* Purely decorative motivational copy — not a data claim, so it stays
          even though CareerScope has no billing/plan concept to attach it to
          (the design's "Upgrade Plan" button is deliberately not reproduced;
          single-owner apps have nothing to upgrade to). */}
      <div className={styles.sidebarIllustration} lang={locale}>
        <Mountain size={28} aria-hidden="true" />
        <strong>{t('motivationTitle')}</strong>
        <p>{t('motivationBody')}</p>
      </div>
      {/* Selected Muse 5 sidebar ends with Help & Support under the promo
          card. It reaches the real public contact page; the signed-in
          identity itself lives in the account menu header, where the
          concept puts the user. On the tablet rail only the icon shows,
          named by its title like every other rail destination. */}
      <Link
        href="/contact"
        prefetch={false}
        className={styles.sidebarHelp}
        lang={locale}
        title={t('helpSupport')}
      >
        <CircleHelp size={18} aria-hidden="true" />
        <span>{t('helpSupport')}</span>
      </Link>
    </nav>
  );
}

// Below 768px the sidebar is hidden entirely. Mobile 1 (selected mobile
// dashboard) is a clean bottom tab bar, so the first five nav items
// (Dashboard, Jobs, Applications, Saved, Resume — sidebar order) are the
// primary tabs and every remaining destination stays reachable from the
// More tab's sheet, in the same order as the sidebar. No tab is cut off
// mid-icon and no capability is lost on the narrower viewport.
export function DashboardMobileNav({
  active,
  theme,
  onToggleTheme,
  onSignOut,
  signOutPending,
}: {
  active: (typeof navItems)[number]['key'];
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onSignOut: () => void;
  signOutPending: boolean;
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  const [moreOpen, setMoreOpen] = useState(false);
  const primary = navItems.slice(0, 5);
  const rest = navItems.slice(5);
  const moreActive = rest.some((item) => item.key === active);
  return (
    <div className={styles.mobileNavFade}>
      <nav
        className={styles.mobileNav}
        aria-label={t('brandNavCompactLabel')}
        lang={locale}
        tabIndex={-1}
      >
        {primary.map(({ key, message, icon: Icon, href }) => (
          <Link
            key={key}
            href={href}
            prefetch={false}
            className={styles.mobileNavItem}
            lang={locale}
            aria-current={key === active ? 'page' : undefined}
          >
            <Icon size={20} aria-hidden="true" />
            {t(message)}
          </Link>
        ))}
        <button
          type="button"
          className={styles.mobileNavItem}
          data-active={moreActive || undefined}
          aria-expanded={moreOpen}
          aria-label={t('mobileNavMoreLabel')}
          onClick={() => setMoreOpen((value) => !value)}
        >
          <MoreHorizontal size={20} aria-hidden="true" />
          {t('mobileNavMore')}
        </button>
        {moreOpen && (
          <div className={styles.mobileMoreSheet} role="group" aria-label={t('mobileNavMoreLabel')}>
            {rest.map(({ key, message, icon: Icon, href }) => (
              <Link
                key={key}
                href={href}
                prefetch={false}
                className={styles.mobileMoreItem}
                lang={locale}
                aria-current={key === active ? 'page' : undefined}
                onClick={() => setMoreOpen(false)}
              >
                <Icon size={18} aria-hidden="true" />
                {t(message)}
              </Link>
            ))}
            {/* Mobile 1 top bar stays brand, search, bell and avatar: the
                theme and sign-out controls live here as labelled rows
                instead of crowding the bar as extra circles. They are the
                same actions the account menu runs. */}
            <Link
              href="/contact"
              prefetch={false}
              className={styles.mobileMoreItem}
              lang={locale}
              onClick={() => setMoreOpen(false)}
            >
              <CircleHelp size={18} aria-hidden="true" />
              {t('helpSupport')}
            </Link>
            <button
              type="button"
              className={`${styles.mobileMoreItem} ${styles.mobileMoreAction}`}
              lang={locale}
              onClick={onToggleTheme}
            >
              {theme === 'dark' ? (
                <Sun size={18} aria-hidden="true" />
              ) : (
                <Moon size={18} aria-hidden="true" />
              )}
              {theme === 'dark' ? t('switchLight') : t('switchDark')}
            </button>
            <button
              type="button"
              className={`${styles.mobileMoreItem} ${styles.mobileMoreAction}`}
              lang={locale}
              disabled={signOutPending}
              onClick={() => {
                setMoreOpen(false);
                onSignOut();
              }}
            >
              <LogOut size={18} aria-hidden="true" />
              {t('signOut')}
            </button>
          </div>
        )}
      </nav>
    </div>
  );
}

export function DashboardTopbar({
  theme,
  onToggleTheme,
  identity,
  onSignOut,
  signOutPending,
}: {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  identity?: string;
  onSignOut: () => void;
  signOutPending: boolean;
}) {
  const locale = useInterfaceLocale();
  const t = (key: Parameters<typeof localizedText>[1]) => localizedText(locale, key);
  return (
    <header className={styles.topbar} lang={locale}>
      {/* Mobile 1 top bar: brand left, bell and avatar right. The brand is
          shown only where the sidebar is hidden or collapsed to a rail. */}
      <span className={styles.topbarBrand}>
        <BrandLogo compact />
      </span>
      {/* Muse 5 topbar search with the ⌘K chip: opens the real command
          palette over workspace routes (same as Ctrl/Cmd+K), never an
          inert search box. */}
      <button
        type="button"
        className={styles.topbarSearch}
        lang={locale}
        aria-label={t('paletteTitle')}
        title={t('paletteTitle')}
        onClick={() => window.dispatchEvent(new Event(OPEN_COMMAND_PALETTE_EVENT))}
      >
        <Search size={15} aria-hidden="true" />
        <span>{t('searchJobs')}</span>
        <kbd className={styles.topbarKbd} aria-hidden="true">
          ⌘K
        </kbd>
      </button>
      <div className={styles.topbarActions}>
        <NotificationCenter key={identity ?? 'signed-in'} />
        {/* Muse 5 top bar ends bell, avatar, name/role and a chevron: theme
            and sign-out are labelled rows in the account menu the chevron
            opens (the same handlers the old utility circles ran), never
            extra circles and never a faked location selector. Below 768px
            the same actions also stay in the More sheet. */}
        <details className={styles.accountControl}>
          <summary
            className={styles.topbarAccount}
            aria-label={t('accountMenu')}
            title={t('accountMenu')}
          >
            <ProfileAvatar identity={identity} />
            <span className={styles.topbarAccountText}>
              <span className={styles.topbarAccountName}>{t('topbarAccountName')}</span>
              <span className={styles.topbarAccountRole}>{t('topbarAccountRole')}</span>
            </span>
            <ChevronDown size={16} aria-hidden="true" className={styles.accountChevron} />
          </summary>
          <div className={styles.accountPanel} role="group" aria-label={t('accountMenu')}>
            <div className={styles.accountIdentity}>
              <span className={styles.accountIdentityEmail}>{identity ?? t('signedIn')}</span>
              <span className={styles.accountIdentityNote}>{t('privateWorkspace')}</span>
            </div>
            <Link href="/settings" prefetch={false} className={styles.accountItem}>
              <UserRound size={17} aria-hidden="true" />
              {t('settings')}
            </Link>
            <button
              type="button"
              className={styles.accountItem}
              lang={locale}
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? t('switchLight') : t('switchDark')}
            >
              {theme === 'dark' ? (
                <Sun size={17} aria-hidden="true" />
              ) : (
                <Moon size={17} aria-hidden="true" />
              )}
              {theme === 'dark' ? t('switchLight') : t('switchDark')}
            </button>
            <button
              type="button"
              className={styles.accountItem}
              lang={locale}
              onClick={onSignOut}
              disabled={signOutPending}
            >
              <LogOut size={17} aria-hidden="true" />
              {t('signOut')}
            </button>
          </div>
        </details>
      </div>
    </header>
  );
}
