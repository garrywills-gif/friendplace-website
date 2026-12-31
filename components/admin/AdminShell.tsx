'use client';

import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import { useEffect, useRef, useState, Fragment, type ReactNode } from 'react';
import { clearAuth, getAdmin, isAuthed, type CmsAdmin } from '@/lib/cms-auth';
import { cmsApi, repliesApi, pendingGroupsApi } from '@/lib/cms-api';
import { enquiriesBadgeApi } from '@/lib/enquiries-badge-api';
import { inboxApi } from '@/lib/inbox-api';
import { ENQUIRY_HANDLED_EVENT } from '@/lib/enquiry-handled';
import { AskGeorgeBar } from '@/components/mcgs/AskGeorgeBar';
import { GeorgeButterfly } from '@/components/george/GeorgeButterfly';
import { GeorgeButterflyMark } from '@/components/george/GeorgeButterflyMark';

/**
 * Sidebar structure — grouped by domain. Items marked `soon: true`
 * light up a small "Soon" pill so admins can see the migration
 * roadmap without needing to open the audit doc. Each of those routes
 * points at a real placeholder page that explains what's coming.
 */
type NavItem = {
  href: string;
  label: string;
  icon: string;
  badgeKey?: 'submissions' | 'replies' | 'enquiries' | 'inbox' | 'groups';
  soon?: boolean;
  alsoActive?: string[];
  exact?: boolean;
  external?: boolean;
};

type NavGroup = { label: string; items: NavItem[] };

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Mission Control',
    items: [
      { href: '/admin/bridge',    label: 'The Bridge',           icon: '🌉' },
      { href: '/admin/george',    label: "George's Workspace",   icon: '🦋' },
      { href: '/admin/inbox',     label: 'Inbox',                 icon: '📧', badgeKey: 'inbox' },
      { href: '/admin/enquiries',            label: 'Enquiries',        icon: '📥', badgeKey: 'enquiries' },
    ],
  },
  {
    label: 'App Mission Control',
    items: [
      { href: '/admin/moments',          label: 'SAM',                  icon: '✨' },
      { href: '/admin/notice-board',     label: 'Notice Board',         icon: '📰' },
      { href: '/admin/events',           label: 'Local Events',               icon: '📅' },
      { href: '/admin/event-submissions',label: 'Event submissions',    icon: '📝', badgeKey: 'submissions' },
      { href: '/admin/groups',           label: 'All groups',           icon: '👥', exact: true },
      { href: '/admin/groups-mod',       label: 'Group Posts',          icon: '👥' },
      { href: '/admin/groups/pending',   label: 'Pending groups',       icon: '👥', badgeKey: 'groups' },
      { href: '/admin/cafe',             label: 'FP Café Messages',     icon: '☕' },
      { href: '/admin/reports',          label: 'Moderation',           icon: '🚩' },
      { href: '/admin/support',          label: 'Support',              icon: '💬', soon: true },
      { href: '/admin/announcements',    label: 'Announcements',        icon: '📣' },
    ],
  },
  {
    label: 'Members',
    items: [
      { href: '/admin/crm/founding-members', label: 'Founding Members', icon: '🌟' },
      { href: '/admin/crm-sync', label: 'CRM Status Sync', icon: '🔄' },
      { href: '/admin/members',              label: 'App members', icon: '👤' },
      { href: '/admin/registrations',        label: 'Registrations', icon: '📋' },
    ],
  },
  {
    label: 'Outreach',
    items: [
      { href: '/admin/crm',       label: 'CRM',       icon: '🧭', exact: true },
      { href: '/admin/campaigns', label: 'Campaigns', icon: '📮' },
      { href: '/admin/replies',   label: 'Replies',   icon: '💌', badgeKey: 'replies' },
      { href: '/admin/segments',  label: 'Segments',  icon: '🦋' },
      { href: '/admin/flyers',    label: 'Marketing', icon: '🖨️' },
    ],
  },
  {
    label: 'Website',
    items: [
      { href: '/admin/home',             label: 'Home page',        icon: '🏠' },
      { href: 'https://vercel.com/friend-place/friendplace-website/analytics', label: 'Website visitors', icon: '📊', external: true },
      { href: '/admin/about',            label: 'About page',       icon: 'ℹ️' },
      { href: '/admin/faqs',             label: 'FAQs',             icon: '❓' },
      { href: '/admin/success-stories',  label: 'Success stories',  icon: '📖' },
      { href: '/admin/founding-members', label: 'Founders showcase', icon: '🌱' },
      { href: '/admin/media',            label: 'Media library',    icon: '🖼️' },
      { href: '/admin/emails',           label: 'Email templates',  icon: '✉️' },
    ],
  },
  {
    label: 'Insights',
    items: [
      { href: '/admin/analytics',        label: 'Analytics',        icon: '📈', soon: true },
      { href: '/admin/audit-log',        label: 'Audit log',        icon: '🧾' },
    ],
  },
  {
    label: 'The Engine Room',
    items: [
      { href: '/admin/app-release-centre', label: 'App Release Centre', icon: '📱' },
      { href: '/admin/member-backups',       label: 'Members Backup',   icon: '🗄️' },
      { href: '/admin/server-health',       label: 'Server Health',     icon: '🩺' },
      { href: '/admin/system-health',    label: 'System health',    icon: '🩺' },
      { href: '/admin/app-health', label: 'App Health', icon: '🦋' },
    ],
  },
  {
    label: 'System',
    items: [
      { href: '/admin/knowledge',        label: 'Knowledge',        icon: '📚' },
      { href: '/admin/launch',           label: 'Launch',           icon: '🚀' },
      { href: '/admin/security',         label: 'Security',         icon: '🛡️' },
      { href: '/admin/admins',           label: 'Admins',           icon: '👑' },
      { href: '/admin/settings',         label: 'Settings',         icon: '⚙️', soon: true },
      { href: '/admin/group-reset',      label: 'Groups Reset',     icon: '🧹' },
      { href: '/admin/dashboard',        label: 'Dashboard (legacy)', icon: '📊' },
    ],
  },
];

// Keep sidebar position only during client-side MCGS navigation.
// A full browser reload or fresh visit starts at the top instead of
// reviving an old sessionStorage position from hours or days ago.
let sidebarScrollPosition = 0;

// Flat view retained for the pending-submissions badge lookup below.
const NAV: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

/**
 * Sidebar-shell layout used by every protected /admin page.
 * Also guards the route: if the token is missing or invalid, kicks the
 * user back to /admin/login.
 */
export function AdminShell({ children, title }: { children: ReactNode; title?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const navRef = useRef<HTMLElement | null>(null);
  const [ready, setReady] = useState(false);
  const [admin, setLocalAdmin] = useState<CmsAdmin | null>(null);
  const [pendingSubmissions, setPendingSubmissions] = useState<number>(0);
  const [unreadReplies, setUnreadReplies] = useState<number>(0);
  const [unreadEnquiries, setUnreadEnquiries] = useState<number>(0);
  const [unreadInbox, setUnreadInbox] = useState<number>(0);
  const [inboxRefreshing, setInboxRefreshing] = useState(false);
  const inboxRefreshRef = useRef<(() => void) | null>(null);
  const [pendingGroups, setPendingGroups] = useState<number>(0);

  useEffect(() => {
    (async () => {
      if (!isAuthed()) { router.replace('/admin/login'); return; }
      try {
        const me = await cmsApi.me();
        setLocalAdmin(me);
      } catch {
        clearAuth();
        router.replace('/admin/login');
        return;
      }
      setReady(true);
    })();
     
  }, []);

  // Preserve scroll while moving between admin pages, but reset on a
  // fresh page load (when this module is initialised again).
  useEffect(() => {
    if (!ready || !navRef.current) return;
    navRef.current.scrollTop = sidebarScrollPosition;
  }, [ready]);

  // Refresh sidebar badges whenever the route changes so admins see an
  // up-to-date count after handling an enquiry, reply or submission.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await cmsApi.listEventSubmissions('pending');
        if (!cancelled) setPendingSubmissions(res.counts?.pending ?? 0);
      } catch {
        // Silent fail — badge just stays at last known value.
      }
      try {
        const res = await repliesApi.unreadCount();
        if (!cancelled) setUnreadReplies(res.unread_count ?? 0);
      } catch {
        // Silent fail — replies badge stays at last known value.
      }
      try {
        const res = await enquiriesBadgeApi.unreadCount();
        if (!cancelled) setUnreadEnquiries(res.count ?? 0);
      } catch {
        // Silent fail — enquiries badge stays at last known value.
      }
      try {
        const res = await pendingGroupsApi.list();
        if (!cancelled) setPendingGroups(res.count ?? 0);
      } catch {
        // Silent fail — pending group badge retains its last known value.
      }
    })();
    return () => { cancelled = true; };
  }, [ready, pathname]);

  // Inbox messages can arrive while the admin stays on the same page. Keep the
  // navigator Inbox badge live just like the Inbox page itself: refresh every
  // 60 minutes while visible, or on manual request.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;

    let running = false;
    const refreshInboxBadge = async () => {
      if (document.visibilityState !== 'visible' || running) return;
      running = true;
      setInboxRefreshing(true);
      try {
        const res = await inboxApi.unreadCount();
        if (!cancelled) setUnreadInbox(res.count ?? 0);
      } catch {
        // Preserve the last known Inbox badge value.
      } finally {
        running = false;
        if (!cancelled) setInboxRefreshing(false);
      }
    };
    const syncCount = (event: Event) => {
      const count = (event as CustomEvent<number>).detail;
      if (Number.isFinite(count)) setUnreadInbox(Math.max(0, count));
    };
    inboxRefreshRef.current = () => void refreshInboxBadge();
    void refreshInboxBadge();
    const timer = window.setInterval(refreshInboxBadge, 60 * 60 * 1000);
    window.addEventListener('friendplace:inbox-unread-count', syncCount);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      inboxRefreshRef.current = null;
      window.removeEventListener('friendplace:inbox-unread-count', syncCount);
    };
  }, [ready]);

  // Enquiry status changes happen without a route change. Listen for the
  // shared lifecycle event so the sidebar badge updates immediately instead
  // of waiting until the admin navigates somewhere else.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;

    const refreshEnquiriesBadge = async () => {
      try {
        const res = await enquiriesBadgeApi.unreadCount();
        if (!cancelled) setUnreadEnquiries(res.count ?? 0);
      } catch {
        // Silent fail — preserve the last known badge value.
      }
    };

    window.addEventListener(ENQUIRY_HANDLED_EVENT, refreshEnquiriesBadge);
    return () => {
      cancelled = true;
      window.removeEventListener(ENQUIRY_HANDLED_EVENT, refreshEnquiriesBadge);
    };
  }, [ready]);

  const signOut = () => {
    clearAuth();
    router.replace('/admin/login');
  };

  if (!ready) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F8FAFC', fontFamily: 'Public Sans, system-ui, sans-serif' }}>
        <p style={{ color: '#64748B' }}>Loading admin…</p>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: '#F8FAFC', fontFamily: 'Public Sans, system-ui, sans-serif', display: 'flex' }}>
      <aside style={sidebar}>
        <Link href="/admin/bridge" style={sidebarBrand}>
          <span style={{ display: 'inline-flex', width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <GeorgeButterflyMark size={40} />
          </span>
          <div>
            <div style={{ fontSize: 19, fontWeight: 900, color: '#FFFFFF', letterSpacing: '-0.01em' }}>FriendPlace</div>
            <div style={{ fontSize: 11, letterSpacing: '0.14em', color: '#5EEAD4', fontWeight: 800, textTransform: 'uppercase', marginTop: 2 }}>Mission Control</div>
          </div>
        </Link>

        {/* Quiet daily reminder — locked into the design language.
            "Every friendship begins with two people." is not a slogan;
            it is the guiding principle of FriendPlace. Every feature
            we build ultimately helps those two people find one
            another. Kept small, italic and low-contrast so it feels
            like a whisper rather than marketing copy.               */}
        <div style={sidebarCredo}>
          <span aria-hidden style={sidebarCredoRule} />
          Every friendship begins with two people.
        </div>

        <nav ref={navRef} onScroll={(event) => {
          sidebarScrollPosition = event.currentTarget.scrollTop;
        }} style={{ flex: 1, marginTop: 24, paddingBottom: 12, overflowY: 'auto' }}>
          {NAV_GROUPS.map((group) => (
            <div key={group.label} style={{ marginBottom: 14 }}>
              <div style={navGroupHeading}>{group.label}</div>
              {group.items.map((item) => {
                const active =
                  pathname === item.href ||
                  (!item.exact && (pathname?.startsWith(item.href + '/') ?? false)) ||
                  (item.alsoActive || []).some(p => pathname === p || (pathname?.startsWith(p + '/') ?? false));
                const badgeCount =
                  item.badgeKey === 'submissions'
                    ? pendingSubmissions
                    : item.badgeKey === 'replies'
                      ? unreadReplies
                      : item.badgeKey === 'enquiries'
                        ? unreadEnquiries
                        : item.badgeKey === 'inbox'
                          ? unreadInbox
                          : item.badgeKey === 'groups'
                            ? pendingGroups
                            : 0;
                return (
                  <Fragment key={item.href}>
                  <div style={item.badgeKey === 'inbox' ? { display: 'flex', alignItems: 'center', position: 'relative' } : undefined}>
                  <Link
                    href={item.href}
                    target={item.external ? '_blank' : undefined}
                    rel={item.external ? 'noopener noreferrer' : undefined}
                    className={`cms-nav-link${active ? ' cms-nav-link-active' : ''}`}
                    style={item.badgeKey === 'inbox' ? { ...navLink, flex: 1, minWidth: 0 } : navLink}
                    data-active={active ? '1' : '0'}
                  >
                    <span style={{
                      fontSize: 18,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: 22,
                      height: 22,
                    }}>
                      {item.icon === '🦋'
                        ? <GeorgeButterflyMark size={22} />
                        : item.icon}
                    </span>
                    <span style={{ flex: 1 }}>{item.label}{item.badgeKey === 'inbox' && <span aria-hidden style={{ display: 'inline-block', width: 30 }} />}</span>
                    {item.external && <span aria-label="opens in a new tab">↗</span>}
                    {item.soon && !active && <span style={soonPill}>Soon</span>}
                    {badgeCount > 0 && (
                      <span
                        aria-label={`${badgeCount} pending`}
                        style={navBadge}
                      >
                        {badgeCount > 99 ? '99+' : badgeCount}
                      </span>
                    )}
                  </Link>
                  {item.badgeKey === 'inbox' && (
                    <button type="button" disabled={inboxRefreshing} onClick={() => inboxRefreshRef.current?.()}
                      aria-label={inboxRefreshing ? 'Refreshing email count' : 'Refresh email count'}
                      title="Refresh email count"
                      style={{ position: 'absolute', left: 98, top: '50%', transform: 'translateY(-50%)', width: 28, height: 28, border: 0, borderRadius: 6, background: 'transparent', color: '#5EEAD4', fontSize: 20, lineHeight: 1, cursor: inboxRefreshing ? 'wait' : 'pointer', opacity: inboxRefreshing ? 0.5 : 1 }}>
                      <span aria-hidden>↻</span>
                    </button>
                  )}
                  </div>
                  </Fragment>
                );
              })}
            </div>
          ))}
        </nav>

        <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', padding: '16px 20px' }}>
          <div style={{ color: '#94A3B8', fontSize: 12, marginBottom: 4 }}>Signed in as</div>
          <div style={{ color: '#FFFFFF', fontWeight: 700, fontSize: 15, marginBottom: 12, wordBreak: 'break-word' }}>
            {admin?.display_name || admin?.email || 'Admin'}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Link
              href="/admin/account"
              className={`cms-footer-btn${(pathname === '/admin/account' || pathname?.startsWith('/admin/account/')) ? ' cms-footer-btn-active' : ''}`}
              style={{
                ...footerBtn,
                background: (pathname === '/admin/account' || pathname?.startsWith('/admin/account/')) ? 'rgba(94,234,212,0.15)' : 'transparent',
                borderColor: (pathname === '/admin/account' || pathname?.startsWith('/admin/account/')) ? '#5EEAD4' : 'rgba(255,255,255,0.2)',
                textDecoration: 'none',
              }}
              aria-label="Account settings"
            >
              <span aria-hidden style={{ fontSize: 14 }}>⚙️</span>
              <span>My account</span>
            </Link>
            <button onClick={signOut} className="cms-sign-out" style={{ ...footerBtn, cursor: 'pointer', flex: 1 }}>
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <main className="cms-main-col">
        <AskGeorgeBar />
        {/* Keep FriendPlace's published mission visible throughout MCGS. */}
        <div style={{ padding: '9px 28px', background: '#F0FDFA', borderBottom: '1px solid #CCFBF1', textAlign: 'center' }}>
          <span style={{ fontSize: 10, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.14em', color: '#0F766E', marginRight: 10 }}>Our mission</span>
          <span style={{ fontSize: 13, fontWeight: 650, color: '#0A2540', lineHeight: 1.5 }}>A warm, safe community for grown-ups who want to make new friends.</span>
        </div>
        <div className="cms-main-inner">
          {title && <h1 style={pageTitle}>{title}</h1>}
          {children}
        </div>
      </main>
      {/*
       * George's butterfly. Present on every authenticated admin page.
       * The arrival animation fires at most once per calendar day (with a
       * warmer welcome after ≥ 3 days away). After it lands he simply
       * rests in the corner, quietly keeping company.
       */}
      <GeorgeButterfly actorId={admin?.id} />
    </div>
  );
}

const sidebar: React.CSSProperties = {
  width: 240,
  flexShrink: 0,
  background: 'linear-gradient(180deg, #0A2540 0%, #0F2E52 100%)',
  color: '#FFFFFF',
  display: 'flex',
  flexDirection: 'column',
  padding: '24px 0 0',
  position: 'sticky',
  top: 0,
  alignSelf: 'flex-start',
  height: '100vh',
};
const sidebarBrand: React.CSSProperties = { display: 'flex', gap: 12, alignItems: 'center', padding: '0 20px', color: '#FFFFFF', textDecoration: 'none' };
const navLink: React.CSSProperties = { display: 'flex', gap: 12, alignItems: 'center', padding: '10px 20px', fontSize: 14, fontWeight: 700, textDecoration: 'none' };
const navGroupHeading: React.CSSProperties = {
  padding: '6px 20px 6px',
  fontSize: 10,
  letterSpacing: '0.12em',
  color: '#5EEAD4',
  textTransform: 'uppercase',
  fontWeight: 800,
  opacity: 0.75,
};
const soonPill: React.CSSProperties = {
  padding: '2px 7px',
  fontSize: 9,
  letterSpacing: '0.08em',
  textTransform: 'uppercase',
  color: '#0F172A',
  background: '#FBBF24',
  borderRadius: 999,
  fontWeight: 900,
};

/* -------------------------------------------------------------------------
 * The Credo
 * -------------------------------------------------------------------------
 * "Every friendship begins with two people." is the guiding star of
 * FriendPlace. Kept small, italic and gently faded so it reads as a
 * quiet daily reminder rather than marketing copy. Sits directly
 * beneath the Mission Control heading — the first thing every admin
 * sees, every time.
 * -------------------------------------------------------------------- */
const sidebarCredo: React.CSSProperties = {
  margin: '14px 20px 0',
  padding: '10px 0 4px',
  fontSize: 11.5,
  lineHeight: 1.5,
  fontStyle: 'italic',
  color: 'rgba(226, 232, 240, 0.68)',
  letterSpacing: '0.01em',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};
const sidebarCredoRule: React.CSSProperties = {
  display: 'block',
  width: 20,
  height: 1,
  background: 'rgba(94, 234, 212, 0.5)',
};
const navBadge: React.CSSProperties = {
  minWidth: 22,
  height: 22,
  padding: '0 7px',
  borderRadius: 999,
  background: 'linear-gradient(135deg, #F97316, #EF4444)',
  color: '#FFFFFF',
  fontSize: 11,
  fontWeight: 900,
  letterSpacing: '0.02em',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxShadow: '0 4px 12px rgba(249,115,22,0.4)',
};
const footerBtn: React.CSSProperties = {
  flex: 1,
  padding: '10px 12px',
  borderRadius: 10,
  border: '1px solid rgba(255,255,255,0.2)',
  background: 'transparent',
  color: '#FFFFFF',
  fontSize: 13,
  fontWeight: 700,
  display: 'inline-flex',
  gap: 6,
  alignItems: 'center',
  justifyContent: 'center',
};
const mainCol: React.CSSProperties = { flex: 1, minWidth: 0, width: '100%' };
const pageTitle: React.CSSProperties = { fontSize: 28, color: '#0A2540', fontWeight: 900, marginTop: 0, marginBottom: 24 };

// Reusable button/panel styles for admin editor pages.
export const adminStyles = {
  card: {
    background: '#FFFFFF',
    padding: 28,
    borderRadius: 20,
    border: '1px solid #E2E8F0',
    marginBottom: 24,
  } as React.CSSProperties,
  cardTitle: { fontSize: 18, color: '#0A2540', fontWeight: 800, marginTop: 0, marginBottom: 16 } as React.CSSProperties,
  helper: { color: '#64748B', fontSize: 13, marginTop: 6 } as React.CSSProperties,
  label: { display: 'block', fontSize: 13, fontWeight: 700, color: '#0A2540', marginBottom: 6 } as React.CSSProperties,
  input: {
    width: '100%',
    padding: '12px 14px',
    borderRadius: 12,
    border: '1.5px solid #CBD5E1',
    fontSize: 15,
    fontFamily: 'inherit',
    background: '#FFFFFF',
    color: '#0A2540',
    outline: 'none',
    boxSizing: 'border-box',
  } as React.CSSProperties,
  textarea: {
    width: '100%',
    padding: '12px 14px',
    borderRadius: 12,
    border: '1.5px solid #CBD5E1',
    fontSize: 15,
    fontFamily: 'inherit',
    background: '#FFFFFF',
    color: '#0A2540',
    outline: 'none',
    minHeight: 90,
    resize: 'vertical',
    boxSizing: 'border-box',
  } as React.CSSProperties,
  primaryBtn: {
    padding: '12px 22px',
    borderRadius: 12,
    border: 'none',
    background: 'linear-gradient(135deg, #14B8A6, #0EA5A0)',
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 800,
    cursor: 'pointer',
    boxShadow: '0 8px 20px rgba(20,184,166,0.25)',
  } as React.CSSProperties,
  ghostBtn: {
    padding: '10px 18px',
    borderRadius: 12,
    border: '1.5px solid #CBD5E1',
    background: '#FFFFFF',
    color: '#0A2540',
    fontSize: 14,
    fontWeight: 700,
    cursor: 'pointer',
  } as React.CSSProperties,
  dangerBtn: {
    padding: '10px 18px',
    borderRadius: 12,
    border: '1.5px solid rgba(239,68,68,0.3)',
    background: '#FFFFFF',
    color: '#B91C1C',
    fontSize: 13,
    fontWeight: 700,
    cursor: 'pointer',
  } as React.CSSProperties,
  toast: {
    position: 'fixed',
    bottom: 24,
    right: 24,
    padding: '14px 22px',
    borderRadius: 14,
    background: '#0A2540',
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 700,
    boxShadow: '0 12px 32px rgba(10,37,64,0.35)',
    zIndex: 1000,
  } as React.CSSProperties,
};
