import { NextRequest, NextResponse } from 'next/server';
import { API_BASE } from '@/lib/api-base';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;
type Result = { name: string; status: 'ok' | 'degraded' | 'unknown'; note: string; ms?: number };
let lastRun = 0;
let running = false;
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
async function request(path: string, token?: string, body?: object) {
  const url = new URL(API_BASE.replace(/\/$/, '') + '/api' + path);
  if (url.protocol !== 'https:') throw new Error('HTTPS required');
  const response = await fetch(url, { method: body ? 'POST' : 'GET', headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? {'Content-Type':'application/json'} : {}) }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000) });
  if (!response.ok) { await response.body?.cancel(); return { status: response.status, data: null as unknown }; }
  // Limit response size and never return raw member data to the browser.
  const reader = response.body?.getReader();
  if (!reader) return {status: response.status, data: null};
  const decoder = new TextDecoder(); let bytes = 0; let content = '';
  try { while (true) { const chunk = await reader.read(); if (chunk.done) break; bytes += chunk.value.byteLength; if (bytes > 2000000) throw new Error('Response too large'); content += decoder.decode(chunk.value, {stream:true}); } content += decoder.decode(); }
  finally { await reader.cancel().catch(() => {}); }
  return {status: response.status, data: JSON.parse(content) as unknown};
}
export async function POST(req: NextRequest) {
  const auth = req.headers.get('authorization') || '';
  if (!/^Bearer [^\s]+$/.test(auth)) return reply({error:'Administrator sign-in required.'}, 401);
  try {
    const admin = await request('/cms/auth/me', auth.slice(7));
    if (admin.status !== 200 || !obj(admin.data) || typeof admin.data.id !== 'string') return reply({error:'Administrator sign-in could not be verified.'}, 403);
  } catch { return reply({error:'Administrator verification unavailable.'}, 503); }
  if (running || Date.now() - lastRun < 300000) return reply({error:'Checks are limited to once every five minutes per server instance.'}, 429);
  const email = process.env.APP_HEALTH_TEST_EMAIL;
  const password = process.env.APP_HEALTH_TEST_PASSWORD;
  if (!email || !password) return reply({error:'Test account credentials are not configured in this deployment.'}, 503);
  running = true; lastRun = Date.now();
  const results: Result[] = [];
  const unknown = (name: string, note: string) => results.push({name,status:'unknown',note});
  try {
    let token = ''; let id = '';
    const start = Date.now();
    try {
      const login = await request('/auth/login', undefined, {username:email,password});
      if (login.status !== 200 || !obj(login.data) || typeof login.data.access_token !== 'string') throw new Error('Login unavailable');
      const u = login.data.user;
      // Fail closed: only the designated non-member administrative/test identity.
      if (!obj(u) || typeof u.id !== 'string' || typeof u.email !== 'string' || u.email.toLowerCase() !== email.toLowerCase() || !(u.is_admin === true || u.is_test === true)) throw new Error('Test identity not confirmed');
      token = login.data.access_token; id = encodeURIComponent(u.id);
      const me = await request('/auth/me',token);
      if (me.status !== 200 || !obj(me.data) || me.data.id !== u.id) throw new Error('Session identity not confirmed');
      results.push({name:'Login',status:'ok',note:'Password login and session identity verified; not native sign-in.',ms:Date.now()-start});
    } catch { token=''; unknown('Login','Test login or designated account identity could not be verified. Other member checks skipped.'); }
    const check = async (name:string,path:string,valid:(v:unknown)=>boolean,note:string) => {
      if (!token) { unknown(name,'Test session unavailable.'); return; }
      const t=Date.now();
      try {
        const r=await request(path,token);
        const ok=r.status===200 && valid(r.data);
        results.push({name,status:ok?'ok':r.status>=500?'degraded':'unknown',note:ok?note:'Unexpected response (HTTP '+r.status+'); investigate before assuming an outage.',ms:Date.now()-t});
      } catch { unknown(name,'Request timed out or response could not be validated.'); }
    };
    await check('Member Profiles','/users/'+id,v=>obj(v)&&typeof v.id==='string','Own profile read; editing not checked.');
    await check('Find Friends','/users?q=Margaret&viewer_id='+id,Array.isArray,'Search response verified; proximity and matching not checked.');
    await check('Private Messaging','/dm/'+id+'/conversations',Array.isArray,'Conversation list read; sending and delivery not checked.');
    try {
      const t=Date.now();
      const r=await request('/cms/cafe/tables',auth.slice(7));
      const ok=r.status===200&&obj(r.data)&&Array.isArray(r.data.rows);
      results.push({name:'Coffee Lounge',status:ok?'ok':r.status>=500?'degraded':'unknown',note:ok?'Admin table catalogue responding; member lounge and chat not tested.':'Admin catalogue could not be verified.',ms:Date.now()-t});
    } catch { unknown('Coffee Lounge','Admin catalogue unavailable.'); }
    await check('Community Groups','/groups',Array.isArray,'Group list read; posting not checked.');
    await check('Local Events','/events',Array.isArray,'Event list read; booking not checked.');
    await check('Share a Moment','/moments?limit=1',v=>obj(v)&&Array.isArray(v.moments),'Feed read; uploads not checked.');
    await check('Games','/games/dailies',v=>obj(v)&&typeof v.date==='string'&&obj(v.jigsaw),'Daily catalogue read; individual games not played.');
    await check('Butterfly Points','/users/'+id,v=>obj(v)&&typeof v.points==='number'&&Number.isFinite(v.points),'Test account points balance returned; awarding not verified.');
    unknown('Registration','Manual device test required; no accounts created.');
    unknown('George & Georgia','See System Health for AI service availability; no additional AI probe made.');
    unknown('Push Notifications','See System Health for push configuration; delivery requires a device test.');
    return reply({checked_at:new Date().toISOString(),results});
  } finally {running=false;}
}
