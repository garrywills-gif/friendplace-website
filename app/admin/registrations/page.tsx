'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AdminShell } from '@/components/admin/AdminShell';
import { cmsApi, foundingMembersCrmApi, type MemberRow, type CRMFoundingMember } from '@/lib/cms-api';

const PAGE_SIZE = 25;

export default function RegistrationsPage() {
  return <AdminShell title="Registrations"><RegisteredNotAppMembers /></AdminShell>;
}

type RegistrationAppState = 'app' | 'registered' | 'review';
const normaliseEmail = (email?: string) => (email || '').trim().toLowerCase();

// CRM invitation/Joined status is not evidence of an app account.
function registrationAppState(registration: CRMFoundingMember, appEmails: Set<string>): RegistrationAppState {
  const email = normaliseEmail(registration.email);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'review';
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
  const [registrationView, setRegistrationView] = useState<'unmatched' | 'all' | 'review'>('unmatched');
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
  useEffect(() => { setPage(1); }, [query, foundersOnly, registrationView]);

  const classified = (snapshot?.registrations || []).map(registration => ({
    registration, state: registrationAppState(registration, snapshot!.emails),
  }));
  const unmatched = classified.filter(item => item.state === 'registered');
  const review = classified.filter(item => item.state === 'review');
  const wanted = query.trim().toLowerCase();
  const selected = registrationView === 'all' ? classified : registrationView === 'review' ? review : unmatched;
  const filtered = selected.map(item => item.registration).filter(registration => {
    const founder = typeof registration.founder_number === 'number' && registration.founder_number >= 1 && registration.founder_number <= 250;
    if (foundersOnly && !founder) return false;
    return !wanted || [registration.first_name, registration.last_name, registration.email, registration.member_number_display, String(registration.founder_number || '')].some(value => (value || '').toLowerCase().includes(wanted));
  });
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <section aria-label="Website registrations and app account comparison">
      <p style={lede}>
        People who registered their interest on the website. This comparison checks their registered email against genuine app accounts.
        A missing match can mean they used a different email in the app; it does not prove they have never joined.
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <button type="button" style={pagerBtn} onClick={() => setRegistrationView('all')} aria-pressed={registrationView === 'all'}>
          All website registrations {snapshot ? `(${classified.length})` : ''}
        </button>
        <button type="button" style={pagerBtn} onClick={() => setRegistrationView('unmatched')} aria-pressed={registrationView === 'unmatched'}>
          No matching app account {snapshot ? `(${unmatched.length})` : ''}
        </button>
        <button type="button" style={pagerBtn} onClick={() => setRegistrationView('review')} aria-pressed={registrationView === 'review'}>
          Check registration details {snapshot ? `(${review.length})` : ''}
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
      {snapshot && <p style={metaBar}>{filtered.length} registration{filtered.length === 1 ? '' : 's'} {registrationView === 'review' ? 'need their details checked' : registrationView === 'all' ? 'on the website list' : 'without a matching app account'}.</p>}
      <div style={{ display: 'grid', gap: 10 }}>
        {visible.map(registration => {
          const founder = typeof registration.founder_number === 'number' && registration.founder_number >= 1 && registration.founder_number <= 250;
          return <article key={registration.id} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12, padding: 18, overflowWrap: 'anywhere' }}>
            <strong style={{ color: '#0A2540' }}>{[registration.first_name, registration.last_name].filter(Boolean).join(' ') || 'Website registration'}</strong>
            {founder && <span style={{ marginLeft: 12, color: '#0F766E', fontWeight: 700 }}>🌟 Founding Member #{String(registration.founder_number).padStart(4, '0')}</span>}
            {!founder && registration.member_number_display && <span style={{ marginLeft: 12, color: '#64748B' }}>{registration.member_number_display}</span>}
            <div style={{ color: '#475569', marginTop: 6 }}>{registration.email || 'Email missing'}</div>
            <div style={{ color: '#92400E', fontSize: 13, marginTop: 6 }}>{registrationAppState(registration, snapshot!.emails) === 'app'
              ? 'App member — the registered email matches an app account.'
              : !normaliseEmail(registration.email)
                ? 'Email is missing. Add or confirm the registered email before matching.'
                : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normaliseEmail(registration.email))
                  ? 'The registered email is not valid. Check the address for a typo.'
                  : registration.status === 'joined'
                    ? 'CRM says Joined, but this email has no matching app account. Check whether they joined with another email.'
                    : 'No app account found at this email. They may still have joined using a different address.'}</div>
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
      <p style={{ marginTop: 20, fontSize: 14 }}><Link href="/admin/crm/founding-members">Manage Founding Member records and account linking →</Link></p>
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
