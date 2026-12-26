'use client';

/**
 * Bridge workload summary — moderation cases plus the live operational queues.
 *
 * iter155 Phase 3. Same visual style as `FoundingMembersCard` (light card,
 * bold number, one-line subtitle). Each tile is clickable and filters the
 * SignalFeed below to that category via a `?category=<key>` URL param.
 *
 * Live refresh:
 *   - Polls /api/mcgs/bridge/summary every 30s.
 *   - Also refetches on every SSE Signal / Case event via subscribeToBridge.
 *
 * Categories: Event Approvals · Notice Approvals · Member Complaints ·
 *             Safety / Ban Reviews · App Feedback · Support Tickets.
 * Positive milestone signals are excluded from every tile count — the
 * backend returns them separately under ``milestones``.
 */

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { mcgsApi, subscribeToBridge, type BridgeSummary, type BridgeCategoryTile } from '@/lib/mcgs-api';
import { cmsApi, pendingGroupsApi, repliesApi } from '@/lib/cms-api';
import { enquiriesBadgeApi } from '@/lib/enquiries-badge-api';
import { inboxApi } from '@/lib/inbox-api';
import { resolveReviewedEventAlerts } from '@/lib/event-submission-bridge';
import { ENQUIRY_HANDLED_EVENT } from '@/lib/enquiry-handled';

// Glyph + subtle accent per tile — kept minimal so numbers dominate.
const TILE_STYLE: Record<string, { glyph: string; accent: string }> = {
  event_approvals:   { glyph: '📅', accent: '#EA580C' },
  notice_approvals:  { glyph: '📌', accent: '#0EA5E9' },
  member_complaints: { glyph: '⚑',  accent: '#DC2626' },
  safety_reviews:    { glyph: '🛡',  accent: '#7C3AED' },
  app_feedback:      { glyph: '💬', accent: '#059669' },
  support_tickets:   { glyph: '✉️',  accent: '#0F172A' },
};

function humaniseAge(seconds: number | null): string {
  if (seconds == null || seconds <= 0) return '';
  const m = Math.floor(seconds / 60);
  const h = Math.floor(m / 60);
  const d = Math.floor(h / 24);
  if (d >= 1) return `oldest ${d}d`;
  if (h >= 1) return `oldest ${h}h`;
  if (m >= 1) return `oldest ${m}m`;
  return `oldest <1m`;
}

// Read the underlying queues directly: these do not all produce Bridge cases.
const DIRECT_QUEUES = [
  { key: 'groups', label: 'Pending groups', href: '/admin/groups/pending', glyph: '👥', accent: '#0F766E', detail: 'Awaiting group approval', load: async () => (await pendingGroupsApi.list()).count },
  { key: 'submissions', label: 'Event submissions', href: '/admin/event-submissions', glyph: '📝', accent: '#EA580C', detail: 'Awaiting event approval', load: async () => (await cmsApi.listEventSubmissions('pending')).counts.pending },
  { key: 'inbox', label: 'Unread inbox', href: '/admin/inbox', glyph: '📧', accent: '#2563EB', detail: 'Unread messages', load: async () => (await inboxApi.unreadCount()).count },
  { key: 'enquiries', label: 'Enquiries', href: '/admin/enquiries', glyph: '📥', accent: '#0EA5E9', detail: 'Awaiting a response', load: async () => (await enquiriesBadgeApi.unreadCount()).count },
  { key: 'replies', label: 'Campaign replies', href: '/admin/replies', glyph: '💌', accent: '#7C3AED', detail: 'Awaiting a response', load: async () => (await repliesApi.unreadCount()).awaiting_count },
] as const;

type QueueState = { count: number | null; error: boolean };

export function BridgeCategoryTiles() {
  const [summary, setSummary] = useState<BridgeSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [eventSyncError, setEventSyncError] = useState<string | null>(null);
  const [queues, setQueues] = useState<Record<string, QueueState>>({});
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeKey = searchParams?.get('category') || null;

  useEffect(() => {
    let cancelled = false;
    let running = false;
    let lastInboxCheck = 0;

    const load = async () => {
      if (running) return;
      running = true;
      // Repair older alerts too, including decisions made before this sync existed.
      // Do this before reading the summary so completed reviews stop counting.
      try {
        const submissions = await cmsApi.listEventSubmissions();
        await resolveReviewedEventAlerts(submissions.items);
        if (!cancelled) setEventSyncError(null);
      } catch {
        if (!cancelled) setEventSyncError('Completed event reviews could not be synced with the Bridge. Their alerts may still appear; we will retry automatically.');
      }
      await Promise.all([
        (async () => {
          try {
            const s = await mcgsApi.bridgeSummary();
            if (!cancelled) { setSummary(s); setError(null); }
          } catch (e: any) {
            if (!cancelled) setError(e?.message || 'Could not load moderation queues');
          }
        })(),
        ...DIRECT_QUEUES.map(async queue => {
          // Preserve the Inbox's hourly automatic refresh cadence.
          if (queue.key === 'inbox' && Date.now() - lastInboxCheck < 60 * 60 * 1000) return;
          if (queue.key === 'inbox') lastInboxCheck = Date.now();
          try {
            const count = await queue.load();
            if (!Number.isFinite(count) || count < 0) throw new Error('Invalid queue count');
            if (!cancelled) setQueues(current => ({ ...current, [queue.key]: { count, error: false } }));
          } catch {
            // A failed request must never look like an empty queue.
            if (!cancelled) setQueues(current => ({ ...current, [queue.key]: { count: null, error: true } }));
          }
        }),
      ]);
      running = false;
    };

    const refreshVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const syncInbox = (event: Event) => {
      const count = (event as CustomEvent<number>).detail;
      if (!cancelled && Number.isFinite(count) && count >= 0) {
        setQueues(current => ({ ...current, inbox: { count, error: false } }));
      }
    };

    void load();
    const interval = window.setInterval(refreshVisible, 30_000);
    const unsub = subscribeToBridge(ev => {
      if (ev.type.startsWith('signal.') || ev.type.startsWith('case.')) void load();
    });
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener(ENQUIRY_HANDLED_EVENT, refreshVisible);
    window.addEventListener('friendplace:inbox-unread-count', syncInbox);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      unsub();
      window.removeEventListener('focus', refreshVisible);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener(ENQUIRY_HANDLED_EVENT, refreshVisible);
      window.removeEventListener('friendplace:inbox-unread-count', syncInbox);
    };
  }, []);

  const categories = summary?.categories ?? [];
  const milestones = summary?.milestones?.open ?? 0;
  const incomplete = !summary || !!error || DIRECT_QUEUES.some(queue => queues[queue.key]?.count == null);
  const waitingQueues = categories.filter(cat => cat.open > 0).length
    + DIRECT_QUEUES.filter(queue => (queues[queue.key]?.count ?? 0) > 0).length;

  // Sort all cards together so waiting work appears before empty queues.
  // Count queues, not items: an event submission can also have a Bridge case.
  const cards = [
    ...DIRECT_QUEUES.map(queue => ({
      key: queue.key,
      count: queues[queue.key]?.count ?? null,
      content: <DirectQueueTile queue={queue} state={queues[queue.key]} />,
    })),
    ...categories.map(cat => ({
      key: cat.key,
      count: cat.open,
      content: <TileLink cat={cat} active={activeKey === cat.key} pathname={pathname} />,
    })),
  ].sort((a, b) => Number((b.count ?? 0) > 0) - Number((a.count ?? 0) > 0));

  return (
    <section aria-label="Bridge workload summary" style={wrap}>
      <div style={headerRow}>
        <div>
          <div style={eyebrow}>What needs your attention</div>
          <div style={heading}>
            {waitingQueues > 0
              ? `${waitingQueues} queue${waitingQueues === 1 ? '' : 's'} need${waitingQueues === 1 ? 's' : ''} your attention.`
              : incomplete ? 'Checking your queues…' : 'Nothing needs your attention right now.'}
          </div>
          {milestones > 0 && (
            <div style={milestonesNote}>
              {milestones} positive milestone{milestones === 1 ? '' : 's'} — informational only.
            </div>
          )}
          {error && <div role="status" style={errorNote}>{error}</div>}
          {eventSyncError && <div role="status" style={errorNote}>{eventSyncError}</div>}
          {DIRECT_QUEUES.some(queue => queues[queue.key]?.error) && (
            <div role="status" style={errorNote}>Some queue counts are unavailable. Open the queue to check; we will retry automatically.</div>
          )}
        </div>
      </div>
      <div style={grid}>
        {cards.map(card => <div key={card.key}>{card.content}</div>)}
      </div>
    </section>
  );
}

function DirectQueueTile({ queue, state }: {
  queue: typeof DIRECT_QUEUES[number]; state?: QueueState;
}) {
  const count = state?.count ?? null;
  const waiting = count !== null && count > 0;
  return (
    <Link href={queue.href} style={{
      ...tile,
      borderColor: waiting ? queue.accent : '#E2E8F0',
      background: waiting ? '#F0FDFA' : '#FFFFFF',
    }}>
      <div style={tileTop}>
        <span aria-hidden style={{ fontSize: 22, lineHeight: 1 }}>{queue.glyph}</span>
        <span style={{ ...tileLabel, color: queue.accent }}>{queue.label}</span>
      </div>
      <div style={{ ...tileCount, color: waiting ? '#0F172A' : '#94A3B8' }}>
        {count ?? '—'}
      </div>
      <div style={tileSub}>
        {state?.error ? 'Unable to check — open queue' : count === null ? 'Checking…' : waiting ? queue.detail : 'All clear'}
      </div>
    </Link>
  );
}

function TileLink({
  cat, active, pathname,
}: { cat: BridgeCategoryTile; active: boolean; pathname: string | null }) {
  const style = TILE_STYLE[cat.key] || { glyph: '•', accent: '#0F172A' };
  const zero = cat.open === 0;
  const url = active
    ? (pathname || '/admin/bridge')
    : `${pathname || '/admin/bridge'}?category=${cat.key}`;

  // iter156 drill-down (Garry, 7 Aug 2026): the tile is a real
  // <Link> so keyboard / middle-click / open-in-new-tab all still
  // work, but on a plain left-click we also nudge the Signal Feed
  // into view immediately — the feed lives below Morning Briefing
  // and the CRM card so, without this, the URL updated but the
  // filtered result stayed off-screen and admins thought the tile
  // was inert. `scroll={false}` disables Next's default top-scroll
  // so our targeted scroll wins.
  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // Respect modifier keys and non-primary buttons — those should
    // behave like a normal link (new tab / new window).
    if (e.defaultPrevented) return;
    if (e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    // Defer to next tick so the client-side navigation commits
    // first; then the feed is already re-fetching for the new
    // category and our scroll lands on the right anchor.
    window.setTimeout(() => {
      const el = typeof document !== 'undefined'
        ? document.getElementById('bridge-signal-feed')
        : null;
      if (!el) return;
      try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      catch { el.scrollIntoView(); }
    }, 30);
  };

  return (
    <Link
      href={url}
      scroll={false}
      onClick={handleClick}
      style={{
        ...tile,
        borderColor: active ? style.accent : '#E2E8F0',
        boxShadow: active
          ? `0 0 0 2px ${style.accent}22, 0 1px 3px rgba(15,23,42,0.06)`
          : '0 1px 3px rgba(15,23,42,0.04)',
      }}
      aria-pressed={active}
    >
      <div style={tileTop}>
        <span aria-hidden style={{ fontSize: 22, lineHeight: 1 }}>{style.glyph}</span>
        <span style={{ ...tileLabel, color: style.accent }}>{cat.label}</span>
      </div>
      <div style={{
        ...tileCount,
        color: zero ? '#94A3B8' : '#0F172A',
      }}>
        {cat.open}
      </div>
      <div style={tileSub}>
        {zero ? 'All clear' : humaniseAge(cat.oldest_waiting_seconds)}
      </div>
    </Link>
  );
}

// ── styles ────────────────────────────────────────────────────────────────
const wrap: React.CSSProperties = { marginBottom: 20 };
const headerRow: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end',
  marginBottom: 12, gap: 16, flexWrap: 'wrap',
};
const eyebrow: React.CSSProperties = {
  fontSize: 11, letterSpacing: 1.2, fontWeight: 700, color: '#64748B',
  textTransform: 'uppercase',
};
const heading: React.CSSProperties = {
  fontSize: 20, fontWeight: 800, color: '#0F172A', marginTop: 4,
  letterSpacing: '-0.01em',
};
const milestonesNote: React.CSSProperties = {
  fontSize: 12, color: '#64748B', marginTop: 4,
};
const errorNote: React.CSSProperties = {
  fontSize: 12, color: '#DC2626', marginTop: 4,
};
const grid: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
  gap: 12,
};
const tile: React.CSSProperties = {
  display: 'block',
  background: '#FFFFFF',
  border: '1px solid #E2E8F0',
  borderRadius: 14,
  padding: '14px 16px',
  textDecoration: 'none',
  color: 'inherit',
  transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
  minHeight: 108,
};
const tileTop: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6,
};
const tileLabel: React.CSSProperties = {
  fontSize: 12, fontWeight: 700, letterSpacing: 0.2,
};
const tileCount: React.CSSProperties = {
  fontSize: 30, fontWeight: 800, lineHeight: 1.1, marginTop: 2,
  fontVariantNumeric: 'tabular-nums',
};
const tileSub: React.CSSProperties = {
  fontSize: 11, color: '#94A3B8', fontWeight: 600, marginTop: 4,
};
