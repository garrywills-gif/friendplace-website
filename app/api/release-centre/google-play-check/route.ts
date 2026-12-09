export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { getVercelOidcToken } from '@vercel/oidc';
import { API_BASE } from '@/lib/api-base';

const provider = 'iam.googleapis.com/projects/967105994251/locations/global/workloadIdentityPools/friendplace-release-preview/providers/vercel-preview';
const account = 'friendplace-release-reader@project-65a27dfb-9456-4800-895.iam.gserviceaccount.com';
const playScope = 'https://www.googleapis.com/auth/androidpublisher';

function result(stage: string, upstreamStatus?: number, releases?: unknown[]) {
  return Response.json({ stage, upstreamStatus, releases }, {
    status: stage === 'connected' ? 200 : 502,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

export async function GET(request: Request) {
  const environment = process.env.VERCEL_ENV;
  const protectedPreview = environment === 'preview' &&
    Boolean(process.env.VERCEL_URL) && request.headers.get('host') === process.env.VERCEL_URL;
  if (!protectedPreview && environment !== 'production') {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  if (environment === 'production') {
    const headers = { 'Cache-Control': 'private, no-store' };
    const authorization = request.headers.get('authorization');
    if (!authorization?.startsWith('Bearer ')) {
      return Response.json({ stage: 'admin-sign-in-required' }, { status: 401, headers });
    }

    try {
      const session = await fetch(`${API_BASE}/api/cms/auth/me`, {
        headers: { Authorization: authorization },
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
      });
      if (session.status === 401 || session.status === 403) {
        return Response.json({ stage: 'admin-sign-in-required' }, { status: session.status, headers });
      }
      if (!session.ok) return result('admin-verification-unavailable');
      const admin = await session.json();
      if (typeof admin?.id !== 'string' || !admin.id || typeof admin.email !== 'string' || !admin.email) {
        return result('admin-verification-unavailable');
      }
    } catch {
      return result('admin-verification-unavailable');
    }
  }

  let stage = 'vercel-identity';
  try {
    const identity = await getVercelOidcToken({ audience: `https://${provider}` });
    stage = 'google-token-exchange';
    const exchange = await fetch('https://sts.googleapis.com/v1/token', {
      method: 'POST',
      body: new URLSearchParams({
        audience: `//${provider}`,
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
        subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
        subject_token: identity,
        scope: 'https://www.googleapis.com/auth/cloud-platform',
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!exchange.ok) return result(stage, exchange.status);
    const { access_token: federatedToken } = await exchange.json();

    stage = 'google-service-account';
    const impersonation = await fetch(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${account}:generateAccessToken`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${federatedToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: [playScope], lifetime: '300s' }),
      signal: AbortSignal.timeout(8000),
    });
    if (!impersonation.ok) return result(stage, impersonation.status);
    const { accessToken } = await impersonation.json();

    stage = 'google-play-releases';
    const releases = await fetch('https://androidpublisher.googleapis.com/androidpublisher/v3/applications/au.com.friendplace.app/tracks/production/releases', {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!releases.ok) return result(stage, releases.status);
    const payload = await releases.json();
    if (!payload || typeof payload !== 'object' || (payload.releases !== undefined && !Array.isArray(payload.releases))) {
      return result(stage);
    }
    const summaries = (payload.releases ?? []).map((release: {
      releaseName?: string;
      releaseLifecycleState?: string;
      activeArtifacts?: { versionCode?: number }[];
    }) => ({
      name: release.releaseName,
      state: release.releaseLifecycleState,
      buildNumbers: (release.activeArtifacts ?? []).map(artifact => artifact.versionCode).filter(Number.isSafeInteger),
    }));
    return result('connected', releases.status, summaries);
  } catch {
    return result(stage);
  }
}
