/**
 * API client for the FriendPlace Mini-CMS admin.
 *
 * Every call to `/api/cms/*` MUST go through here so the JWT is
 * attached consistently and 401s auto-clear the stored token (which
 * flips the guard into a login redirect on the next render).
 */

import { getToken, clearAuth } from './cms-auth';
import { API_BASE } from './api-base';
import { fetchWithRetry } from './fetch-retry';

const BASE = API_BASE;

async function req<T>(
  method: string,
  path: string,
  body?: any,
  isFormData = false,
): Promise<T> {
  const headers: Record<string, string> = {};
  // Only attach Content-Type when a JSON body is actually sent.
  // A Content-Type header on GETs forces a CORS preflight (OPTIONS),
  // doubling round-trips through the edge for zero benefit.
  if (!isFormData && body != null) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetchWithRetry(`${BASE}/api${path}`, {
    method,
    headers,
    body: isFormData ? body : body != null ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });

  if (res.status === 401) {
    // Token expired or revoked — nudge back to login.
    clearAuth();
  }

  const text = await res.text();
  let json: any = {};
  try { json = text ? JSON.parse(text) : {}; } catch { json = { detail: text }; }

  if (!res.ok) {
    const msg = json?.detail || json?.error || `Request failed (${res.status})`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  return json as T;
}

// MCGS pending Community Group suggestions — uses the existing admin backend.
export type PendingGroupRow = {
  id: string; name: string; emoji?: string | null; description?: string | null; reason?: string | null;
  suggested_at?: string | null; locality?: string | null;
  member: { id?: string | null; username?: string | null; name?: string | null; email?: string | null; exists: boolean };
};
export const pendingGroupsApi = {
  list: () => req<{ count: number; items: PendingGroupRow[] }>('GET', '/cms/groups/pending'),
  approve: (id: string) => req<{ ok: true }>('POST', `/cms/groups/pending/${id}/approve`, {}),
  reject: (id: string, reason?: string) => req<{ ok: true }>('POST', `/cms/groups/pending/${id}/reject`, reason ? { reason } : {}),
};

export const hostedSectionApi = {
  get: () => req<{ enabled: boolean }>('GET', '/cms/events-hosted-section'),
  set: (enabled: boolean) => req<{ enabled: boolean }>('PUT', '/cms/events-hosted-section', { enabled }),
};
export type AllGroupRow = {
  id: string; name: string; emoji?: string | null; is_protected: boolean; pending: boolean;
  member_count: number; post_count: number; created_at?: string | null; suggested_by_username?: string | null;
};
export const allGroupsApi = {
  list: () => req<{ rows: AllGroupRow[]; count: number }>('GET', '/cms/groups/all'),
  protect: (id: string, value: boolean) => req<{ ok: true; is_protected: boolean }>('POST', `/cms/groups/${id}/protect`, { protected: value }),
  remove: (id: string, confirmName: string) => req<{ ok: true }>('DELETE', `/cms/groups/${id}?confirm_name=${encodeURIComponent(confirmName)}`),
};

export const cmsApi = {
  // Auth
  setupRequired: () => req<{ setup_required: boolean }>('GET', '/cms/auth/setup-required'),
  setup: (data: { email: string; password: string; display_name?: string }) =>
    req<{ ok: true; token: string; admin: any }>('POST', '/cms/auth/setup', data),
  login: (data: { email: string; password: string }) =>
    req<{ ok: true; token: string; admin: any }>('POST', '/cms/auth/login', data),
  me: () => req<{ id: string; email: string; display_name?: string; last_login_at?: string }>('GET', '/cms/auth/me'),
  openMargaretCode: () => req<{ code: string; expires_in: number }>('POST', '/cms/app-handoff/margaret'),
  memberBackups: () => req<any>('GET', '/cms/member-backups'),
  serverHealth: () => req<any>('GET', '/cms/server-health'),
  memberBackupNow: () => req<any>('POST', '/cms/member-backups/run'),
  updateMe: (display_name: string) =>
    req<{
      ok: true;
      admin: { id: string; email: string; display_name: string; last_login_at?: string | null };
    }>('PATCH', '/cms/auth/me', { display_name }),
  forgot: (email: string) => req<{ ok: true }>('POST', '/cms/auth/forgot', { email }),
  reset: (token: string, new_password: string) =>
    req<{ ok: true; token: string }>('POST', '/cms/auth/reset', { token, new_password }),
  changePassword: (current_password: string, new_password: string) =>
    req<{ ok: true; token: string }>('POST', '/cms/auth/change-password', { current_password, new_password }),

  // Admins — same-tier management (all admins are equal in permissions).
  listAdmins: () => req<{
    items: Array<{
      id: string;
      email: string;
      display_name?: string;
      created_at?: string;
      last_login_at?: string | null;
    }>;
    count: number;
  }>('GET', '/cms/admins'),
  createAdmin: (data: { email: string; display_name?: string }) =>
    req<{
      ok: true;
      admin: {
        id: string;
        email: string;
        display_name?: string;
        created_at?: string;
        last_login_at?: string | null;
      };
      invite_url: string;
      expires_in_minutes: number;
    }>('POST', '/cms/admins', data),
  deleteAdmin: (id: string) => req<{ ok: true }>('DELETE', `/cms/admins/${id}`),

  // Content
  getContent: () => req<any>('GET', '/cms/content'),
  patchContent: (patch: any) => req<any>('PATCH', '/cms/content', patch),
  stats: () => req<{
    pages_count: number;
    media_count: number;
    faqs_count: number;
    success_stories_count: number;
    founding_members_count_editable: number;
    founder_signups_count: number;
    events_count: number;
    events_upcoming_count: number;
    status: { label: string; color: 'amber' | 'green' | 'red'; dot: string };
    updated_at?: string;
    system: {
      website: { label: string; color: 'amber' | 'green' | 'red'; dot: string };
      api: { ok: boolean; label: string };
      database: { ok: boolean; label: string };
      last_publish_at?: string;
      app_version: string;
    };
  }>('GET', '/cms/stats'),

  // Media
  listMedia: () => req<{ items: any[]; count: number }>('GET', '/cms/media'),
  uploadMedia: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<any>('POST', '/cms/media/upload', fd, true);
  },
  updateMedia: (id: string, patch: any) => req<any>('PATCH', `/cms/media/${id}`, patch),
  deleteMedia: (id: string) => req<{ ok: true }>('DELETE', `/cms/media/${id}`),

  // Success Stories
  listStories: () => req<{ items: SuccessStory[]; count: number }>('GET', '/cms/success-stories'),
  createStory: (data?: Partial<SuccessStory>) => req<SuccessStory>('POST', '/cms/success-stories', data || {}),
  getStory: (id: string) => req<SuccessStory>('GET', `/cms/success-stories/${id}`),
  updateStory: (id: string, patch: Partial<SuccessStory>) => req<SuccessStory>('PATCH', `/cms/success-stories/${id}`, patch),
  deleteStory: (id: string) => req<{ ok: true }>('DELETE', `/cms/success-stories/${id}`),
  reorderStories: (ids: string[]) => req<{ items: SuccessStory[] }>('POST', '/cms/success-stories/reorder', { ids }),

  // Founding Members
  listFoundingMembers: () => req<{ items: FoundingMember[]; count: number }>('GET', '/cms/founding-members'),
  createFoundingMember: (data?: Partial<FoundingMember>) => req<FoundingMember>('POST', '/cms/founding-members', data || {}),
  getFoundingMember: (id: string) => req<FoundingMember>('GET', `/cms/founding-members/${id}`),
  updateFoundingMember: (id: string, patch: Partial<FoundingMember>) => req<FoundingMember>('PATCH', `/cms/founding-members/${id}`, patch),
  deleteFoundingMember: (id: string) => req<{ ok: true }>('DELETE', `/cms/founding-members/${id}`),
  reorderFoundingMembers: (ids: string[]) => req<{ items: FoundingMember[] }>('POST', '/cms/founding-members/reorder', { ids }),

  // Events
  listEvents: () => req<{ items: EventRow[]; count: number }>('GET', '/cms/events'),
  createEvent: (data?: Partial<EventRow>) => req<EventRow>('POST', '/cms/events', data || {}),
  getEvent: (id: string) => req<EventRow>('GET', `/cms/events/${id}`),
  updateEvent: (id: string, patch: Partial<EventRow>) => req<EventRow>('PATCH', `/cms/events/${id}`, patch),
  deleteEvent: (id: string) => req<{ ok: true }>('DELETE', `/cms/events/${id}`),
  cancelEvent: (id: string, reason?: string) =>
    req<{ ok: true; emailed: number; event: EventRow; already_cancelled?: boolean }>('POST', `/cms/events/${id}/cancel`, reason ? { reason } : {}),

  // Public event submissions (draft-first) — used by the /list-your-event
  // page. Nothing auth-gated here; Mission Control handles review.
  submitPublicEvent: (payload: PublicEventSubmission) =>
    req<{ ok: true; submission_ref: string; message: string }>('POST', '/public/events/submit', payload),
  listEventSubmissions: (status?: string) =>
    req<{ items: EventSubmissionRow[]; counts: { pending: number; approved: number; rejected: number } }>(
      'GET', `/cms/event-submissions${status ? `?status=${encodeURIComponent(status)}` : ''}`,
    ),
  approveEventSubmission: (id: string) =>
    req<{ ok: true; event_id: string; event_slug: string }>('POST', `/cms/event-submissions/${id}/approve`, {}),
  rejectEventSubmission: (id: string, reason?: string) =>
    req<{ ok: true }>('POST', `/cms/event-submissions/${id}/reject`, reason ? { reason } : {}),
  requestEventSubmissionChanges: (id: string, note: string) =>
    req<{ ok: true; email: EventSubmissionEmail }>('POST', `/cms/event-submissions/${id}/request-changes`, { note }),
  listEventSubmissionEmails: (id: string) =>
    req<{ items: EventSubmissionEmail[]; count: number; published_notified_at: string | null }>('GET', `/cms/event-submissions/${id}/emails`),
  resendEventSubmissionEmail: (id: string, emailId: string) =>
    req<{ ok: boolean; email: EventSubmissionEmail }>('POST', `/cms/event-submissions/${id}/emails/${emailId}/resend`, {}),
  // RSVPs
  listRsvps: (eventId: string) => req<{ items: EventRsvp[]; counts: { going: number; waitlist: number }; capacity: number | null }>('GET', `/cms/events/${eventId}/rsvps`),
  addRsvp: (eventId: string, data: Partial<EventRsvp>) => req<EventRsvp>('POST', `/cms/events/${eventId}/rsvps`, data),
  updateRsvp: (eventId: string, rsvpId: string, patch: Partial<EventRsvp>) => req<EventRsvp>('PATCH', `/cms/events/${eventId}/rsvps/${rsvpId}`, patch),
  deleteRsvp: (eventId: string, rsvpId: string) => req<{ ok: true }>('DELETE', `/cms/events/${eventId}/rsvps/${rsvpId}`),

  // Admin audit log (Slice 0 foundation)
  listAuditLog: (opts?: {
    action_prefix?: string;
    target_type?: string;
    target_id?: string;
    admin_id?: string;
    limit?: number;
    skip?: number;
  }) => {
    const p = new URLSearchParams();
    if (opts?.action_prefix) p.set('action_prefix', opts.action_prefix);
    if (opts?.target_type) p.set('target_type', opts.target_type);
    if (opts?.target_id) p.set('target_id', opts.target_id);
    if (opts?.admin_id) p.set('admin_id', opts.admin_id);
    if (opts?.limit != null) p.set('limit', String(opts.limit));
    if (opts?.skip != null) p.set('skip', String(opts.skip));
    const qs = p.toString();
    return req<{ items: AuditLogEntry[]; total: number; limit: number; skip: number }>(
      'GET', `/cms/admin-log${qs ? `?${qs}` : ''}`,
    );
  },
  auditLogActions: () =>
    req<{ actions: string[] }>('GET', '/cms/admin-log/actions'),

  // Live activity summary: computed by the app backend across all genuine app members.
  // App heartbeats are tracked server-side; do not estimate presence from paginated member lists.
  memberActivitySummary: () => req<MemberActivitySummary>('GET', '/cms/members/activity-summary'),

  // Member management (Slice 1)
  listMembers: (opts?: { q?: string; status?: string; limit?: number; skip?: number; include_test?: boolean }) => {
    const p = new URLSearchParams();
    if (opts?.q) p.set('q', opts.q);
    if (opts?.include_test) p.set('include_test', 'true');
    if (opts?.status) p.set('status', opts.status);
    if (opts?.limit != null) p.set('limit', String(opts.limit));
    if (opts?.skip != null) p.set('skip', String(opts.skip));
    const qs = p.toString();
    return req<{ items: MemberRow[]; total: number; limit: number; skip: number }>(
      'GET', `/cms/members${qs ? `?${qs}` : ''}`,
    );
  },
  setAppAdmin: (id: string, body: { make_admin: boolean; confirm_member_id: string; reason?: string }) =>
    req<{ ok: true; is_admin: boolean; unchanged?: boolean }>('POST', `/cms/members/${encodeURIComponent(id)}/actions/app-admin`, body),
  getMember: (id: string) =>
    req<MemberProfile>('GET', `/cms/members/${encodeURIComponent(id)}`),
  addMemberNote: (id: string, note: string) =>
    req<{ ok: true }>('POST', `/cms/members/${encodeURIComponent(id)}/notes`, { note }),
  warnMember: (id: string, body: { reason: string; report_id?: string }) =>
    req<{ ok: true }>('POST', `/cms/members/${encodeURIComponent(id)}/actions/warn`, body),
  suspendMember: (id: string, body: { reason: string; duration_hours: number; report_id?: string }) =>
    req<{ ok: true; suspended_until: string }>('POST', `/cms/members/${encodeURIComponent(id)}/actions/suspend`, body),
  banMember: (id: string, body: { reason: string; report_id?: string }) =>
    req<{ ok: true }>('POST', `/cms/members/${encodeURIComponent(id)}/actions/ban`, body),
  restoreMember: (id: string, body: { reason: string }) =>
    req<{ ok: true }>('POST', `/cms/members/${encodeURIComponent(id)}/actions/restore`, body),
  deleteMember: (id: string, body: { confirm_member_id: string; reason: string }) =>
    req<{ ok: true }>('POST', `/cms/members/${encodeURIComponent(id)}/actions/delete`, body),

  // Security (Slice 0.5)
  securitySummary: () => req<{
    active_sessions: number; active_lockouts: number;
    fails_last_24h: number; successes_last_24h: number;
    thresholds: Record<string, number>;
  }>('GET', '/cms/security/summary'),
  securityEvents: (opts?: { outcome?: string; email?: string; limit?: number; skip?: number }) => {
    const p = new URLSearchParams();
    if (opts?.outcome) p.set('outcome', opts.outcome);
    if (opts?.email) p.set('email', opts.email);
    if (opts?.limit != null) p.set('limit', String(opts.limit));
    if (opts?.skip != null) p.set('skip', String(opts.skip));
    const qs = p.toString();
    return req<{ items: SecurityEvent[]; total: number }>('GET', `/cms/security/events${qs ? `?${qs}` : ''}`);
  },
  securitySessions: (activeOnly = true) =>
    req<{ items: AdminSession[] }>('GET', `/cms/security/sessions?active_only=${activeOnly}`),
  revokeSession: (jti: string) =>
    req<{ ok: boolean }>('POST', `/cms/security/sessions/${encodeURIComponent(jti)}/revoke`),
  securityLockouts: () =>
    req<{ items: Lockout[] }>('GET', '/cms/security/lockouts'),
  clearLockout: (body: { scope: 'email' | 'ip'; key: string }) =>
    req<{ ok: true }>('POST', '/cms/security/lockouts/clear', body),

  // ── Institutional Knowledge (George's memory) ──────────────────
  listKnowledge: (opts?: {
    type?: string; status?: string; visibility?: string; q?: string; limit?: number;
  }) => {
    const p = new URLSearchParams();
    if (opts?.type) p.set('type', opts.type);
    if (opts?.status) p.set('status', opts.status);
    if (opts?.visibility) p.set('visibility', opts.visibility);
    if (opts?.q) p.set('q', opts.q);
    if (opts?.limit != null) p.set('limit', String(opts.limit));
    const qs = p.toString();
    return req<{ items: KnowledgeEntry[]; types: string[] }>(
      'GET', `/cms/knowledge${qs ? `?${qs}` : ''}`,
    );
  },
  getKnowledge: (id: string) =>
    req<KnowledgeEntry>('GET', `/cms/knowledge/${encodeURIComponent(id)}`),
  knowledgeStats: () =>
    req<{
      total: number;
      by_type: Record<string, number>;
      drafts: number;
      public: number;
      admin_only: number;
      superseded: number;
    }>('GET', '/cms/knowledge-stats'),
  knowledgeDrafts: () =>
    req<{ items: KnowledgeEntry[] }>('GET', '/cms/knowledge-drafts'),
  createKnowledge: (body: Partial<KnowledgeEntry>) =>
    req<KnowledgeEntry>('POST', '/cms/knowledge', body),
  updateKnowledge: (id: string, patch: Partial<KnowledgeEntry>) =>
    req<KnowledgeEntry>('PATCH', `/cms/knowledge/${encodeURIComponent(id)}`, patch),
  confirmKnowledgeDraft: (id: string) =>
    req<KnowledgeEntry>('POST', `/cms/knowledge/${encodeURIComponent(id)}/confirm`, {}),
  discardKnowledge: (id: string) =>
    req<{ ok: true }>('POST', `/cms/knowledge/${encodeURIComponent(id)}/discard`, {}),
  supersedeKnowledge: (id: string, newEntry: Partial<KnowledgeEntry>) =>
    req<KnowledgeEntry>('POST', `/cms/knowledge/${encodeURIComponent(id)}/supersede`, newEntry),
  reseedKnowledge: () =>
    req<{ ok: true; created: number; updated: number; total: number }>('POST', '/cms/knowledge/reseed', {}),
  backfillKnowledgeEmbeddings: (opts?: { force?: boolean }) =>
    req<{ ok: true; embedded: number; failed: number; model: string; dim: number }>(
      'POST', '/cms/knowledge/backfill-embeddings', opts || {},
    ),
  knowledgeHealth: () =>
    req<{
      total: number;
      active: number;
      drafts: number;
      embedded: number;
      embedded_pct: number;
      model: string;
      dim: number;
      last_embedding_run: string | null;
      healthy: boolean;
    }>('GET', '/cms/knowledge-health'),
  knowledgeRetrievals: (opts?: { limit?: number; surface?: 'mcgs' | 'member' | 'public' }) => {
    const qs = new URLSearchParams();
    if (opts?.limit) qs.set('limit', String(opts.limit));
    if (opts?.surface) qs.set('surface', opts.surface);
    const query = qs.toString();
    return req<{
      items: Array<{
        id: string;
        at: string;
        surface: 'mcgs' | 'member' | 'public';
        session_id?: string;
        user_id?: string;
        admin_id?: string;
        query: string;
        hit_ids: string[];
        hit_scores: number[];
        hit_count: number;
        is_admin: boolean;
      }>;
      coverage: {
        since: string;
        days: number;
        by_surface: Record<string, { queries: number; grounded: number }>;
      };
    }>('GET', `/cms/knowledge-retrievals${query ? `?${query}` : ''}`);
  },
  retrieveKnowledge: (query: string, k = 5, types?: string[]) =>
    req<{ hits: KnowledgeEntry[]; count: number }>(
      'POST', '/cms/knowledge/retrieve',
      { query, k, types },
    ),

  // ── Launch Manager ─────────────────────────────────────────────
  getLaunchSettings: () =>
    req<{ settings: LaunchSettings; readiness: LaunchReadiness }>(
      'GET', '/cms/settings/launch',
    ),
  updateLaunchSettings: (patch: Partial<LaunchSettings>) =>
    req<{ settings: LaunchSettings; readiness: LaunchReadiness }>(
      'PATCH', '/cms/settings/launch', patch,
    ),
};

export type SecurityEvent = {
  _id?: string; created_at: string;
  outcome: string; email?: string; ip?: string;
  user_agent?: string; ua?: { browser?: string; os?: string; raw?: string };
  geo?: { country?: string; region?: string; city?: string } | null;
  attempt_count?: number; jti?: string; locked_until?: string;
  admin_id?: string;
};

export type AdminSession = {
  jti: string; admin_id?: string; email?: string;
  ip?: string; user_agent?: string;
  geo?: { country?: string; region?: string; city?: string } | null;
  issued_at: string; expires_at: string;
  last_seen_at?: string; revoked_at?: string | null;
};

export type Lockout = {
  scope: 'email' | 'ip'; key: string;
  locked_until: string; reason?: string;
  created_at?: string; updated_at?: string;
};

export type MemberActivitySummary = {
  online_now: number;
  active_today: number;
  active_7d: number;
  total_members: number;
  online_window_minutes: number;
  timezone: string;
  today_starts_at: string;
  generated_at: string;
};

export type MemberRow = {
  id: string;
  first_name?: string;
  last_name?: string;
  display_name?: string;
  username?: string;
  email?: string;
  avatar?: string;
  created_at?: string;
  last_active?: string;
  restricted?: boolean;
  banned?: boolean;
  suspended_until?: string | null;
  restricted_reason?: string;
  flagged_for_review?: boolean;
  profile_hidden?: boolean;
  is_admin?: boolean;
  is_demo?: boolean;
  is_test?: boolean;
  is_founding?: boolean;
  membership_kind?: 'founding' | 'member' | 'pending';
  membership_number_display?: string;
  email_verified?: boolean;
};

export type MemberModerationLogEntry = {
  id: string;
  user_id: string;
  by: string;
  action: string;
  reason?: string;
  report_id?: string;
  created_at: string;
  duration_hours?: number;
  until?: string;
  target_type?: string;
  target_id?: string;
  by_user?: { id?: string; display_name?: string; first_name?: string; username?: string; avatar?: string | null; email?: string };
};

export type MemberReport = {
  id: string;
  reporter_id?: string;
  target_user_id?: string;
  target_type?: string;
  target_id?: string;
  reason?: string;
  status?: string;
  urgent?: boolean;
  outcome?: string;
  admin_note?: string;
  created_at?: string;
  updated_at?: string;
};

export type MemberProfile = {
  user: MemberRow & Record<string, any>;
  reports: MemberReport[];
  warnings: any[];
  moderation_log: MemberModerationLogEntry[];
  counts: {
    reports_total: number;
    reports_open: number;
    warnings: number;
    suspensions: number;
    bans: number;
    notes: number;
    actions_total: number;
    last_action_at: string | null;
    last_action: string | null;
  };
};

export type AuditLogEntry = {
  _id: string;
  ts: string;
  admin_id?: string;
  admin_email?: string;
  admin_name?: string;
  action: string;
  target_type?: string;
  target_id?: string;
  reason?: string;
  metadata?: Record<string, any>;
  ip?: string;
};

export type KnowledgeSource = {
  label?: string;
  url?: string;
  path?: string;
  chat_session_id?: string;
};

export type LaunchSettings = {
  enabled: boolean;
  launch_at: string | null;         // ISO UTC
  timezone_hint: string;
  appstore_url: string;
  playstore_url: string;
  press_kit_ready: boolean;
  launch_complete: boolean;
  founding_target: number;
  welcome_message: string;
  updated_at?: string;
  updated_by?: string;
};

export type LaunchReadinessTone = 'ready' | 'wait' | 'warn' | 'live';

export type LaunchReadiness = {
  text: string;
  tone: LaunchReadinessTone;
  checklist: {
    launch_date_set: boolean;
    countdown_enabled: boolean;
    appstore_link: boolean;
    playstore_link: boolean;
    founding_target_met: boolean;
    press_kit_ready: boolean;
    launch_complete: boolean;
  };
  founding: { current: number; target: number };
};

export type KnowledgeEntry = {
  id: string;
  type: 'story' | 'principle' | 'decision' | 'feature' | 'roadmap' | 'philosophy';
  title: string;
  body_md: string;
  tags?: string[];
  sources?: KnowledgeSource[];
  related_ids?: string[];
  status: 'active' | 'superseded' | 'draft' | 'discarded';
  visibility: 'public' | 'admin';
  admin_context?: string | null;
  evolution_note?: string | null;
  confidence?: 'canonical' | 'working' | 'provisional';
  superseded_by?: string | null;
  superseded_at?: string;
  authored_by?: string;
  updated_by?: string;
  confirmed_by?: string;
  created_at?: string;
  updated_at?: string;
  effective_from?: string;
  effective_to?: string;
  latest_version?: KnowledgeEntry | null;
  related?: Pick<KnowledgeEntry, 'id' | 'title' | 'type'>[];
};

export type SuccessStory = {
  id: string;
  title: string;
  body_html: string;
  author_name: string;
  author_role?: string;
  author_location?: string;
  author_avatar_url?: string;
  status: 'draft' | 'published';
  hidden?: boolean;
  order?: number;
  created_at: string;
  updated_at: string;
  created_by?: string;
};

export type FoundingMember = {
  id: string;
  name: string;
  number: number;
  bio_html: string;
  role?: string;
  location?: string;
  avatar_url?: string;
  status: 'draft' | 'published';
  hidden?: boolean;
  order?: number;
  created_at: string;
  updated_at: string;
  created_by?: string;
};

export type EventSponsor = {
  name?: string;
  logo_url?: string;
  website_url?: string;
};

export type EventSuburb = { name: string; postcode: string; state: string; lat: number; lng: number };
export const eventSuburbsApi = {
  search: async (q: string): Promise<EventSuburb[]> => {
    const result = await req<EventSuburb[] | { items?: EventSuburb[]; results?: EventSuburb[]; suburbs?: EventSuburb[] }>('GET', '/suburbs/search?q=' + encodeURIComponent(q));
    return Array.isArray(result) ? result : result.items ?? result.results ?? result.suburbs ?? [];
  },
};

export type EventRow = {
  venue_suburb?: string;
  venue_postcode?: string;
  venue_state?: string;
  visibility?: 'local' | 'national';
  target_postcode?: string;
  display_radius_km?: 10 | 25 | 50 | 100;
  id: string;
  slug: string;
  title: string;
  description: string;
  body_html: string;
  cover_image_url?: string;
  starts_at: string;
  ends_at?: string;
  timezone: string;
  is_online: boolean;
  venue_name?: string;
  venue_address?: string;
  venue_url?: string;
  meeting_url?: string;
  capacity: number | null;
  rsvp_deadline_at?: string;
  cost_type: 'free' | 'paid';
  cost_display: string;
  organiser_name?: string;
  organiser_contact?: string;
  accessibility_info?: string;
  sponsors: EventSponsor[];
  status: 'draft' | 'published' | 'cancelled';
  hidden?: boolean;
  cancelled_at?: string;
  cancellation_reason?: string;
  created_at: string;
  updated_at: string;
  created_by?: string;
  rsvp_counts?: { going: number; waitlist: number };
};

export type EventRsvp = {
  id: string;
  event_id: string;
  name: string;
  email?: string;
  user_id?: string;
  guests_count: number;
  note?: string;
  status: 'going' | 'waitlist' | 'cancelled';
  created_at: string;
  updated_at: string;
};

export type PublicEventSubmission = {
  organisation_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone?: string;
  event_title: string;
  event_starts_at: string;
  event_ends_at?: string;
  venue_name?: string;
  venue_address?: string;
  description?: string;
  capacity?: number | null;
  cost_type?: 'free' | 'paid';
  cost_display?: string;
  accessibility_info?: string;
  cover_image_base64?: string;
  agreed_to_review: boolean;
};

export type EventSubmissionEmail = {
  id: string;
  kind: 'submission_ack' | 'changes_requested' | 'rejected' | 'published';
  to: string;
  subject: string;
  status: 'sent' | 'failed';
  message_id?: string | null;
  error?: string | null;
  sent_at: string;
  triggered_by?: string;
  context?: { note?: string; event_url?: string; event_id?: string };
  resend_of?: string | null;
};

export type EventSubmissionRow = {
  id: string;
  submission_ref: string;
  organisation_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone?: string | null;
  event_title: string;
  event_starts_at: string;
  event_ends_at?: string | null;
  venue_name?: string | null;
  venue_address?: string | null;
  description?: string | null;
  capacity?: number | null;
  cost_type?: string;
  cost_display?: string | null;
  accessibility_info?: string | null;
  cover_image_base64?: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'changes_requested';
  reviewer_notes?: string | null;
  resulting_event_id?: string | null;
  created_at: string;
  updated_at: string;
};


// ─────────────────────────────────────────────────────────────────────────
// Email template preview / test-send
// ─────────────────────────────────────────────────────────────────────────
//
// The CMS "Emails" panel uses these to render each transactional email
// in the browser (subject, preheader, desktop iframe, mobile iframe,
// light/dark mode preview) and one-click send a `[TEST]` copy to the
// configured recipient (defaults to hello@friendplace.com.au).

export type EmailTemplateMeta = {
  name: string;
  label: string;
  category: 'personal' | 'operational';
  signer: 'companion' | 'team';
  description: string;
  default_subject: string;
  default_preheader: string;
  html_url: string;
  render_url: string;
  send_url: string;
};

export type EmailPreviewList = {
  recipient: string;
  resend_configured: boolean;
  templates: EmailTemplateMeta[];
};

export type EmailRenderRequest = {
  companion?: 'george' | 'georgia';
  subject?: string;
  preheader?: string;
};

export type EmailSendRequest = EmailRenderRequest & {
  /** Optional real recipient. When set, the mail is sent to this
   *  address (subject NOT prefixed with [TEST]) and, if it matches
   *  a Founding Member awaiting contact, that founder's status is
   *  auto-advanced to "invited". Leave undefined to fall back to
   *  the configured EMAIL_PREVIEW_RECIPIENT test address. */
  to?: string;
};

export type EmailRenderResponse = {
  name: string;
  subject: string;
  preheader: string;
  html: string;
  text: string;
  companion: string;
};

export type EmailSendResponse = {
  ok: boolean;
  sent: boolean;
  reason?: string | null;
  recipient: string;
  subject: string;
  sender?: string;
  message_id?: string | null;
  http_status?: number | null;
  error_code?: string | null;
  delivery_note?: string | null;
  dashboard_url?: string | null;
  mode?: 'test' | 'real';
  founder_status_change?: {
    founder_id: string;
    from_status: string;
    to_status: string;
    at: string;
  } | null;
};

export type EmailMessageStatus = {
  ok: boolean;
  message_id: string;
  last_event: string | null;
  status_label: string;
  status_tone: 'success' | 'pending' | 'error' | 'unknown';
  created_at?: string | null;
  to?: string[] | null;
  from?: string | null;
  subject?: string | null;
  ses_message_id?: string | null;
  http_status: number;
  error?: string | null;
  dashboard_url: string;
};

// ─────────────────────────────────────────────────────────────────────────
// Enquiries — unified list of every public submission (Contact, Register
// Interest, Support, Report, Waitlist). Every row persists to the DB
// *before* any email is sent, so this view is the guaranteed source of
// truth even if outbound email delivery ever fails.
// ─────────────────────────────────────────────────────────────────────────

export type Enquiry = {
  kind: 'contact' | 'interest' | 'support' | 'report' | 'waitlist';
  kind_label: string;
  id?: string | null;
  name?: string | null;
  email?: string | null;
  subject?: string | null;
  message?: string | null;
  status: string;
  created_at?: string | null;
  meta?: Record<string, any>;
};

// ─── Founding Members CRM (Phase 1) ─────────────────────────────
export type CRMFoundingMemberStatus = 'registered' | 'invited' | 'joined' | 'opted_out';

export type CRMFoundingMember = {
  id: string;
  founder_number?: number | null;
  member_number?: number | null;
  member_number_display?: string | null;
  founder_number_locked?: boolean;
  is_reserved?: boolean;
  first_name?: string;
  last_name?: string;
  email?: string;
  state_country?: string;
  suburb?: string;
  state?: string;
  heard_from?: string;
  companion_choice?: 'george' | 'georgia' | null;
  status: CRMFoundingMemberStatus;
  admin_notes?: string;
  tags?: string[];
  source?: string;
  created_at?: string;
  updated_at?: string;
};

export type CRMFoundingMembersStats = {
  total: number;
  new_today: number;
  awaiting_contact: number;
  invited: number;
  joined: number;
  opted_out: number;
  latest: {
    id?: string;
    name?: string;
    email?: string;
    state_country?: string;
    created_at?: string;
    founder_number?: number | null;
  } | null;
};

export type CRMTimelineEvent = {
  at?: string;
  kind:
    | 'registered'
    | 'ack_sent'
    | 'email_sent'
    | 'status_change'
    | 'campaign_received'
    | 'campaign_failed';
  title: string;
  detail?: string;
  status_from?: string;
  status_to?: string;
  template?: string;
  subject?: string;
  message_id?: string;
  campaign_id?: string;
  campaign_name?: string;
  founder_number?: number;
  actor_email?: string;
};

export const foundingMembersCrmApi = {
  list: (opts: { status?: string; q?: string; limit?: number } = {}) => {
    const p = new URLSearchParams();
    if (opts.status) p.set('status', opts.status);
    if (opts.q) p.set('q', opts.q);
    p.set('limit', String(opts.limit || 500));
    return req<{ count: number; rows: CRMFoundingMember[] }>(
      'GET', `/cms/crm/founding-members?${p.toString()}`,
    );
  },
  stats: () => req<CRMFoundingMembersStats>('GET', '/cms/crm/founding-members/stats'),
  // Founder alignment recovery (item #10): link a founder whose app
  // account uses a DIFFERENT email to their register-interest record,
  // assigning their original founding number. Admin supplies user_id
  // or the email they signed up with — no guessing.
  linkAccount: (id: string, body: { user_id?: string; email?: string }) =>
    req<{
      ok: true;
      founder_number: number;
      linked_user: { id: string; email: string | null; first_name: string | null; username: string | null };
      member: CRMFoundingMember;
    }>('POST', `/cms/crm/founding-members/${id}/link-account`, body),
  // Merge an accidental duplicate registration into the record that should
  // survive. The target keeps its founder number; the source is retained
  // internally as merged history and must no longer count as an active founder.
  mergeDuplicate: (id: string, body: { target_id: string }) =>
    req<{
      ok: true;
      source_id: string;
      target_id: string;
      founder_number: number | null;
      target: CRMFoundingMember;
    }>('POST', `/cms/crm/founding-members/${id}/merge-duplicate`, body),
  update: (
    id: string,
    patch: Partial<Pick<CRMFoundingMember, 'status' | 'admin_notes' | 'tags'>>,
  ) => req<CRMFoundingMember>('PATCH', `/cms/crm/founding-members/${id}`, patch),
  // Edit Email — dry_run validates and checks duplicates without saving.
  editEmail: (id: string, body: { new_email: string; dry_run?: boolean }) =>
    req<{ ok: true; dry_run?: boolean; old_email: string; new_email: string; member?: CRMFoundingMember }>(
      'POST', `/cms/crm/founding-members/${id}/email`, body),
  // Permanently delete a registration. Refuses reserved slots (server
  // returns 403). Does NOT rewind the founder_number counter — that
  // is a deliberate separate operation. See backend for full rules.
  remove: (id: string) =>
    req<{
      ok: true;
      deleted_id: string;
      founder_number: number | null;
      email: string | null;
      first_name: string | null;
    }>('DELETE', `/cms/crm/founding-members/${id}`),
  timeline: (id: string) =>
    req<{ count: number; events: CRMTimelineEvent[] }>(
      'GET', `/cms/crm/founding-members/${id}/timeline`,
    ),
  // Admin recovery control (Neo, Feb 2026 — Vik's missing FMN
  // investigation). Attach a Founding Member number to a registration
  // that doesn't have one yet. REQUIRES a deliberate echo of the
  // row's first_name + email so the admin confirms the right record.
  // Server runs the SAME counter-based allocator the public confirm
  // flow uses, is idempotent, respects email_suppressions, and writes
  // a `cms_audit_log` entry. Fires the standard waitlist ack email
  // exactly once.
  allocateNumber: (
    id: string,
    body: { confirm_first_name: string; confirm_email: string },
  ) =>
    req<{
      ok: true;
      founder_number: number;
      founder_number_display: string;
      already_allocated: boolean;
      ack_sent: boolean;
      member_id: string;
    }>('POST', `/cms/crm/founding-members/${id}/allocate-number`, body),
};

export const enquiriesApi = {
  list: (kind?: string, limit = 200) => {
    const params = new URLSearchParams();
    if (kind) params.set('kind', kind);
    params.set('limit', String(limit));
    return req<{
      count: number;
      rows: Enquiry[];
      kinds: Array<{ key: string; label: string; count: number }>;
    }>('GET', `/cms/enquiries?${params.toString()}`);
  },
};

export type EmailSendingHealthCheck = {
  label: string;
  state: 'healthy' | 'needs_attention' | 'broken';
  detail?: string;
  message_id?: string;
  dashboard_url?: string;
  sent_at?: string;
};

export type EmailSendingHealth = {
  overall: 'healthy' | 'needs_attention' | 'broken';
  checks: EmailSendingHealthCheck[];
  recipient: string;
  resend_configured: boolean;
};

export const emailPreviewsApi = {
  list: () => req<EmailPreviewList>('GET', '/cms/email-previews'),
  previewToken: () =>
    req<{ token: string; expires_at: string; ttl_seconds: number }>(
      'POST', '/cms/email-previews/preview-token',
    ),
  render: (name: string, body: EmailRenderRequest) =>
    req<EmailRenderResponse>('POST', `/cms/email-previews/${name}/render`, body),
  send: (name: string, body: EmailSendRequest) =>
    req<EmailSendResponse>('POST', `/cms/email-previews/${name}/send`, body),
  sendAll: () => req<{
    ok: boolean;
    sent: number;
    recipient: string;
    reason?: string;
    results: Array<{ name: string; sent: boolean; subject: string }>;
  }>('POST', '/cms/email-previews/send-all'),
  status: (messageId: string) =>
    req<EmailMessageStatus>('GET', `/cms/email-previews/message/${messageId}/status`),
  sendingHealth: () =>
    req<EmailSendingHealth>('GET', '/cms/email-previews/sending-health'),
};


// ─── Campaigns (Phase 2A) ─────────────────────────────────────────
export type CampaignStatus = 'draft' | 'scheduled' | 'sending' | 'sent' | 'failed';

export type CampaignSelection = { selected_count: number; not_eligible_count: number; not_eligible: Array<{ id: string; first_name?: string; email: string; status?: string; reason: string }> };
export type CampaignAudienceFilter = {
  member_ids?: string[];
  statuses?: Array<'registered' | 'invited' | 'joined' | 'opted_out'>;
  tags_any?: string[];
  tags_all?: string[];
  exclude_reserved?: boolean;
  exclude_opted_out?: boolean;
  // CRM Phase 2C \u2014 target a saved segment. When set, the resolver
  // intersects the classic filter above with the segment's member list.
  segment_id?: string;
  // Outreach campaigns tag their audience by kind + category so the
  // Organisation Groups list can recognise a saved draft for a group.
  audience_kind?: string;
  outreach?: { category?: string; status?: string };
};

export type CampaignStats = {
  targeted: number;
  accepted: number;
  failed: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  // Iteration 3 (CRM Phase 2B) — Delivery & Engagement rollups.
  complained?: number;
  delayed?: number;
  unique_opens?: number;
  unique_clicks?: number;
  last_event_at?: string;
};

export type Campaign = {
  id: string;
  name: string;
  template: 'announcement' | 'invitation' | 'welcome';
  subject?: string;
  preheader?: string;
  // Optional per-campaign authorised sender and reply-to; empty uses backend default.
  from_email?: string | null;
  reply_to?: string | null;
  // iter164o: expanded from {george, georgia} to also accept
  // {team, none} so Community/Outreach campaigns can be signed by
  // The FriendPlace Team, and campaigns whose body already contains
  // its own closing can suppress the appended sign-off entirely.
  companion?: 'george' | 'georgia' | 'garry' | 'team' | 'none';
  title?: string;
  body_md?: string;
  cta_label?: string;
  cta_url?: string;
  // iter164q composer wiring for iter164p backend fields:
  //   greeting == null     -> legacy "Dear <first_name>," greeting
  //   greeting == ""       -> no greeting line at all
  //   greeting == "Dear [Contact name]," -> per-recipient substitution
  //   greeting == any other string       -> rendered verbatim
  greeting?: string | null;
  //   show_founder_badge == null  -> legacy (show pill iff founder_number)
  //   true                        -> show pill iff founder_number set
  //   false                       -> hard-suppress even when set
  show_founder_badge?: boolean | null;
  // Optional announcement-only app store badges + QR codes.
  include_app_links?: boolean;
  // Opt-in for CRM Registered → Invited tracking on successful campaign sends.
  counts_as_invitation?: boolean;
  audience_filter: CampaignAudienceFilter;
  status: CampaignStatus;
  stats: CampaignStats;
  created_at?: string;
  created_by?: string;
  updated_at?: string;
  scheduled_at?: string;
  sent_at?: string;
  finished_at?: string;
  sample_html?: string;
};

export type CampaignRecipient = {
  id: string;
  campaign_id: string;
  founder_id: string;
  founder_number?: number;
  first_name?: string;
  email: string;
  status: 'pending' | 'sent' | 'failed' | 'delivered' | 'opened' | 'clicked' | 'bounced' | 'complained';
  message_id?: string;
  sent_at?: string;
  error?: string;
  subject?: string;
  // Iteration 3 (CRM Phase 2B) — Resend webhook rollup fields.
  delivered_at?: string;
  first_opened_at?: string;
  first_clicked_at?: string;
  bounced_at?: string;
  complained_at?: string;
  delayed_at?: string;
  open_count?: number;
  click_count?: number;
  bounce_type?: string;
  bounce_message?: string;
  last_event_type?: string;
  last_event_at?: string;
};

export type CampaignRecipientEvent = {
  type:
    | 'email.sent'
    | 'email.delivered'
    | 'email.delivery_delayed'
    | 'email.opened'
    | 'email.clicked'
    | 'email.bounced'
    | 'email.complained'
    | string;
  at: string;
  meta?: {
    subject?: string;
    link_url?: string;
    bounce_type?: string;
    bounce_msg?: string;
    error?: string;
    http_status?: number;
    message_id?: string;
  };
};

export type CampaignSender = { address: string; name?: string; label?: string; default?: boolean };

export const campaignsApi = {
  senders: () => req<any>('GET', '/cms/campaigns/senders'),
  // Explicit preview / confirm: no emails sent or member numbers changed.
  inviteSyncPreview: (id: string) => req<any>('GET', `/cms/campaigns/${encodeURIComponent(id)}/sync-invited`),
  inviteSyncApply: (id: string) => req<any>('POST', `/cms/campaigns/${encodeURIComponent(id)}/sync-invited`, { confirm: 'INVITE' }),
  joinedSyncPreview: () => req<any>('GET', '/cms/crm/founding-members/joined-sync'),
  joinedSyncApply: () => req<any>('POST', '/cms/crm/founding-members/joined-sync', { confirm: 'JOINED' }),
  numberRecoveryPreview: () => req<any>('GET', '/cms/member-numbers/recovery'),
  numberRecoveryApply: () => req<any>('POST', '/cms/member-numbers/recovery', { confirm: 'ASSIGN' }),
  list: () => req<{ count: number; rows: Campaign[] }>('GET', '/cms/campaigns'),
  get:  (id: string) => req<Campaign & { recipients: CampaignRecipient[] }>('GET', `/cms/campaigns/${id}`),
  timeline: (id: string, recipientId: string) =>
    req<{ recipient: CampaignRecipient; events: CampaignRecipientEvent[] }>(
      'GET', `/cms/campaigns/${id}/recipients/${recipientId}/timeline`,
    ),
  create: (body: Partial<Campaign>) => req<Campaign>('POST', '/cms/campaigns', body),
  update: (id: string, patch: Partial<Campaign>) =>
    req<Campaign>('PATCH', `/cms/campaigns/${id}`, patch),
  remove: (id: string) => req<{ ok: boolean }>('DELETE', `/cms/campaigns/${id}`),
  followUp: (id: string, body: { member_ids: string[]; statuses: Array<'registered' | 'invited' | 'joined'>; copy_content: boolean; source_filters: { engagement: string; status: string } }) =>
    req<Campaign & { selected_member_count: number; rejected_member_ids: string[] }>('POST', `/cms/campaigns/${encodeURIComponent(id)}/follow-up`, body),
  previewAudience: (id: string) =>
    req<{ selection?: CampaignSelection; count: number; excluded_count?: number; excluded_do_not_email?: Array<{ email: string; organisation_name?: string; reason: string; suppressed_at?: string | null }>; sample: Array<{ id: string; first_name?: string; email: string; founder_number?: number; status?: string; tags?: string[] }> }>(
      'POST', `/cms/campaigns/${id}/preview-audience`,
    ),
  renderPreview: (id: string) =>
    req<{ subject: string; html: string; text: string; recipient?: { first_name?: string; email: string; founder_number?: number } | null }>(
      'POST', `/cms/campaigns/${id}/render-preview`,
    ),
  send: (id: string) =>
    req<{ ok: boolean; targeted: number; status: CampaignStatus; message: string }>(
      'POST', `/cms/campaigns/${id}/send`,
    ),
  schedule: (id: string, scheduledAtIso: string) =>
    req<Campaign>('POST', `/cms/campaigns/${id}/schedule`, { scheduled_at: scheduledAtIso }),
  unschedule: (id: string) =>
    req<Campaign>('POST', `/cms/campaigns/${id}/unschedule`),
  retryFailed: (id: string) =>
    req<{ retried: number; succeeded: number; failed_again: number; eligible: number; stats: Record<string, number> }>(
      'POST', `/cms/campaigns/${id}/retry-failed`,
    ),
};

// ---------------------------------------------------------------------------
// Segments — CRM Phase 2C
// ---------------------------------------------------------------------------
// A segment is a saved, named group of members. Predicate-driven so the
// schema doesn't need to change when we add a new filter type.

export type SegmentFilter = {
  id:          string;
  label:       string;
  emoji:       string;
  value_type:  'none' | 'text' | 'number' | 'boolean' | 'enum' | 'multi_enum' | 'days';
  value_hint:  { options?: string[]; options_source?: string; min?: number; max?: number; default?: number };
  description: string;
};

export type SegmentPredicateNode =
  | { op: 'filter'; id: string; value: unknown }
  | { op: 'and' | 'or' | 'nor'; children: SegmentPredicateNode[] }
  | { op: 'not'; child: SegmentPredicateNode };

export type Segment = {
  id:                 string;
  name:               string;
  emoji?:             string | null;
  description?:       string | null;
  predicate:          SegmentPredicateNode | Record<string, never>;
  predicate_summary?: string;
  last_count?:        number;
  last_counted_at?:   string;
  updated_at?:        string;
  created_at?:        string;
  created_by?:        string;
  archived?:          boolean;
  tags?:              string[];
};

export type SegmentPreview = {
  count:   number;
  summary: string;
  sample:  Array<{ id?: string; first_name?: string; username?: string; email?: string; suburb?: string; suburb_state?: string; interests?: string[]; avatar?: string }>;
};

export const segmentsApi = {
  list: () => req<{ items: Segment[]; count: number }>('GET', '/cms/segments'),
  filters: () => req<{ filters: SegmentFilter[] }>('GET', '/cms/segments/filters'),
  get:  (id: string) => req<Segment>('GET', `/cms/segments/${id}`),
  create: (body: Partial<Segment>) => req<Segment>('POST', '/cms/segments', body),
  update: (id: string, patch: Partial<Segment>) =>
    req<Segment>('PATCH', `/cms/segments/${id}`, patch),
  archive: (id: string) => req<{ ok: boolean }>('DELETE', `/cms/segments/${id}`),
  refreshCount: (id: string) => req<Segment>('POST', `/cms/segments/${id}/refresh-count`),
  preview: (predicate: SegmentPredicateNode | Record<string, never>) =>
    req<SegmentPreview>('POST', '/cms/segments/preview', { predicate }),
  // Campaign-drafting assistant \u2014 returns 1-3 saved segments that
  // look like a fit for the given subject/body. Snappy (no LLM).
  suggest: (body: { subject?: string; title?: string; body_md?: string; preheader?: string }) =>
    req<{ suggestions: Array<{ id: string; name: string; emoji?: string | null; count?: number; description?: string | null; confidence: number }> }>(
      'POST', '/cms/segments/suggest', body,
    ),
};

// ---------------------------------------------------------------------------
// Flyer Publishing Centre (Garry, 3 Aug 2026)
// ---------------------------------------------------------------------------
// Data-driven flyer library. Layouts come from the backend registry so the
// UI never hard-codes paper sizes or crop-mark rules — adding "DL flyer" or
// "postcard" later becomes a one-file backend change with zero MC edits.

export type FlyerField = {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'date' | 'time' | 'url' | 'select' | 'hidden';
  required?: boolean;
  help?: string;
  options?: string[];  // for select fields
};

export type FlyerLayout = {
  key: string;
  label: string;
  category: string;
  category_label: string;
  width_mm: number;
  height_mm: number;
  width_px: number;
  height_px: number;
  kind: 'single' | 'multi_up';
  tiles_across: number;
  tiles_down: number;
  tile_count: number;
  tile_size_mm: [number, number] | null;
  crop_marks: boolean;
  order: number;
  description: string;
};

export type FlyerLayoutCategory = {
  key: string;
  label: string;
  description: string;
  layouts: FlyerLayout[];
};

export type FlyerTemplate = {
  key: string;
  id: string;
  name: string;
  description: string;
  category: string;
  engine: string;
  fields: FlyerField[];
  supported_layouts: string[];
  default_layout: string;
  status: 'draft' | 'published' | 'archived';
  used_count: number;
  version: number;
  preview_image?: string | null;
  static_assets?: Record<string, string>;
  george_hint?: string;
  created_at?: string;
  updated_at?: string;
  published_at?: string | null;
  last_used_at?: string;
};

export const flyersApi = {
  listLayouts: () => req<{ categories: FlyerLayoutCategory[] }>('GET', '/cms/flyer-layouts'),
  listFieldLibrary: () => req<{ fields: FlyerField[] }>('GET', '/cms/flyer-fields'),
  list: (opts?: { status?: string; category?: string }) => {
    const q: string[] = [];
    if (opts?.status)   q.push(`status=${encodeURIComponent(opts.status)}`);
    if (opts?.category) q.push(`category=${encodeURIComponent(opts.category)}`);
    const qs = q.length ? `?${q.join('&')}` : '';
    return req<{ templates: FlyerTemplate[] }>('GET', `/cms/flyer-templates${qs}`);
  },
  get: (key: string) => req<FlyerTemplate>('GET', `/cms/flyer-templates/${key}`),
  publish:   (key: string) => req<FlyerTemplate>('POST', `/cms/flyer-templates/${key}/publish`),
  unpublish: (key: string) => req<FlyerTemplate>('POST', `/cms/flyer-templates/${key}/unpublish`),
  archive:   (key: string) => req<FlyerTemplate>('POST', `/cms/flyer-templates/${key}/archive`),
  duplicate: (key: string) => req<FlyerTemplate>('POST', `/cms/flyer-templates/${key}/duplicate`),
  update: (key: string, patch: Partial<FlyerTemplate>) =>
    req<FlyerTemplate>('PATCH', `/cms/flyer-templates/${key}`, patch),
  // Build the render URL — the caller passes it to <iframe> for print
  // or window.open() for download. `fields` is a free-form dict; any
  // key from the backend field library is a valid query param.
  renderUrl: (key: string, opts: { layout: string; fields?: Record<string, string | undefined> }): string => {
    const q = new URLSearchParams({ layout: opts.layout });
    for (const [k, v] of Object.entries(opts.fields || {})) {
      if (v !== undefined && v !== null && String(v).trim() !== '') q.set(k, String(v));
    }
    return `${BASE}/api/cms/flyer-templates/${key}/render?${q.toString()}`;
  },
  // Authenticated blob fetch — same URL as `renderUrl` but pulls the
  // bytes with the admin's Bearer token attached and hands back an
  // object URL suitable for <img src> and <iframe src>. Required
  // because the render endpoint sits behind CMS auth and browser
  // `<img>` requests don't attach the Authorization header. Caller
  // is responsible for `URL.revokeObjectURL(url)` when done —
  // typically in a useEffect cleanup.
  renderBlob: async (
    key: string,
    opts: { layout: string; fields?: Record<string, string | undefined> },
  ): Promise<{ url: string; contentType: string }> => {
    const q = new URLSearchParams({ layout: opts.layout });
    for (const [k, v] of Object.entries(opts.fields || {})) {
      if (v !== undefined && v !== null && String(v).trim() !== '') q.set(k, String(v));
    }
    const token = getToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetchWithRetry(
      `${BASE}/api/cms/flyer-templates/${key}/render?${q.toString()}`,
      { headers, cache: 'no-store' },
    );
    if (res.status === 401) {
      clearAuth();
      throw new Error('Session expired — please sign in again.');
    }
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(txt || `Render failed (${res.status})`);
    }
    const blob = await res.blob();
    return {
      url: URL.createObjectURL(blob),
      contentType: res.headers.get('Content-Type') || 'application/octet-stream',
    };
  },
};

// ---------------------------------------------------------------------------
// Share a Moment — Mission Control moderation
// ---------------------------------------------------------------------------
// The moments admin UI is intentionally lightweight: list, filter, feature
// Moment of the Week, hide, restore, delete, view reports. Everything else
// (edit caption, edit photos) is deliberately not exposed — moderators only
// remove or promote, never rewrite what a member said.

export type MomentReport = {
  id: string;
  user_id: string;
  user_name: string;
  reason: 'inappropriate' | 'spam' | 'not_respectful' | 'other';
  details?: string;
  created_at: string;
};

export type MomentComment = {
  id: string;
  user_id: string;
  user_name: string;
  user_avatar: string;
  body: string;
  created_at: string;
};

export type MomentRow = {
  id: string;
  caption: string;
  photos: string[];
  privacy: 'everyone' | 'friends';
  author_id: string;
  author_name: string;
  author_avatar: string;
  created_at: string;
  featured: boolean;
  featured_at?: string;
  hidden: boolean;
  hidden_at?: string;
  likes_count: number;
  comments_count: number;
  reports_count: number;
  reports: MomentReport[];
};

export type MomentDetail = MomentRow & { comments: MomentComment[] };

export type MomentsListResponse = {
  count: number;
  total: number;
  reported: number;
  hidden: number;
  featured_id?: string | null;
  rows: MomentRow[];
};

export type MomentAdminAction = 'feature' | 'unfeature' | 'hide' | 'restore' | 'clear_reports';

export const momentsApi = {
  list: (opts: { q?: string; filter?: 'all' | 'featured' | 'hidden' | 'reported'; limit?: number } = {}) => {
    const p = new URLSearchParams();
    if (opts.q) p.set('q', opts.q);
    if (opts.filter) p.set('filter', opts.filter);
    if (opts.limit) p.set('limit', String(opts.limit));
    const qs = p.toString();
    return req<MomentsListResponse>('GET', `/cms/moments${qs ? `?${qs}` : ''}`);
  },
  get: (id: string) => req<MomentDetail>('GET', `/cms/moments/${id}`),
  action: (id: string, action: MomentAdminAction) =>
    req<{ ok: boolean; action: MomentAdminAction }>('POST', `/cms/moments/${id}/action`, { action }),
  remove: (id: string) => req<{ ok: boolean }>('DELETE', `/cms/moments/${id}`),
};

// ============================================================================
// Notice Board + Local Events moderation (admin-only).
// Mirrors `momentsApi`'s lean shape: list → delete-with-confirm. Admins never
// edit a member's words; if copy is problematic the only action is remove.
// ============================================================================

export type NoticeBoardRow = {
  id: string;
  title: string;
  body: string;
  category: string;
  author_id: string;
  author_name: string;
  author_avatar: string;
  locality: string;
  created_at: string;
  active_from: string;
  active_to: string;
  has_image: boolean;
  reports_count: number;
  solved: boolean;
  hidden: boolean;
  hidden_at: string;
  hidden_by: string;
};

export type NoticeBoardListResponse = {
  count: number;
  total: number;
  reported: number;
  active: number;
  rows: NoticeBoardRow[];
};

export const noticeBoardApi = {
  list: (opts: { q?: string; category?: string; limit?: number } = {}) => {
    const p = new URLSearchParams();
    if (opts.q) p.set('q', opts.q);
    if (opts.category) p.set('category', opts.category);
    if (opts.limit) p.set('limit', String(opts.limit));
    const qs = p.toString();
    return req<NoticeBoardListResponse>('GET', `/cms/notice-board${qs ? `?${qs}` : ''}`);
  },
  hide:    (id: string) => req<{ ok: boolean; hidden: boolean }>('POST', `/cms/notice-board/${id}/hide`),
  restore: (id: string) => req<{ ok: boolean; hidden: boolean }>('POST', `/cms/notice-board/${id}/restore`),
  remove:  (id: string) => req<{ ok: boolean }>('DELETE', `/cms/notice-board/${id}`),
};

export type LocalEventRow = {
  id: string;
  title: string;
  emoji: string;
  description: string;
  location: string;
  date: string;       // YYYY-MM-DD
  time: string;       // HH:MM
  end_time: string;   // HH:MM (optional)
  host_id: string;
  host_name: string;
  locality: string;
  capacity: number | null;
  rsvps_count: number;
  recurrence: string;
  created_at: string;
  status: 'active' | 'cancelled' | 'archived' | 'hidden';
  hidden: boolean;
  hidden_at: string;
  hidden_by: string;
};

export type LocalEventsListResponse = {
  count: number;
  total: number;
  upcoming: number;
  cancelled: number;
  rows: LocalEventRow[];
};

export const localEventsApi = {
  list: (opts: { q?: string; status?: 'upcoming' | 'past' | 'all'; limit?: number } = {}) => {
    const p = new URLSearchParams();
    if (opts.q) p.set('q', opts.q);
    if (opts.status) p.set('status', opts.status);
    if (opts.limit) p.set('limit', String(opts.limit));
    const qs = p.toString();
    return req<LocalEventsListResponse>('GET', `/cms/local-events${qs ? `?${qs}` : ''}`);
  },
  hide:    (id: string) => req<{ ok: boolean; hidden: boolean }>('POST', `/cms/local-events/${id}/hide`),
  restore: (id: string) => req<{ ok: boolean; hidden: boolean }>('POST', `/cms/local-events/${id}/restore`),
  remove:  (id: string) => req<{ ok: boolean }>('DELETE', `/cms/local-events/${id}`),
};

// ============================================================================
// Comment-level moderation (Notice Board + Moments).
// Scalpel endpoints so admins can delete a single bad comment without
// yanking the entire parent post.
// ============================================================================

export type CommentRow = {
  id: string;
  user_id: string;
  user_name: string;
  user_avatar: string;
  text: string;
  created_at: string;
  replies?: CommentRow[];
};

export const noticeCommentsApi = {
  list: (noticeId: string) =>
    req<{ notice_title: string; comments: CommentRow[] }>('GET', `/cms/notice-board/${noticeId}/comments`),
  remove: (noticeId: string, commentId: string) =>
    req<{ ok: boolean }>('DELETE', `/cms/notice-board/${noticeId}/comments/${commentId}`),
};

export const momentCommentsApi = {
  list: (momentId: string) =>
    req<{ author_name: string; comments: CommentRow[] }>('GET', `/cms/moments/${momentId}/comments`),
  remove: (momentId: string, commentId: string) =>
    req<{ ok: boolean }>('DELETE', `/cms/moments/${momentId}/comments/${commentId}`),
};

// ============================================================================
// Community Groups — group post moderation + inline comment delete.
// ============================================================================

export type GroupPostRow = {
  photo_count?: number;
  photo_urls?: string[];
  report_count?: number;
  id: string;
  group_id: string;
  group_name: string;
  author_id: string;
  author_name: string;
  author_avatar: string;
  text: string;
  image: string;
  likes_count: number;
  comments_count: number;
  created_at: string;
  hidden: boolean;
  hidden_at: string;
  hidden_by: string;
};

export type GroupPostsListResponse = {
  count: number;
  total_posts: number;
  total_comments: number;
  total_groups: number;
  rows: GroupPostRow[];
};

export type GroupOption = { id: string; name: string };

export const groupPostsApi = {
  list: (opts: { q?: string; group_id?: string; limit?: number } = {}) => {
    const p = new URLSearchParams();
    if (opts.q) p.set('q', opts.q);
    if (opts.group_id) p.set('group_id', opts.group_id);
    if (opts.limit) p.set('limit', String(opts.limit));
    const qs = p.toString();
    return req<GroupPostsListResponse>('GET', `/cms/groups/posts${qs ? `?${qs}` : ''}`);
  },
  groups: () => req<{ rows: GroupOption[] }>('GET', `/cms/groups/list`),
  hide:    (id: string) => req<{ ok: boolean; hidden: boolean }>('POST', `/cms/groups/posts/${id}/hide`),
  restore: (id: string) => req<{ ok: boolean; hidden: boolean }>('POST', `/cms/groups/posts/${id}/restore`),
  remove: (id: string) =>
    req<{ ok: boolean; comments_removed: number }>('DELETE', `/cms/groups/posts/${id}`),
  comments: (postId: string) =>
    req<{ post_text: string; comments: CommentRow[] }>('GET', `/cms/groups/posts/${postId}/comments`),
  removeComment: (postId: string, commentId: string) =>
    req<{ ok: boolean }>('DELETE', `/cms/groups/posts/${postId}/comments/${commentId}`),
};

// ============================================================================
// FP Café — table message moderation.
// ============================================================================

export type CafeMessageRow = {
  id: string;
  table_id: string;
  table_name: string;
  user_id: string;
  user_name: string;
  user_avatar: string;
  text: string;
  image: string;
  created_at: string;
};

export type CafeMessagesListResponse = {
  count: number;
  window_days: number;
  total_window: number;
  tables_active: number;
  rows: CafeMessageRow[];
};

export type CafeTableOption = { id: string; name: string };

export const cafeMessagesApi = {
  list: (opts: { q?: string; table_id?: string; days?: number; limit?: number } = {}) => {
    const p = new URLSearchParams();
    if (opts.q) p.set('q', opts.q);
    if (opts.table_id) p.set('table_id', opts.table_id);
    if (opts.days) p.set('days', String(opts.days));
    if (opts.limit) p.set('limit', String(opts.limit));
    const qs = p.toString();
    return req<CafeMessagesListResponse>('GET', `/cms/cafe/messages${qs ? `?${qs}` : ''}`);
  },
  tables: () => req<{ rows: CafeTableOption[] }>('GET', `/cms/cafe/tables`),
  remove: (id: string) => req<{ ok: boolean }>('DELETE', `/cms/cafe/messages/${id}`),
};

// CSV export lives on the CRM URL for symmetry — this is a browser
// download so we just build the URL and let the browser fetch it
// with the standard auth header via a hidden fetch + blob dance.
export function csvExportUrl(opts: { status?: string; q?: string } = {}) {
  const p = new URLSearchParams();
  if (opts.status) p.set('status', opts.status);
  if (opts.q) p.set('q', opts.q);
  return `/cms/crm/founding-members.csv?${p.toString()}`;
}

/** Trigger a browser download of the Founding Members CSV using the
 *  admin's bearer token — can't use a plain <a href> because the
 *  endpoint is JWT-gated. Streams to a Blob, then simulates a click. */
export async function downloadFoundingMembersCsv(opts: { status?: string; q?: string } = {}): Promise<void> {
  const token = getToken();
  const res = await fetch(`${BASE}/api${csvExportUrl(opts)}`, {
    method: 'GET',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    cache: 'no-store',
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `CSV export failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const stamp = new Date().toISOString().slice(0, 10);
  a.download = `founding-members-${stamp}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}


export async function downloadMemberBackup(id: string, filename: string): Promise<void> {
  const token = getToken();
  const res = await fetch(`${BASE}/api/cms/member-backups/${encodeURIComponent(id)}/download`, {
    method: 'GET',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    cache: 'no-store',
  });
  if (!res.ok) throw new Error((await res.text().catch(() => '')) || `Download failed (${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}


// ============================================================================
// Marketing (iter159 launch) — Send Email, preview, history, contacts.
// All endpoints mounted under /api/cms/marketing/* so they inherit the same
// admin JWT auth as the rest of the CMS.
// ============================================================================

export type MarketingTemplate = {
  id: string;
  name: string;
  description: string;
  audience: 'person' | 'organisation' | 'any';
  supports_flyer: boolean;
  default_greeting_prefix: string;
};

export type MarketingFlyerAttach = {
  template_key: string;
  layout: string;
  field_values?: Record<string, string>;
  filename?: string | null;
};

export type MarketingPreviewIn = {
  template_id: string;
  recipient_email?: string;
  recipient_name?: string;
  recipient_type?: 'person' | 'organisation';
  organisation_name?: string;
  suburb?: string;
  subject_override?: string | null;
  additional_message?: string;
  flyer?: MarketingFlyerAttach | null;
};

export type MarketingPreviewOut = {
  subject: string;
  html: string;
  text: string;
  flyer: {
    filename: string;
    size_bytes: number;
    template_key: string;
    layout: string;
  } | null;
};

export type MarketingSendIn = MarketingPreviewIn & {
  recipient_email: string;         // required for send
  campaign_id?: string | null;
  tags?: string[];
};

export type MarketingSendOut = {
  ok: boolean;
  send_id: string;
  message_id: string | null;
  error: string | null;
  error_code: string | null;
  recipient_email: string;
  template_id: string;
};

export type MarketingSendRow = {
  id: string;
  created_at: string;
  campaign_id: string | null;
  template_id: string;
  recipient_email: string;
  recipient_name: string;
  recipient_type: string;
  organisation_name: string;
  suburb: string;
  subject: string;
  flyer_template: string | null;
  flyer_layout: string | null;
  flyer_filename: string | null;
  flyer_size_bytes: number | null;
  status: 'sent' | 'failed';
  message_id: string | null;
  error: string | null;
  error_code: string | null;
  http_status: number | null;
  initiator: string | null;
  tags: string[];
};

export type MarketingContactRow = {
  id: string;
  email: string;
  name?: string;
  recipient_type: 'person' | 'organisation';
  organisation_name?: string;
  suburb?: string;
  notes?: string;
  tags?: string[];
  created_at: string;
  updated_at: string;
  send_count?: number;
  last_send_id?: string;
  last_send_at?: string;
  last_send_status?: 'sent' | 'failed';
};

export const marketingApi = {
  listTemplates: (audience?: 'person' | 'organisation') =>
    req<{ templates: MarketingTemplate[] }>(
      'GET',
      `/cms/marketing/templates${audience ? `?audience=${audience}` : ''}`,
    ),

  preview: (body: MarketingPreviewIn) =>
    req<MarketingPreviewOut>('POST', '/cms/marketing/preview', body),

  send: (body: MarketingSendIn) =>
    req<MarketingSendOut>('POST', '/cms/marketing/send', body),

  listSends: (params?: { limit?: number; campaign_id?: string; recipient_email?: string }) => {
    const qs = new URLSearchParams();
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.campaign_id) qs.set('campaign_id', params.campaign_id);
    if (params?.recipient_email) qs.set('recipient_email', params.recipient_email);
    const s = qs.toString();
    return req<{ sends: MarketingSendRow[] }>('GET',
      `/cms/marketing/sends${s ? `?${s}` : ''}`);
  },

  listContacts: (params?: { q?: string; recipient_type?: string; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.recipient_type) qs.set('recipient_type', params.recipient_type);
    if (params?.limit) qs.set('limit', String(params.limit));
    const s = qs.toString();
    return req<{ contacts: MarketingContactRow[] }>('GET',
      `/cms/marketing/contacts${s ? `?${s}` : ''}`);
  },

  getContact: (email: string) =>
    req<MarketingContactRow>('GET', `/cms/marketing/contacts/${encodeURIComponent(email)}`),
};


// ============================================================================
// iter160a — Outreach organisations + unified CRM status.
// ============================================================================

export type OutreachStatus =
  | 'not_contacted' | 'contacted' | 'awaiting_reply' | 'replied'
  | 'joined' | 'declined' | 'bounced' | 'unsubscribed';

export type OutreachOrg = {
  id: string;
  organisation_name: string;
  email: string;
  contact_name: string;
  phone: string;
  category: string;
  tags: string[];
  suburb: string;
  state: string;
  notes: string;
  status: OutreachStatus;
  last_contact_at: string | null;
  last_reply_at: string | null;
  communications: Array<{ kind: string; at: string; [k: string]: any }>;
  created_at: string;
  updated_at: string;
  // iter164bd — hard suppression state (annotated by the backend).
  email_suppressed?: boolean;
  suppression_reason?: 'unsubscribed' | 'hard_bounce' | 'spam_complaint' | 'manual' | null;
  suppressed_at?: string | null;
  suppressed_source?: string | null;
};

export type OutreachOrgIn = {
  organisation_name: string;
  email: string;
  contact_name?: string;
  phone?: string;
  category?: string;
  tags?: string[];
  suburb?: string;
  state?: string;
  notes?: string;
  status?: OutreachStatus;
};

export const outreachApi = {
  meta: () => req<{ statuses: OutreachStatus[]; categories: string[] }>('GET', '/cms/outreach/meta'),
  list: (params?: { q?: string; category?: string; status?: OutreachStatus; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.category) qs.set('category', params.category);
    if (params?.status) qs.set('status', params.status);
    if (params?.limit) qs.set('limit', String(params.limit));
    const s = qs.toString();
    return req<{ organisations: OutreachOrg[] }>('GET', `/cms/outreach/organisations${s ? `?${s}` : ''}`);
  },
  get: (id: string) => req<OutreachOrg>('GET', `/cms/outreach/organisations/${id}`),
  create: (body: OutreachOrgIn) => req<OutreachOrg>('POST', '/cms/outreach/organisations', body),
  update: (id: string, body: OutreachOrgIn) => req<OutreachOrg>('PATCH', `/cms/outreach/organisations/${id}`, body),
  del: (id: string) => req<{ ok: true }>('DELETE', `/cms/outreach/organisations/${id}`),
  markReplied: (id: string, body: { subject?: string; body?: string; direction?: 'inbound' | 'outbound'; campaign_id?: string }) =>
    req<OutreachOrg>('POST', `/cms/outreach/organisations/${id}/mark-replied`, body),
  log: (id: string, body: { kind: string; body?: string }) =>
    req<OutreachOrg>('POST', `/cms/outreach/organisations/${id}/log`, body),
};

export type CrmStatus = {
  email: string;
  status: OutreachStatus;
  reason: string;
  last_outbound_at: string | null;
  last_inbound_at: string | null;
  last_our_reply_at: string | null;
  sources: {
    founding_member: boolean;
    outreach_org: boolean;
    campaign_recipients_count: number;
    marketing_sends_count: number;
    inbound_replies_count: number;
  };
  founding_member_status: string | null;
  outreach_status: string | null;
};

export const crmApi = {
  statusFor: (email: string) => req<CrmStatus>('GET', `/cms/crm/status-for/${encodeURIComponent(email)}`),
  awaitingReply: (limit = 200) => req<{ rows: Array<any> }>('GET', `/cms/crm/awaiting-reply?limit=${limit}`),
  needsFollowUp: (days = 7, limit = 200) => req<{ rows: Array<any> }>('GET', `/cms/crm/needs-follow-up?days=${days}&limit=${limit}`),
};



// ============================================================================
// iter160b — Inbound replies inbox.
// ============================================================================

export type ReplyChannel = 'email' | 'phone' | 'in_person' | 'sms' | 'other';

export type ReplyResolutionKind = 'replied' | 'no_reply_needed';

export type InboundReply = {
  id: string;
  from_email: string;
  from_name: string;
  subject: string;
  body: string;
  channel: ReplyChannel;
  campaign_id: string | null;
  campaign_name: string | null;
  related_send_id: string | null;
  outreach_id: string | null;
  founder_id: string | null;
  received_at: string;
  created_at: string;
  created_by: string | null;
  read: boolean;
  resolved: boolean;
  resolved_at: string | null;
  resolved_by: string | null;
  /**
   * iter164g: resolution audit fields. Populated when the reply is
   * closed. ``resolution_kind === "no_reply_needed"`` means the admin
   * used the "Resolve without sending" action — no outbound email was
   * sent, but the row stays in history with the reason preserved on
   * ``resolution_note``.
   */
  resolution_kind: ReplyResolutionKind | null;
  resolution_note: string | null;
  notes: string;
};

export type StaleRepliesResponse = {
  days: number;
  count: number;
  replies: Array<Pick<
    InboundReply,
    'id' | 'from_email' | 'from_name' | 'subject' | 'channel' |
    'campaign_id' | 'campaign_name' | 'received_at' | 'read'
  >>;
};

export type ReplyIn = {
  from_email: string;
  from_name?: string;
  subject?: string;
  body?: string;
  channel?: ReplyChannel;
  campaign_id?: string;
  related_send_id?: string;
  received_at?: string;
  notes?: string;
};

export const repliesApi = {
  list: (params?: {
    read?: boolean; resolved?: boolean; campaign_id?: string; q?: string; limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params?.read !== undefined) qs.set('read', String(params.read));
    if (params?.resolved !== undefined) qs.set('resolved', String(params.resolved));
    if (params?.campaign_id) qs.set('campaign_id', params.campaign_id);
    if (params?.q) qs.set('q', params.q);
    if (params?.limit) qs.set('limit', String(params.limit));
    const s = qs.toString();
    return req<{ replies: InboundReply[]; unread_count: number; awaiting_count: number }>(
      'GET', `/cms/replies${s ? `?${s}` : ''}`,
    );
  },
  unreadCount: () => req<{ unread_count: number; awaiting_count: number }>(
    'GET', '/cms/replies/unread-count',
  ),
  get: (id: string) => req<InboundReply>('GET', `/cms/replies/${id}`),
  create: (body: ReplyIn) => req<InboundReply>('POST', '/cms/replies', body),
  markRead: (id: string, read = true) => req<InboundReply>(
    'PATCH', `/cms/replies/${id}/read`, { read },
  ),
  /**
   * iter164g: pass an optional resolution kind + note when closing a
   * reply. When ``resolved === true`` and no ``resolution_kind`` is
   * given, the backend leaves it null (legacy path, treated as an
   * outbound reply for outreach-status purposes). Explicit
   * ``"no_reply_needed"`` marks the item as resolved without sending
   * any outbound email — the note is retained on the reply document
   * for audit.
   */
  markResolved: (
    id: string,
    resolved = true,
    opts?: { resolution_kind?: ReplyResolutionKind; resolution_note?: string },
  ) => req<InboundReply>(
    'PATCH', `/cms/replies/${id}/resolve`,
    {
      resolved,
      ...(opts?.resolution_kind ? { resolution_kind: opts.resolution_kind } : {}),
      ...(opts?.resolution_note ? { resolution_note: opts.resolution_note } : {}),
    },
  ),
  stale: (params?: { days?: number; limit?: number }) => {
    const qs = new URLSearchParams();
    if (params?.days)  qs.set('days',  String(params.days));
    if (params?.limit) qs.set('limit', String(params.limit));
    const s = qs.toString();
    return req<StaleRepliesResponse>('GET', `/cms/replies/stale${s ? `?${s}` : ''}`);
  },
  del: (id: string) => req<{ ok: true }>('DELETE', `/cms/replies/${id}`),
};


// ============================================================================
// Reminders (iter162; api-client migration iter164g)
// ============================================================================

export type ReminderRecurrence = 'none' | 'daily' | 'weekly' | 'monthly';
export type ReminderStatus = 'pending' | 'completed' | 'cancelled';

export type Reminder = {
  id: string;
  title: string;
  note: string;
  due_at: string;
  recurrence: ReminderRecurrence;
  status: ReminderStatus;
  created_at: string;
  completed_at: string | null;
  created_by?: string | null;
};

export type ReminderIn = {
  title: string;
  note?: string;
  due_at: string;
  recurrence?: ReminderRecurrence;
};

/**
 * iter164g: routed through the shared ``req`` client so reminders
 * gain the same retry + 401 auto-clear behaviour every other admin
 * surface already has. Behaviour identical to the previous inline
 * ``apiFetch`` used by ``/admin/reminders``.
 */
export const remindersApi = {
  list: (status?: ReminderStatus | 'all') => {
    const s = status && status !== 'all' ? `?status=${status}` : '';
    return req<{ items: Reminder[] }>('GET', `/cms/reminders${s}`);
  },
  create: (body: ReminderIn) => req<Reminder>('POST', '/cms/reminders', body),
  patch:  (id: string, body: Partial<ReminderIn>) =>
    req<Reminder>('PATCH', `/cms/reminders/${id}`, body),
  complete: (id: string) => req<Reminder>('POST', `/cms/reminders/${id}/complete`),
  del: (id: string) => req<{ ok: true }>('DELETE', `/cms/reminders/${id}`),
};


// ============================================================================
// Butterfly Points — manual recognition (iter164h)
// ============================================================================

export type BpPersona = 'george' | 'georgia';
export type BpLedgerKind = 'award' | 'reversal';

export type BpLedgerEntry = {
  id: string;
  user_id: string;
  amount: number;
  reason: string;
  persona: BpPersona | null;
  kind: BpLedgerKind;
  reverses_id: string | null;
  reversed_at: string | null;
  reversed_by_ledger_id: string | null;
  admin_id: string | null;
  admin_email: string | null;
  admin_name: string | null;
  notification_id: string | null;
  created_at: string;
};

export type BpPolicy = {
  amount_min: number;
  amount_max: number;
  amount_soft_warn: number;
  reason_min: number;
  reason_max: number;
  personas: BpPersona[];
};

export type BpPreview = {
  title: string;
  body: string;
  persona_name: string;
  persona_avatar: string;
};

export const butterflyPointsApi = {
  policy: () =>
    req<BpPolicy>('GET', '/cms/members/butterfly-points/policy'),
  preview: (body: { amount: number; reason: string; persona: BpPersona }) =>
    req<BpPreview>('POST', '/cms/members/butterfly-points/preview', body),
  list: (userId: string) =>
    req<{ user_id: string; points: number; badges: string[]; ledger: BpLedgerEntry[] }>(
      'GET', `/cms/members/${userId}/butterfly-points`,
    ),
  award: (userId: string, body: { amount: number; reason: string; persona: BpPersona }) =>
    req<BpLedgerEntry>(
      'POST', `/cms/members/${userId}/butterfly-points/award`, body,
    ),
  reverse: (userId: string, ledgerId: string, body: { reason: string }) =>
    req<{ original: BpLedgerEntry; reversal: BpLedgerEntry }>(
      'POST', `/cms/members/${userId}/butterfly-points/${ledgerId}/reverse`, body,
    ),
};
