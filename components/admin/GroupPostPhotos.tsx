'use client';

import { useEffect, useState } from 'react';
import { API_BASE } from '@/lib/api-base';
import { getToken, clearAuth } from '@/lib/cms-auth';

function ProtectedPhoto({ path, index }: { path: string; index: number }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    setSrc(null); setFailed(false);
    async function load() {
      // Never attach admin credentials to arbitrary URLs or follow redirects.
      if (!/^\/api\/cms\/groups\/posts\/[A-Za-z0-9_-]+\/photo\/[0-5]$/.test(path)) throw new Error('Invalid photo path');
      const token = getToken();
      if (!token) throw new Error('Sign in required');
      const response = await fetch(API_BASE + path, {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
        redirect: 'error', signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.status === 401 && getToken() === token) clearAuth();
      if (!response.ok || !/^image\/jpeg(?:;|$)/i.test(response.headers.get('content-type') || '')) throw new Error('Photo unavailable');
      const blob = await response.blob();
      if (controller.signal.aborted || getToken() !== token) return;
      objectUrl = URL.createObjectURL(blob);
      setSrc(objectUrl);
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [path]);
  return src ? <img src={src} alt={'Group photo ' + (index + 1)} style={{ maxWidth: '100%', maxHeight: 480, objectFit: 'contain', borderRadius: 8 }} /> :
    <span role="status">{failed ? 'Photo unavailable' : 'Loading photo…'}</span>;
}

export default function GroupPostPhotos({ urls, count }: { urls?: string[]; count?: number }) {
  const [open, setOpen] = useState(false);
  const paths = Array.isArray(urls) ? urls.filter((p): p is string => typeof p === 'string').slice(0, 6) : [];
  if (!paths.length && !count) return null;
  return <div style={{ marginTop: 8 }}>
    <button type="button" onClick={() => setOpen(v => !v)} disabled={!paths.length} aria-expanded={open}>
      {open ? 'Hide' : 'View'} {count ?? paths.length} photo(s)
    </button>
    {open && <div style={{ display: 'grid', gap: 8, marginTop: 8 }}>
      {paths.map((path, index) => <ProtectedPhoto key={path + ':' + index} path={path} index={index} />)}
    </div>}
  </div>;
}
