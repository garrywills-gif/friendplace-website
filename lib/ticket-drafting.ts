import { API_BASE } from './api-base';
import { getToken, clearAuth } from './cms-auth';
import type { Case } from './mcgs-api';
import type { ActionPreviewPayload } from '@/components/mcgs/ActionPreview';

export function ticketIdFromCase(record: Pick<Case, 'case_key'>): string | null {
  const match = /^support_ticket:([a-zA-Z0-9_-]+)$/.exec(record.case_key || '');
  return match?.[1] || null;
}

export function isTicketDraftRequest(message: string, onTicketPage = false): boolean {
  const text = message.toLowerCase().replace(/[’']/g, '');
  if (/\b(dont|do not|never|stop)\b.{0,30}\b(draft|write|prepare|compose)\b/.test(text)) return false;
  return /\b(draft|write|prepare|compose)\b/.test(text)
    && /\b(reply|replies|response|responses|respond)\b/.test(text)
    && (onTicketPage || /\b(tickets?|support)\b/.test(text));
}

// This endpoint only proposes text. Sending remains an explicit action in
// ActionPreview; never substitute the Bridge case UUID for the ticket ID.
export async function draftTicketReply(record: Pick<Case, 'id' | 'case_key'>): Promise<ActionPreviewPayload> {
  const ticketId = ticketIdFromCase(record);
  if (!ticketId) throw new Error('Open a support ticket before asking George to draft its reply.');
  const token = getToken();
  const response = await fetch(API_BASE + '/api/mcgs/proposals/ticket-reply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (token || '') },
    body: JSON.stringify({ ticket_id: ticketId }),
    cache: 'no-store',
  });
  if (response.status === 401) clearAuth();
  if (!response.ok) throw new Error('George could not prepare this ticket reply (' + response.status + '). Please try again.');
  const preview = await response.json();
  if (preview.error) throw new Error(preview.error);
  if (preview.action_type !== 'ticket_reply' || preview.target?.kind !== 'support_ticket'
    || preview.target?.id !== ticketId || typeof preview.draft !== 'string' || !preview.draft.trim()) {
    throw new Error('George did not return a draft for this ticket. Nothing has been sent.');
  }
  return { ...preview, case_id: record.id };
}
