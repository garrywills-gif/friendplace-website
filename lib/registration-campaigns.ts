import { API_BASE } from './api-base';
import { getToken, clearAuth } from './cms-auth';
import { campaignsApi, foundingMembersCrmApi, type CRMFoundingMember } from './cms-api';
import { inboxApi } from './inbox-api';
import { fetchWithRetry } from './fetch-retry';

export type ContactHistory = {
  emailed: boolean;
  sentAt: string | null;
  subject: string;
  draft?: { id: string; name: string; status: 'draft' | 'scheduled' | 'sending' };
  error?: string;
  failed?: boolean;
  acknowledgementAt?: string;
};
type Mark = { at: string | null; subject: string };
export type CommunicationIndex = {
  sent: Map<string, Mark>;
  drafts: Map<string, { id: string; name: string; status: 'draft' | 'scheduled' | 'sending' }>;
};
const emailKey = (email?: string) => 'email:' + (email || '').trim().toLowerCase();
const idKey = (id: string) => 'id:' + id;
const SENT_STATUSES = new Set(['sent', 'delivered', 'opened', 'clicked', 'bounced', 'complained', 'delayed']);
function validDate(value?: string | null) {
  return value && Number.isFinite(Date.parse(value)) ? value : null;
}
function latest(a?: Mark, b?: Mark): Mark | undefined {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(b.at || '') > Date.parse(a.at || '') || (!a.at && b.at) ? b : a;
}
function record(index: Map<string, Mark>, keys: string[], mark: Mark) {
  for (const key of keys) if (key !== 'email:') index.set(key, latest(index.get(key), mark)!);
}
async function getJson(path: string) {
  const token = getToken();
  const response = await fetchWithRetry(API_BASE + '/api/cms' + path, {
    headers: token ? { Authorization: 'Bearer ' + token } : {},
    cache: 'no-store',
  });
  if (response.status === 401) clearAuth();
  if (!response.ok) throw new Error('Email history could not be checked (' + response.status + ').');
  return response.json();
}

// Include archived campaign sends and Inbox sends so moving a campaign out
// of the main view never makes someone look uncontacted.
export async function loadCommunicationIndex(registrations: CRMFoundingMember[] = []): Promise<CommunicationIndex> {
  const [active, archived, inbox] = await Promise.all([
    campaignsApi.list(),
    getJson('/campaigns?archived=true'),
    inboxApi.listSent({ limit: 5000 }),
  ]);
  for (const list of [active, archived]) {
    if (!Array.isArray(list.rows) || (Number.isFinite(list.count) && list.count > list.rows.length)) {
      throw new Error('Campaign history is incomplete. Please refresh before creating a batch.');
    }
  }
  if (!Array.isArray(inbox.rows) || inbox.count > inbox.rows.length || inbox.rows.length >= 5000) {
    throw new Error('Sent Inbox history is incomplete. Please check it before creating a batch.');
  }
  const index: CommunicationIndex = { sent: new Map(), drafts: new Map() };
  for (const message of inbox.rows) {
    record(index.sent, [emailKey(message.to_email)], {
      at: validDate(message.created_at || message.received_at),
      subject: message.subject || 'Inbox email',
    });
  }
  const campaigns = [...new Map([...active.rows, ...archived.rows].map(campaign => [campaign.id, campaign])).values()] as any[];
  const registrationEmails = new Map(registrations.map(registration => [registration.id, registration.email]));
  for (const campaign of campaigns) {
    if (['draft', 'scheduled', 'sending'].includes(campaign.status)) {
      for (const id of campaign.audience_filter?.member_ids || []) {
        const draft: NonNullable<ContactHistory['draft']> = { id: campaign.id, name: campaign.name || 'Campaign draft', status: campaign.status };
        if (!index.drafts.has(idKey(id)) || draft.status !== 'draft') index.drafts.set(idKey(id), draft);
        const email = registrationEmails.get(id);
        if (email && (!index.drafts.has(emailKey(email)) || draft.status !== 'draft')) index.drafts.set(emailKey(email), draft);
      }
    }
  }
  const sentCampaigns = campaigns.filter(campaign =>
    ['sent', 'failed', 'sending'].includes(campaign.status) || (campaign.stats?.accepted || 0) > 0);
  for (let offset = 0; offset < sentCampaigns.length; offset += 4) {
    const details = await Promise.all(sentCampaigns.slice(offset, offset + 4).map(campaign => campaignsApi.get(campaign.id)));
    details.forEach(campaign => {
      if (!Array.isArray(campaign.recipients)) throw new Error('Campaign recipient history is unavailable.');
      for (const recipient of campaign.recipients) {
        if (!SENT_STATUSES.has(recipient.status) && !recipient.message_id) continue;
        record(index.sent, [idKey(recipient.founder_id), emailKey(recipient.email)], {
          at: validDate(recipient.sent_at || campaign.sent_at),
          subject: recipient.subject || campaign.subject || campaign.name,
        });
      }
    });
  }
  return index;
}

export async function checkContactHistory(registration: CRMFoundingMember, index: CommunicationIndex): Promise<ContactHistory> {
  try {
    const [timeline, memberHistory] = await Promise.all([
      foundingMembersCrmApi.timeline(registration.id),
      getJson('/member-email/founder/' + encodeURIComponent(registration.id) + '/history'),
    ]);
    if (!Array.isArray(timeline.events) || !Array.isArray(memberHistory.emails)) {
      throw new Error('Email history response is incomplete.');
    }
    let last = latest(index.sent.get(idKey(registration.id)), index.sent.get(emailKey(registration.email)));
    let acknowledgementAt: string | undefined;
    let failed = false;
    for (const event of timeline.events) {
      if (event.kind === 'ack_sent') {
        acknowledgementAt = validDate(event.at) || undefined;
      } else if (event.kind === 'email_sent' || event.kind === 'campaign_received') {
        last = latest(last, { at: validDate(event.at), subject: event.title || 'Member email' });
      }
    }
    for (const email of memberHistory.emails) {
      const sentEvent = (email.events || []).find((event: any) => event.type === 'email.sent');
      if (SENT_STATUSES.has(email.status) || sentEvent) {
        last = latest(last, { at: validDate(sentEvent?.at || email.created_at), subject: email.subject || 'Member email' });
      } else if (email.status === 'failed') failed = true;
    }
    return {
      emailed: !!last,
      sentAt: last?.at || null,
      subject: last?.subject || '',
      draft: index.drafts.get(idKey(registration.id)) || index.drafts.get(emailKey(registration.email)),
      failed, acknowledgementAt,
    };
  } catch (error: any) {
    return { emailed: false, sentAt: null, subject: '', error: error?.message || 'Email history could not be checked.' };
  }
}

export function invitationBlockReason(registration: CRMFoundingMember, appEmails: Set<string>, history?: ContactHistory, allowPreviouslyEmailed = false): string | null {
  const email = (registration.email || '').trim().toLowerCase();
  if (registration.status === 'opted_out') return 'Opted out — do not contact.';
  if (registration.is_reserved) return 'Reserved system record — not a campaign recipient.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Check the registered email address first.';
  if (appEmails.has(email)) return 'Already an app member.';
  if (!['registered', 'invited'].includes(registration.status)) return 'Check the app-account link before inviting this person.';
  if (!history) return 'Checking email history — please wait.';
  if (history.error) return 'Email history could not be checked. Refresh the comparison to retry.';
  if (history.draft && history.draft.status !== 'draft') return 'Already in a scheduled or sending campaign — open that campaign first.';
  if (history.emailed && !allowPreviouslyEmailed) return 'Previously emailed — tick “Include previously emailed people for a deliberate follow-up” above to select them.';
  return null;
}

export function canSelectInvitation(registration: CRMFoundingMember, appEmails: Set<string>, history?: ContactHistory, allowPreviouslyEmailed = false): boolean {
  return invitationBlockReason(registration, appEmails, history, allowPreviouslyEmailed) === null;
}
