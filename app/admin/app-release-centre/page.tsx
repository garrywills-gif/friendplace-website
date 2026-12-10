'use client';

import { useEffect, useState } from 'react';
import { AdminShell } from '@/components/admin/AdminShell';
import { getToken } from '@/lib/cms-auth';

type Release = { name?: string; state?: string; buildNumbers: number[] };

// Dates confirmed from the FriendPlace release and review screens (Sydney time).
const confirmedDates: Partial<Record<number, { submitted?: string; published?: string }>> = {
  1093: { submitted: '9 Dec 2026', published: '10 Dec 2026' },
};

const statuses: Record<string, string> = {
  DRAFT: 'Draft',
  NOT_SENT_FOR_REVIEW: 'Ready to send for review',
  IN_REVIEW: 'In review',
  APPROVED_NOT_PUBLISHED: 'Approved, awaiting publication',
  NOT_APPROVED: 'Rejected',
  PUBLISHED: 'Published',
};

export default function ReleaseCentre() {
  return process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview' ? <ReleasePanels showTitle /> : (
    <AdminShell title="App Release Centre">
      <ReleasePanels />
    </AdminShell>
  );
}

function ReleasePanels({ showTitle = false }: { showTitle?: boolean }) {
  const [releases, setReleases] = useState<Release[]>([]);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  async function refresh(signal?: AbortSignal) {
    setState('loading');
    try {
      const token = getToken();
      const response = await fetch('/api/release-centre/google-play-check', {
        signal,
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!response.ok) throw new Error('Google Play unavailable');
      const data = await response.json();
      setReleases(data.releases);
      setLastChecked(new Date());
      setState('ready');
    } catch {
      if (!signal?.aborted) setState('error');
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, []);

  return (
    <main style={{ maxWidth: 920, margin: '24px auto', padding: '0 24px', color: '#0A2540' }}>
      <p style={{ color: '#475569' }}>Engine Room / FriendPlace</p>
      {showTitle && <h1 style={{ fontSize: 28, lineHeight: 1.25, fontWeight: 700, margin: '6px 0 0' }}>App Release Centre</h1>}
      <section style={{ border: '1px solid #CBD5E1', borderRadius: 12, padding: 20, margin: '24px 0' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <h2 style={{ fontSize: 22, lineHeight: 1.3, fontWeight: 650, margin: 0 }}>Google Play</h2>
          <button type="button" onClick={() => void refresh()} disabled={state === 'loading'}>Refresh</button>
        </div>
        <p>Production track · Read-only</p>
        {lastChecked && (
          <p style={{ color: '#475569', fontSize: 14 }}>
            Last checked {lastChecked.toLocaleString('en-AU', {
              day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit',
              timeZone: 'Australia/Sydney', timeZoneName: 'short',
            })}
          </p>
        )}
        {state === 'loading' && <p role="status">Checking Google Play…</p>}
        {state === 'error' && <p role="alert">Couldn’t read Google Play releases. Try refreshing.</p>}
        {state === 'ready' && (releases.length ? (
          <ul style={{ listStyle: 'none', padding: 0 }}>
            {releases.map((release, index) => (
              <li key={index} style={{ borderTop: '1px solid #E2E8F0', padding: '12px 0' }}>
                <strong>{release.name || 'Unnamed release'}</strong>
                <div>{statuses[release.state?.replace('RELEASE_LIFECYCLE_STATE_', '') ?? ''] ?? 'Status unavailable'}</div>
                {release.buildNumbers.map(build => {
                  const dates = confirmedDates[build];
                  if (!dates) return null;
                  const published = release.state === 'RELEASE_LIFECYCLE_STATE_PUBLISHED';
                  return (
                    <div key={build} style={{ color: '#475569', fontSize: 14 }}>
                      {dates.submitted && <span>Submitted {dates.submitted}</span>}
                      {dates.submitted && dates.published && published && ' · '}
                      {dates.published && published && <span>Published {dates.published}</span>}
                    </div>
                  );
                })}
                <div>{release.buildNumbers.length ? `Build ${release.buildNumbers.join(', ')}` : 'Build number unavailable'}</div>
              </li>
            ))}
          </ul>
        ) : <p>Google Play returned no releases for this track.</p>)}
      </section>
      <section style={{ border: '1px solid #CBD5E1', borderRadius: 12, padding: 20 }}>
        <h2 style={{ fontSize: 22, lineHeight: 1.3, fontWeight: 650, margin: 0 }}>Apple App Store</h2>
        <p>Check FriendPlace’s iOS releases and review status in App Store Connect.</p>
        <a
          href="https://appstoreconnect.apple.com/apps/6796969555/distribution"
          target="_blank"
          rel="noopener noreferrer"
          style={{ display: 'inline-block', marginTop: 8, padding: '8px 14px', borderRadius: 8, background: '#0A2540', color: '#fff', textDecoration: 'none' }}
        >
          Open App Store Connect
        </a>
      </section>
    </main>
  );
}
