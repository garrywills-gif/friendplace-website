import { NextResponse } from 'next/server';
import { API_BASE } from '@/lib/api-base';

const permission = 'I give FriendPlace permission to publish my story on the public FriendPlace website using my chosen display name.';

export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return NextResponse.json({ ok: false }, { status: 415 });
  }

  let input;
  try {
    const body = await request.text();
    if (body.length > 24000) return NextResponse.json({ ok: false }, { status: 413 });
    input = JSON.parse(body);
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const story = typeof input?.story === 'string' ? input.story.trim() : '';
  const email = typeof input?.email === 'string' ? input.email.trim() : '';
  const firstName = typeof input?.firstName === 'string' ? input.firstName.trim() : '';
  const credit = input?.credit;
  if (!story || story.length > 3000 || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      (credit !== 'anonymous' && credit !== 'first-name') ||
      (credit === 'first-name' && (!firstName || firstName.length > 60 || /[\r\n]/.test(firstName))) ||
      input?.permission !== true) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const name = credit === 'first-name' ? firstName : 'Anonymous';
  const message = ['FriendPlace story submission', `Public credit: ${name}`, `Permission given: ${permission}`, '', story].join('\n');
  try {
    const response = await fetch(`${API_BASE.replace(/\/$/, '')}/api/public/contact`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, reason: 'general', message }),
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    });
    await response.body?.cancel();
    return NextResponse.json({ ok: response.ok }, { status: response.ok ? 200 : response.status === 429 ? 429 : 502 });
  } catch {
    return NextResponse.json({ ok: false }, { status: 502 });
  }
}
