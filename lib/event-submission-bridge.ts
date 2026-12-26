import { mcgsApi } from './mcgs-api';

type ReviewedSubmission = { id: string; status: string };
const OPEN_STATUSES = ['NEW', 'SEEN', 'OPEN', 'IN_REVIEW', 'SNOOZED', 'ESCALATED'];

// Match the stable submission ID, never an event title or a general
// event-moderation case. Publishing the resulting event is a separate action.
export async function resolveReviewedEventAlerts(submissions: ReviewedSubmission[]): Promise<number> {
  const reviewed = new Map(submissions
    .filter(submission => submission.status === 'approved' || submission.status === 'rejected')
    .map(submission => ['event_submission:' + submission.id, submission]));
  if (!reviewed.size) return 0;
  const result = await mcgsApi.listCases({
    limit: 500, status: OPEN_STATUSES, producer: ['event_submission'],
  });
  if (!Array.isArray(result.items)) throw new Error('Event alerts could not be checked.');
  let resolved = 0;
  const seen = new Set<string>();
  for (const item of result.items) {
    const submission = reviewed.get(item.case_key);
    if (!submission || !OPEN_STATUSES.includes(item.status) || seen.has(item.id)) continue;
    seen.add(item.id);
    try {
      await mcgsApi.transitionCase(item.id, 'RESOLVED', {
        resolved_action: 'event_submission_' + submission.status,
        notes: 'Submission ' + submission.id + ' was ' + submission.status + '. Review completed.',
      });
      resolved += 1;
    } catch (error) {
      // Another admin or a concurrent refresh may have already closed it.
      const fresh = await mcgsApi.getCase(item.id);
      if (fresh.status !== 'RESOLVED' && fresh.status !== 'DISMISSED') throw error;
    }
  }
  return resolved;
}
