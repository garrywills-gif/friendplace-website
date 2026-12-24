'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { loadCommunicationIndex, checkContactHistory, canSelectInvitation, invitationBlockReason, type ContactHistory, type CommunicationIndex } from '@/lib/registration-campaigns';
import { matchesEmailDates, compareEmailDates, type EmailDateFilter, type RecentEmailExclusion, type EmailDateSort } from '@/lib/registration-email-filters';
import { AdminShell } from '@/components/admin/AdminShell';
import { cmsApi, foundingMembersCrmApi, campaignsApi, type MemberRow, type CRMFoundingMember } from '@/lib/cms-api';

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
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionScope, setSelectionScope] = useState<'page' | 'all'>('page');
  const [selectingAll, setSelectingAll] = useState(false);
  const allSelectionLock = useRef(false);
  const selectionContext = useRef('');
  const [includePreviouslyEmailed, setIncludePreviouslyEmailed] = useState(false);
  const [mailIndex, setMailIndex] = useState<CommunicationIndex | null>(null);
  const [contactHistory, setContactHistory] = useState<Record<string, ContactHistory>>({});
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [creatingDraft, setCreatingDraft] = useState(false);
  const [createdDraftId, setCreatedDraftId] = useState<string | null>(null);
  const creationLock = useRef(false);
  const [snapshot, setSnapshot] = useState<{ registrations: CRMFoundingMember[]; emails: Set<string>; appCount: number; checkedAt: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [foundersOnly, setFoundersOnly] = useState(false);
  const [registrationView, setRegistrationView] = useState<'unmatched' | 'all' | 'review'>('unmatched');
  const [emailDateFilter, setEmailDateFilter] = useState<EmailDateFilter>('all');
  const [excludeRecent, setExcludeRecent] = useState<RecentEmailExclusion>('none');
  const [emailDateSort, setEmailDateSort] = useState<EmailDateSort>('registration');
  const [page, setPage] = useState(1);
  const request = useRef(0);

  const refresh = useCallback(async () => {
    const requestId = ++request.current;
    setLoading(true);
    setError(null);
    // Hide the old result if a fresh comparison fails.
    setSnapshot(null);
    setSelectedIds([]);
    setMailIndex(null);
    setContactHistory({});
    setHistoryError(null);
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
      const result = { registrations: registrations.rows, emails, appCount: appAccounts.length, checkedAt: new Date().toISOString() };
      if (requestId === request.current) setSnapshot(result);
      return result;
    } catch (err: any) {
      if (requestId === request.current) setError(err?.message || 'Could not compare registrations with app accounts.');
      return null;
    } finally {
      if (requestId === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); return () => { request.current += 1; }; }, [refresh]);
  useEffect(() => { setPage(1); }, [query, foundersOnly, registrationView, emailDateFilter, excludeRecent, emailDateSort]);
  useEffect(() => { setSelectedIds([]); setCreatedDraftId(null); setSelectionScope('page'); }, [query, foundersOnly, registrationView, includePreviouslyEmailed, emailDateFilter, excludeRecent, emailDateSort]);
  useEffect(() => { if (selectionScope === 'page') setSelectedIds([]); }, [page]);

  const classified = (snapshot?.registrations || []).map(registration => ({
    registration, state: registrationAppState(registration, snapshot!.emails),
  }));
  const unmatched = classified.filter(item => item.state === 'registered');
  const review = classified.filter(item => item.state === 'review');
  const wanted = query.trim().toLowerCase();
  const selected = registrationView === 'all' ? classified : registrationView === 'review' ? review : unmatched;
  const baseFiltered = selected.map(item => item.registration).filter(registration => {
    const founder = typeof registration.founder_number === 'number' && registration.founder_number >= 1 && registration.founder_number <= 250;
    if (foundersOnly && !founder) return false;
    return !wanted || [registration.first_name, registration.last_name, registration.email, registration.member_number_display, String(registration.founder_number || '')].some(value => (value || '').toLowerCase().includes(wanted));
  });
  selectionContext.current = JSON.stringify([snapshot?.checkedAt, query, foundersOnly, registrationView, includePreviouslyEmailed, emailDateFilter, excludeRecent, emailDateSort]);
  const requiresAllHistory = emailDateFilter !== 'all' || excludeRecent !== 'none' || emailDateSort !== 'registration';
  const pendingHistories = baseFiltered.filter(registration => !contactHistory[registration.id]).length;
  const historyDatesLoading = requiresAllHistory && pendingHistories > 0 && !historyError;
  const unavailableDates = baseFiltered.filter(registration => {
    const history = contactHistory[registration.id];
    return history && (history.error || (history.emailed && !history.sentAt));
  }).length;
  const dateNow = new Date();
  const filtered = historyDatesLoading ? [] : baseFiltered
    .filter(registration => matchesEmailDates(contactHistory[registration.id], emailDateFilter, excludeRecent, dateNow))
    .sort((a, b) => compareEmailDates(contactHistory[a.id], contactHistory[b.id], emailDateSort));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const historyScope = requiresAllHistory ? baseFiltered : visible;
  const historyScopeKey = historyScope.map(registration => registration.id).join('|');

  useEffect(() => {
    if (!snapshot) return;
    let cancelled = false;
    loadCommunicationIndex(snapshot.registrations)
      .then(index => { if (!cancelled) { setMailIndex(index); setHistoryError(null); } })
      .catch(error => { if (!cancelled) setHistoryError(error?.message || 'Email history is unavailable.'); });
    return () => { cancelled = true; };
  }, [snapshot]);

  useEffect(() => {
    if (!snapshot || !mailIndex) return;
    let cancelled = false;
    const missing = historyScope.filter(registration => !contactHistory[registration.id]);
    (async () => {
      for (let offset = 0; offset < missing.length; offset += 4) {
        const results = await Promise.all(missing.slice(offset, offset + 4).map(async registration => ({
          id: registration.id, history: await checkContactHistory(registration, mailIndex),
        })));
        if (cancelled) return;
        setContactHistory(current => ({ ...current, ...Object.fromEntries(results.map(result => [result.id, result.history])) }));
      }
    })();
    return () => { cancelled = true; };
  }, [snapshot, mailIndex, historyScopeKey]);

  const eligible = (registration: CRMFoundingMember) => !!snapshot && !loading && !creatingDraft && !selectingAll && !historyDatesLoading
    && matchesEmailDates(contactHistory[registration.id], emailDateFilter, excludeRecent, new Date())
    && canSelectInvitation(registration, snapshot.emails, contactHistory[registration.id], includePreviouslyEmailed);

  const selectBatch = (limit: number) => {
    if (allSelectionLock.current) return;
    setSelectionScope('page');
    const emails = new Set<string>();
    const ids: string[] = [];
    for (const registration of visible) {
      const email = normaliseEmail(registration.email);
      if (!eligible(registration) || emails.has(email)) continue;
      emails.add(email);
      ids.push(registration.id);
      if (ids.length >= limit) break;
    }
    setSelectedIds(ids);
    if (!ids.length) {
      const previous = visible.filter(registration => contactHistory[registration.id]?.emailed).length;
      setError(previous && !includePreviouslyEmailed
        ? 'These people have already been emailed. Tick “Include previously emailed people for a deliberate follow-up” above, then select your batch.'
        : 'No selectable people on this page yet. Check the reason beside each tick box, or wait for email history to finish.');
    } else setError(null);
  };
  const selectAllMatching = async () => {
    if (!snapshot || !mailIndex || loading || creatingDraft || allSelectionLock.current) return;
    allSelectionLock.current = true;
    setSelectingAll(true);
    setError(null);
    setSelectedIds([]);
    const context = selectionContext.current;
    const checked = { ...contactHistory };
    try {
      const missing = baseFiltered.filter(registration => !checked[registration.id]);
      for (let offset = 0; offset < missing.length; offset += 4) {
        const results = await Promise.all(missing.slice(offset, offset + 4).map(async registration => ({
          id: registration.id, history: await checkContactHistory(registration, mailIndex),
        })));
        if (context !== selectionContext.current) return;
        results.forEach(result => { checked[result.id] = result.history; });
        setContactHistory(current => ({ ...current, ...Object.fromEntries(results.map(result => [result.id, result.history])) }));
      }
      if (context !== selectionContext.current) return;
      const emails = new Set<string>();
      const ids: string[] = [];
      for (const registration of baseFiltered) {
        const email = normaliseEmail(registration.email);
        if (!canSelectInvitation(registration, snapshot.emails, checked[registration.id], includePreviouslyEmailed)
          || !matchesEmailDates(checked[registration.id], emailDateFilter, excludeRecent, new Date())
          || emails.has(email)) continue;
        emails.add(email);
        ids.push(registration.id);
      }
      setSelectionScope('all');
      setSelectedIds(ids);
      if (!ids.length) setError('No selectable recipients match these filters. Check email history, recent-email exclusions and the deliberate follow-up option.');
    } catch (error: any) {
      setError(error?.message || 'Could not select all matching recipients.');
    } finally {
      allSelectionLock.current = false;
      setSelectingAll(false);
    }
  };
  const toggleSelected = (registration: CRMFoundingMember) => {
    if (!eligible(registration)) return;
    setSelectedIds(current => {
      if (current.includes(registration.id)) return current.filter(id => id !== registration.id);
      const duplicate = snapshot?.registrations.some(row =>
        current.includes(row.id) && normaliseEmail(row.email) === normaliseEmail(registration.email));
      return duplicate ? current : [...current, registration.id];
    });
  };
  const createBatchDraft = async () => {
    if (creationLock.current || allSelectionLock.current || !selectedIds.length) return;
    creationLock.current = true;
    setCreatingDraft(true);
    setError(null);
    const requested = [...selectedIds];
    try {
      // Check again immediately before creating the locked draft.
      const fresh = await refresh();
      if (!fresh) throw new Error('The membership comparison could not be refreshed.');
      const index = await loadCommunicationIndex(fresh.registrations);
      const candidates = fresh.registrations.filter(registration => requested.includes(registration.id));
      const checked: Record<string, ContactHistory> = {};
      for (let offset = 0; offset < candidates.length; offset += 4) {
        await Promise.all(candidates.slice(offset, offset + 4).map(async registration => {
          checked[registration.id] = await checkContactHistory(registration, index);
        }));
      }
      setMailIndex(index);
      setContactHistory(checked);
      const emails = new Set<string>();
      const ids = candidates.filter(registration => {
        const email = normaliseEmail(registration.email);
        if (!canSelectInvitation(registration, fresh.emails, checked[registration.id], includePreviouslyEmailed)
          || !matchesEmailDates(checked[registration.id], emailDateFilter, excludeRecent, new Date()) || emails.has(email)) return false;
        emails.add(email);
        return true;
      }).map(registration => registration.id);
      if (ids.length !== requested.length) {
        setSelectedIds([]);
        throw new Error('Some selected people were emailed within your excluded date range, have already been emailed, are in a scheduled/sending campaign, joined the app, or could not be checked. Please review the updated dates and select the batch again.');
      }
      const existingDrafts = candidates.filter(registration => checked[registration.id]?.draft?.status === 'draft');
      if (existingDrafts.length && !window.confirm(
        existingDrafts.length + ' selected people also appear in an existing unsent draft.\n\n' +
        'Create this new small-batch draft? Existing drafts will remain unchanged. Review those drafts before sending so the same people are not emailed twice.\n\n' +
        'This step creates a draft only; it does not send any email.'
      )) return;
      const date = new Date().toLocaleDateString('en-AU', { timeZone: 'Australia/Sydney' });
      const draft = await campaignsApi.create({
        status: 'draft',
        name: 'App invitation — ' + ids.length + ' registrations — ' + date,
        template: 'announcement',
        subject: 'Your FriendPlace invitation 🦋',
        title: 'FriendPlace is ready for you',
        greeting: 'Hi [Contact name],',
        body_md: 'You registered your interest in FriendPlace, and we would love to welcome you into the app.\n\nCome meet the community, explore the groups or say hello in the FP Café. FriendPlace is free for individual members — friendship, not dating.\n\nUse the same email address you registered with to keep your FriendPlace member number.\n\nNeed a hand getting started? Reply to this email and we will help.',
        companion: 'garry',
        cta_label: 'Download FriendPlace',
        cta_url: 'https://www.friendplace.com.au/#download',
        include_app_links: true,
        show_founder_badge: false,
        counts_as_invitation: true,
        audience_filter: {
          audience_kind: 'selected_members',
          member_ids: ids,
          statuses: ['registered', 'invited'],
          exclude_reserved: true,
          exclude_opted_out: true,
        },
      });
      setCreatedDraftId(draft.id);
      setSelectedIds([]);
      await campaignsApi.previewAudience(draft.id);
      router.push('/admin/campaigns/new?id=' + encodeURIComponent(draft.id));
    } catch (error: any) {
      setError(error?.message || 'Could not create the campaign draft.');
    } finally {
      creationLock.current = false;
      setCreatingDraft(false);
    }
  };
  const selectedDraftCount = selectedIds.filter(id => contactHistory[id]?.draft?.status === 'draft').length;
  const formatSentDate = (date: string) => new Date(date).toLocaleString('en-AU', {
    timeZone: 'Australia/Sydney', dateStyle: 'medium', timeStyle: 'short',
  });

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
      <div style={{ ...filterRow, marginTop: 16, padding: 16, background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12 }}>
        <label style={{ color: '#0A2540', fontSize: 14 }}>
          Show email dates
          <select aria-label="Filter by emailed date" value={emailDateFilter}
            onChange={event => { setEmailDateFilter(event.target.value as EmailDateFilter); setExcludeRecent('none'); }}
            style={{ ...select, display: 'block', marginTop: 6 }}>
            <option value="all">All email dates</option>
            <option value="today">Emailed today</option>
            <option value="last7">Emailed in the last 7 days</option>
            <option value="never">No follow-up email recorded</option>
          </select>
        </label>
        <label style={{ color: '#0A2540', fontSize: 14 }}>
          Exclude recent emails
          <select aria-label="Exclude recently emailed people" value={excludeRecent}
            onChange={event => { setExcludeRecent(event.target.value as RecentEmailExclusion); setEmailDateFilter('all'); }}
            style={{ ...select, display: 'block', marginTop: 6 }}>
            <option value="none">Do not exclude by date</option>
            <option value="today">Exclude emailed today</option>
            <option value="last7">Exclude emailed in the last 7 days</option>
          </select>
        </label>
        <label style={{ color: '#0A2540', fontSize: 14 }}>
          Sort by
          <select aria-label="Sort by emailed date" value={emailDateSort}
            onChange={event => setEmailDateSort(event.target.value as EmailDateSort)}
            style={{ ...select, display: 'block', marginTop: 6 }}>
            <option value="registration">Registration order</option>
            <option value="newest">Last emailed — newest first</option>
            <option value="oldest">Last emailed — oldest first</option>
          </select>
        </label>
        <div style={{ width: '100%', fontSize: 13, color: '#64748B' }}>Sydney calendar dates. Last 7 days includes today and the previous six days. Signup receipts do not count as follow-up emails.</div>
        {historyDatesLoading && <div role="status" style={{ width: '100%', fontSize: 13, color: '#0F766E' }}>
          Checking email dates across the full list: {baseFiltered.length - pendingHistories} of {baseFiltered.length} checked…
        </div>}
        {requiresAllHistory && unavailableDates > 0 && <div role="status" style={{ width: '100%', fontSize: 13, color: '#92400E' }}>
          {unavailableDates} records have unavailable email history or an unknown sent date. They are excluded from date filters and recent-email exclusions until checked.
        </div>}
      </div>
      <div style={{ margin: '18px 0', padding: 18, background: '#F0FDFA', border: '1px solid #99F6E4', borderRadius: 12 }}>
        <strong style={{ color: '#0A2540' }}>Small email batches</strong>
        <p style={{ fontSize: 13, color: '#475569', margin: '6px 0 12px' }}>
          Choose 10 or 25 from this page, tick people individually, or select all matching recipients across every page. Previously emailed people are excluded unless you deliberately choose the follow-up option below. Opted-out records, app members and people in scheduled/sending campaigns cannot be selected. Existing unsent drafts are shown as warnings; they do not lock the tick boxes.
          Automatic registration receipts are shown separately and do not count as a personal follow-up.
        </p>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginBottom: 12, padding: 12, background: '#FFFFFF', border: '1px solid #0F766E', borderRadius: 8 }}>
          <input type="checkbox" checked={includePreviouslyEmailed} disabled={creatingDraft || !!createdDraftId}
            onChange={event => setIncludePreviouslyEmailed(event.target.checked)} />
          Include previously emailed people for a deliberate follow-up
        </label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <button type="button" style={pagerBtn} disabled={!mailIndex || loading || historyDatesLoading || creatingDraft || selectingAll || !!createdDraftId} onClick={() => selectBatch(10)}>Select 10 recipients</button>
          <button type="button" style={pagerBtn} disabled={!mailIndex || loading || creatingDraft || selectingAll || !!createdDraftId} onClick={() => selectBatch(25)}>Select 25 recipients</button>
          <button type="button" style={pagerBtn} disabled={!mailIndex || loading || creatingDraft || selectingAll || !!historyError || !!createdDraftId} onClick={() => void selectAllMatching()}>{selectingAll ? 'Checking all matching recipients…' : 'Select all matching recipients'}</button>
          <button type="button" style={pagerBtn} disabled={creatingDraft || selectingAll} onClick={() => { setSelectedIds([]); setSelectionScope('page'); }}>Clear selection</button>
          <button type="button" style={{ ...pagerBtn, background: '#0F766E', color: '#FFFFFF' }}
            disabled={!selectedIds.length || selectingAll || loading || historyDatesLoading || !mailIndex || !!historyError || creatingDraft || !!createdDraftId} onClick={() => void createBatchDraft()}>
            {creatingDraft ? 'Checking dates and creating draft…' : `Create draft campaign (${selectedIds.length})`}
          </button>
        </div>
        {selectionScope === 'all' && selectedIds.length > 0 && <p role="status" style={{ marginTop: 10, color: '#0F766E', fontWeight: 700 }}>{selectedIds.length} selected across all pages. Your filters and recent-email exclusions have been applied.</p>}
        <p style={{ margin: '10px 0 0', fontSize: 13, color: '#475569' }}>Creates a draft only. Review the recipients and email in Campaigns before choosing Send.</p>
        {historyError && <div role="alert" style={errBanner}>{historyError} Selection is disabled until the history check succeeds.</div>}
        {snapshot && !mailIndex && !historyError && <p style={{ fontSize: 13 }}>Checking sent emails and existing drafts…</p>}
        {selectedDraftCount > 0 && <p role="status" style={{ marginTop: 10, color: '#92400E', fontSize: 13 }}>
          {selectedDraftCount} selected people also appear in an unsent draft. You can prepare this smaller batch; review the existing draft before sending to avoid duplicate emails.
        </p>}
        {createdDraftId && <p><Link href={'/admin/campaigns/new?id=' + encodeURIComponent(createdDraftId)}>Open the saved draft →</Link></p>}
      </div>
      {error && <div role="alert" style={errBanner}>{error}</div>}
      {loading && <p style={metaBar}>Comparing the complete app and website lists…</p>}
      {snapshot && <p style={metaBar}>{filtered.length} registration{filtered.length === 1 ? '' : 's'} {registrationView === 'review' ? 'need their details checked' : registrationView === 'all' ? 'on the website list' : 'without a matching app account'}.</p>}
      <div style={{ display: 'grid', gap: 10 }}>
        {visible.map(registration => {
          const founder = typeof registration.founder_number === 'number' && registration.founder_number >= 1 && registration.founder_number <= 250;
          const blockedReason = snapshot ? invitationBlockReason(registration, snapshot.emails, contactHistory[registration.id], includePreviouslyEmailed) : 'Checking membership…';
          return <article key={registration.id} style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 12, padding: 18, overflowWrap: 'anywhere' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
              <input type="checkbox" aria-label={'Select ' + (registration.first_name || registration.email || 'registration')}
                checked={selectedIds.includes(registration.id)} disabled={!eligible(registration) || !!createdDraftId}
                title={blockedReason || 'Select for this campaign draft'}
                aria-describedby={'selection-reason-' + registration.id}
                onChange={() => toggleSelected(registration)} />
              <strong style={{ color: '#0A2540' }}>{[registration.first_name, registration.last_name].filter(Boolean).join(' ') || 'Website registration'}</strong>
            </label>
            <div id={'selection-reason-' + registration.id} style={{ marginTop: 8, color: blockedReason ? '#92400E' : '#0F766E', fontSize: 13 }}>
              {createdDraftId ? 'A draft has been saved — open it above.' : blockedReason || (selectedIds.includes(registration.id) ? 'Selected for this draft.' : 'Ready to select.')}
            </div>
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
            <div style={{ marginTop: 10, padding: '8px 12px', background: '#F8FAFC', borderRadius: 8, fontSize: 13 }}>
              {!contactHistory[registration.id] ? (historyError ? 'Email history unavailable — cannot select.' : 'Checking email history…')
                : contactHistory[registration.id].error ? 'Email history unavailable — cannot select.'
                : contactHistory[registration.id].emailed ? <>
                  <strong style={{ color: '#0F766E' }}>✉️ Emailed</strong>
                  {' · '}{contactHistory[registration.id].sentAt ? formatSentDate(contactHistory[registration.id].sentAt!) + ' (Sydney)' : 'Sent date unavailable'}
                  {contactHistory[registration.id].subject && <div>{contactHistory[registration.id].subject}</div>}
                </>
                : <strong>No previous follow-up email recorded</strong>}
              {contactHistory[registration.id]?.draft && <div style={{ marginTop: 6 }}>
                <Link href={'/admin/campaigns/new?id=' + encodeURIComponent(contactHistory[registration.id].draft!.id)}>{contactHistory[registration.id].draft!.status === 'draft' ? 'Also in an unsent draft (selection allowed): ' : 'Scheduled or sending campaign: '}{contactHistory[registration.id].draft!.name}</Link>
              </div>}
              {contactHistory[registration.id]?.failed && !contactHistory[registration.id]?.emailed && <div>Previous email attempt failed — no successful send recorded.</div>}
              {contactHistory[registration.id]?.acknowledgementAt && <div style={{ color: '#64748B', marginTop: 6 }}>
                Registration receipt: {formatSentDate(contactHistory[registration.id].acknowledgementAt!)} (Sydney)
              </div>}
            </div>
            {registration.status === 'opted_out' && <div style={{ color: '#B91C1C', fontWeight: 700, fontSize: 13, marginTop: 6 }}>Opted out — do not contact.</div>}
          </article>;
        })}
      </div>
      {snapshot && !historyDatesLoading && !filtered.length && <div style={emptyBox}>No registrations match these filters.</div>}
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
