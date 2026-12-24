'use client';

/**
 * Members list — Slice 1 (MCGS Member Management)
 *
 * The single place to find any FriendPlace member. Search + status
 * filters, quick moderation-state chips, one-click into the profile
 * where every moderation action lives (behind the identity dialog).
 *
 * No destructive actions live on this list. Everything requiring
 * confirmation happens on the profile — that's the safeguard contract.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AdminShell } from '@/components/admin/AdminShell';
import { AskGeorgeAboutThis } from '@/components/mcgs/AskGeorgeAboutThis';
import { cmsApi, foundingMembersCrmApi, type MemberRow, type CRMFoundingMember } from '@/lib/cms-api';
import { MemberRowCard } from '@/components/members/MemberRowCard';

import OpenMargaretButton from '@/components/admin/OpenMargaretButton';

type StatusFilter = '' | 'real' | 'test' | 'banned' | 'suspended' | 'restricted' | 'founding' | 'regular' | 'demo' | 'admin';

const STATUS_OPTIONS: { value: StatusFilter; label: string; hint: string }[] = [
  { value: '',           label: 'All members',     hint: 'Everyone — real, test and demo accounts (labelled).' },
  { value: 'real',       label: 'Real members',    hint: 'Genuine members only (no test or demo accounts).' },
  { value: 'test',       label: 'Test members',    hint: 'QA / test-flagged accounts.' },
  { value: 'restricted', label: 'Restricted',      hint: 'Currently limited in-app.' },
  { value: 'suspended',  label: 'Suspended',       hint: 'Time-boxed suspension in effect.' },
  { value: 'banned',     label: 'Banned',          hint: 'Permanent — cannot sign in.' },
  { value: 'founding',   label: 'Founding Members', hint: 'Genuine app accounts with a Founding Member number.' },
  { value: 'regular',   label: 'Members (M-numbers)', hint: 'Genuine app accounts with a regular M-number.' },
  { value: 'demo',       label: 'Demo accounts',   hint: 'Seed / demo users.' },
  { value: 'admin',      label: 'Admins',          hint: 'Members with admin role.' },
];

const PAGE_SIZE = 25;
const GROUP_BATCH_SIZE = 100;

function isMemberGroup(m: MemberRow, group: 'founding' | 'regular'): boolean {
  // Use the actual app numbering, not CRM Joined status or the user role.
  if (group === 'founding') return m.membership_kind === 'founding' || /^#\d+$/.test(m.membership_number_display || '');
  return m.membership_kind === 'member' || /^M\d+$/i.test(m.membership_number_display || '');
}

export default function MembersPage() {
  const [view, setView] = useState<'app' | 'registered'>('app');
  const [rows, setRows] = useState<MemberRow[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<StatusFilter>('real');
  const [skip, setSkip] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (status === 'founding' || status === 'regular') {
        // The backend's 'founding' status is a role flag, not a member-number
        // grouping. Filter *all genuine app accounts* using their assigned
        // numbers so paging and counts reflect the full dataset.
        const all: MemberRow[] = [];
        let next = 0;
        while (true) {
          const batch = await cmsApi.listMembers({
            q: q.trim() || undefined,
            status: 'real',
            include_test: false,
            limit: GROUP_BATCH_SIZE,
            skip: next,
          });
          all.push(...batch.items);
          next += batch.items.length;
          if (!batch.items.length || next >= batch.total) break;
        }
        const filtered = all.filter(member => isMemberGroup(member, status));
        setTotal(filtered.length);
        setRows(filtered.slice(skip, skip + PAGE_SIZE));
      } else {
        const r = await cmsApi.listMembers({
          q: q.trim() || undefined,
          status: status || undefined,
          include_test: status === '' || status === 'test',
          limit: PAGE_SIZE,
          skip,
        });
        setRows(r.items);
        setTotal(r.total);
      }
    } catch (e: any) {
      setError(e?.message || 'Failed to load members');
    } finally {
      setLoading(false);
    }
  }, [q, status, skip]);

  useEffect(() => { load(); }, [load]);

  // Reset paging when the filter or query changes.
  useEffect(() => { setSkip(0); }, [q, status]);

  const showingRange = useMemo(() => {
    if (rows.length === 0) return null;
    return `${skip + 1}–${skip + rows.length}`;
  }, [rows.length, skip]);

  return (
    <AdminShell title="Members & registrations">
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 24 }}>
        {([{ key: 'app', label: 'App members' }, { key: 'registered', label: 'Registered, not on the app' }] as const).map(tab => (
          <button key={tab.key} type="button" aria-pressed={view === tab.key} onClick={() => setView(tab.key)}
            style={{ ...pagerBtn, padding: '14px 20px', fontWeight: 800, background: view === tab.key ? '#0F766E' : '#FFFFFF', color: view === tab.key ? '#FFFFFF' : '#0A2540' }}>
            {tab.label}
          </button>
        ))}
      </div>
      {view === 'registered' ? <RegisteredNotAppMembers /> : <>
      <p style={lede}>
        People with an actual app account. Genuine members are shown first; use the filters to view test or admin accounts. Search by name, email, handle or Member ID.
        Actions live inside the profile — always behind identity confirmation.
      </p>

      <div style={{ margin: '0 0 16px' }}><OpenMargaretButton /></div>

      <div style={filterRow}>
        <input
          type="search"
          placeholder="Search name, email, @handle, or Member ID…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ ...input, minWidth: 320, flex: 1 }}
        />

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as StatusFilter)}
          style={select}
          title={STATUS_OPTIONS.find((s) => s.value === status)?.hint}
        >
          {STATUS_OPTIONS.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>

        <div style={{ marginLeft: 'auto' }}>
          <AskGeorgeAboutThis
            label="Ask George"
            prompts={[
              'How many members joined in the last 7 days?',
              'Are there any repeat offenders I should look at?',
              'Which members have the most open reports right now?',
              'Show me any accounts that look unusual — new + already reported.',
              'Have we treated similar cases consistently in recent moderation actions?',
            ]}
          />
        </div>
      </div>

      <div style={metaBar}>
        <span>
          {loading ? 'Loading…' : (
            <>
              Showing <strong>{showingRange || '0'}</strong> of <strong>{total.toLocaleString()}</strong> member{total === 1 ? '' : 's'}
              {(q || status) ? <> matching <em>{q || STATUS_OPTIONS.find((s) => s.value === status)?.label || ''}</em></> : null}
            </>
          )}
        </span>
      </div>

      {error && <div style={errBanner}>{error}</div>}

      {!loading && !error && rows.length === 0 && (
        <div style={emptyBox}>
          <strong style={{ display: 'block', marginBottom: 4 }}>No matches.</strong>
          <span style={{ color: '#64748B', fontSize: 13 }}>
            Try clearing the filter or refining your search.
          </span>
        </div>
      )}

      {rows.length > 0 && (
        <div style={{ display: 'grid', gap: 8, marginTop: 12 }}>
          {rows.map((m) => (
            <Link
              key={m.id}
              href={`/admin/members/${encodeURIComponent(m.id)}`}
              style={{ textDecoration: 'none', color: 'inherit' }}
            >
              <MemberRowCard member={m} />
            </Link>
          ))}
        </div>
      )}

      {total > PAGE_SIZE && (
        <div style={pager}>
          <button
            type="button"
            disabled={skip <= 0}
            onClick={() => setSkip(Math.max(0, skip - PAGE_SIZE))}
            style={pagerBtn}
          >
            ← Previous
          </button>
          <span style={{ color: '#64748B', fontSize: 13 }}>
            Page {Math.floor(skip / PAGE_SIZE) + 1} of {Math.max(1, Math.ceil(total / PAGE_SIZE))}
          </span>
          <button
            type="button"
            disabled={skip + PAGE_SIZE >= total}
            onClick={() => setSkip(skip + PAGE_SIZE)}
            style={pagerBtn}
          >
            Next →
          </button>
        </div>
      )}
      </>}
    </AdminShell>
  );
}


type RegistrationAppState = 'app' | 'registered' | 'review';
const normaliseEmail = (email?: string) => (email || '').trim().toLowerCase();

// CRM invitation/Joined status is not evidence of an app account.
function registrationAppState(registration: CRMFoundingMember, appEmails: Set<string>): RegistrationAppState {
  const email = normaliseEmail(registration.email);
  if (!email || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return 'review';
  if (appEmails.has(email)) return 'app';
  // A manually joined record without an email match may use another address.
  if (registration.status === 'joined') return 'review';
  return 'registered';
}

function RegisteredNotAppMembers() {
  const [snapshot, setSnapshot] = useState<{ registrations: CRMFoundingMember[]; emails: Set<string>; appCount: number; checkedAt: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [foundersOnly, setFoundersOnly] = useState(false);
  const [showReview, setShowReview] = useState(false);
  const [page, setPage] = useState(1);
  const request = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = ++request.current;
    setLoading(true);
    setError(null);
    // Hide the old result if a fresh comparison fails.
    setSnapshot(null);
    try {
      const appAccounts: MemberRow[] = [];
      const seen = new Set<string>();
      let next = 0;
      while (true) {
        const batch = await cmsApi.listMembers({ status: 'real', include_test: false, limit: 100, skip: next });
        if (!Number.isFinite(batch.total) || !Array.isArray(batch.items)) throw new Error('The app member list could not be verified.');
        if (batch.total === 0 && next === 0) break;
        if (!batch.items.length || batch.items.some(member => !member.id || seen.has(member.id))) {
          throw new Error('The app member list is incomplete. Please refresh before using this list.');
        }
        batch.items.forEach(member => seen.add(member.id));
        appAccounts.push(...batch.items);
        next += batch.items.length;
        if (next >= batch.total) break;
      }
      const registrations = await foundingMembersCrmApi.list({ limit: 5000 });
      if (!Array.isArray(registrations.rows) || !Number.isFinite(registrations.count) || registrations.rows.length < registrations.count) {
        throw new Error('The registration list is incomplete. Please use CRM Status Sync to review it.');
      }
      const emails = new Set(appAccounts.map(member => normaliseEmail(member.email)).filter(Boolean));
      if (requestId === request.current) setSnapshot({ registrations: registrations.rows, emails, appCount: appAccounts.length, checkedAt: new Date().toISOString() });
    } catch (err: any) {
      if (requestId === request.current) setError(err?.message || 'Could not compare registrations with app accounts.');
    } finally {
      if (requestId === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); return () => { request.current += 1; }; }, [refresh]);
  useEffect(() => { setPage(1); }, [query, foundersOnly, showReview]);

  const classified = (snapshot?.registrations || []).map(registration => ({
    registration, state: registrationAppState(registration, snapshot!.emails),
  }));
  const unmatched = classified.filter(item => item.state === 'registered');
  const review = classified.filter(item => item.state === 'review');
  const wanted = query.trim().toLowerCase();
  const filtered = (showReview ? review : unmatched).map(item => item.registration).filter(registration => {
    const founder = typeof registration.founder_number === 'number' && registration.founder_number >= 1 && registration.founder_number <= 250;
    if (foundersOnly && !founder) return false;
    return !wanted || [registration.first_name, registration.last_name, registration.email, registration.member_number_display, String(registration.founder_number || '')].some(value => (value || '').toLowerCase().includes(wanted));
  });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <section aria-label="Website registrations without a matching app account">
      <p style={lede}>
        Website registrations with no matching genuine app account at their registered email address.
        Someone who used a different email may need linking — check before sending an invitation.
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <button type="button" style={pagerBtn} onClick={() => { setShowReview(false); setPage(1); }} aria-pressed={!showReview}>
          Registered, not on the app {snapshot ? `(${unmatched.length})` : ''}
        </button>
        <button type="button" style={pagerBtn} onClick={() => { setShowReview(true); setPage(1); }} aria-pressed={showReview}>
          Needs checking {snapshot ? `(${review.length})` : ''}
        </button>
        <button type="button" style={pagerBtn} disabled={loading} onClick={() => void refresh()}>
          {loading ? 'Checking app accounts…' : 'Refresh comparison'}
        </button>
      </div>
      {snapshot && <p style={{ color: '#64748B', fontSize: 13, marginBottom: 16 }}>
        Compared with {snapshot.appCount} genuine app accounts. Last checked {new Date(snapshot.checkedAt).toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })} (Sydney time).
        {' '}Invitation and opt-out preferences stay separate from app membership.
      </p>}
      <div style={filterRow}>
        <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search name, email or member number…" aria-label="Search registrations" style={{ ...input, flex: 1 }} />
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#0A2540' }}>
          <input type="checkbox" checked={foundersOnly} onChange={event => setFoundersOnly(event.target.checked)} /> Founding Members only
        </label>
      </div>
      {error && <div role="alert" style={errBanner}>{error}</div>}
      {loading && <p style={metaBar}>Comparing the complete app and website lists…</p>}
      {snapshot && <p style={metaBar}>{filtered.length} registration{filtered.length === 1 ? '' : 's'} {showReview ? 'need checking' : 'without a matching app account'}.</p>}
      <div style={{ display: 'grid', gap: 10 }}>
        {visible.map(registration => {
          const founder = typeof registration.founder_number === 'number' && registration.founder_number >= 1 && registration.founder_number <= 250;
          return <article key={registration.id} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12, padding: 18, overflowWrap: 'anywhere' }}>
            <strong style={{ color: '#0A2540' }}>{[registration.first_name, registration.last_name].filter(Boolean).join(' ') || 'Website registration'}</strong>
            {founder && <span style={{ marginLeft: 12, color: '#0F766E', fontWeight: 700 }}>🌟 Founding Member #{String(registration.founder_number).padStart(4, '0')}</span>}
            {!founder && registration.member_number_display && <span style={{ marginLeft: 12, color: '#64748B' }}>{registration.member_number_display}</span>}
            <div style={{ color: '#475569', marginTop: 6 }}>{registration.email || 'Email missing'}</div>
            <div style={{ color: '#92400E', fontSize: 13, marginTop: 6 }}>{showReview ? 'App membership needs checking — no reliable email match.' : 'No app account matched to this registered email.'}</div>
            {registration.status === 'opted_out' && <div style={{ color: '#B91C1C', fontWeight: 700, fontSize: 13, marginTop: 6 }}>Opted out — do not contact.</div>}
          </article>;
        })}
      </div>
      {snapshot && !filtered.length && <div style={emptyBox}>No registrations in this view.</div>}
      {pages > 1 && <div style={pager}>
        <button type="button" style={pagerBtn} disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>← Previous</button>
        <span>Page {currentPage} of {pages}</span>
        <button type="button" style={pagerBtn} disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Next →</button>
      </div>}
      <p style={{ marginTop: 20, fontSize: 14 }}><Link href="/admin/crm/founding-members">Open registration records and account linking →</Link></p>
    </section>
  );
}

// ─── styles ────────────────────────────────────────────────────────────
const lede: React.CSSProperties = { color: '#475569', marginTop: -8, marginBottom: 20, maxWidth: 780, lineHeight: 1.55 };
const filterRow: React.CSSProperties = { display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 };
const input: React.CSSProperties = { padding: '9px 12px', border: '1px solid #CBD5E1', borderRadius: 8, fontSize: 14, background: '#FFFFFF' };
const select: React.CSSProperties = { ...input, minWidth: 180, cursor: 'pointer' };
const metaBar: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '16px 0 4px', color: '#64748B', fontSize: 13 };
const errBanner: React.CSSProperties = { background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FCA5A5', padding: '10px 14px', borderRadius: 8, fontSize: 14, marginTop: 12 };
const emptyBox: React.CSSProperties = { background: '#FFFFFF', border: '1px dashed #CBD5E1', borderRadius: 12, padding: '32px 20px', textAlign: 'center', marginTop: 16 };
const pager: React.CSSProperties = { display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'center', marginTop: 20 };
const pagerBtn: React.CSSProperties = { padding: '8px 14px', background: '#FFFFFF', color: '#0F172A', border: '1px solid #CBD5E1', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' };
