'use client';
import { useState } from 'react';
import Link from 'next/link';
import { AdminShell } from '@/components/admin/AdminShell';
import { getToken } from '@/lib/cms-auth';
type Result={name:string;status:'ok'|'degraded'|'unknown';note:string;ms?:number};
const names=['Login','Registration','Member Profiles','Find Friends','Private Messaging','Coffee Lounge','Community Groups','Local Events','Share a Moment','Games','Butterfly Points','George & Georgia','Push Notifications'];
export default function AppHealthPage(){
 const [results,setResults]=useState<Result[]>(names.map(name=>({name,status:'unknown',note:'Not checked yet.'})));
 const [busy,setBusy]=useState(false); const [error,setError]=useState(''); const [checked,setChecked]=useState('');
 const run=async()=>{ if(busy)return;setBusy(true);setError('');setChecked('');setResults(names.map(name=>({name,status:'unknown',note:'Awaiting result.'})));
 try{const token=getToken();if(!token)throw Error('Sign in to MCGS first.');
 const res=await fetch('/api/admin/app-health',{method:'POST',headers:{Authorization:'Bearer '+token},cache:'no-store'});
 const data=await res.json();if(!res.ok)throw Error(typeof data.error==='string'?data.error:'Checks unavailable.');
 setResults(data.results);setChecked(data.checked_at);
 }catch(e){setError(e instanceof Error?e.message:'Checks unavailable.');}finally{setBusy(false);}};
 return <AdminShell><div style={{padding:'8px 4px',display:'grid',gap:20}}>
 <header style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap'}}><div><h1 style={{margin:0,fontSize:28,color:'#0F172A'}}>App Health</h1><p style={{color:'#64748B'}}>Manual backend feature checks using the designated test account. No background polling.</p></div><button type="button" disabled={busy} onClick={run} style={{alignSelf:'start',padding:'10px 16px',border:'1px solid #CBD5E1',borderRadius:8,background:'#fff',cursor:busy?'wait':'pointer'}}>{busy?'Checking…':'↻ Run checks'}</button></header>
 <div style={{padding:16,border:'1px solid #E2E8F0',borderRadius:12,background:'#fff',color:'#475569'}}>These checks do not prove that features work on real phones. No messages, posts or notifications are sent. Sign-in may update the test account's login metadata. {checked?'Last checked: '+new Date(checked).toLocaleString('en-AU',{timeZone:'Australia/Sydney'}):'No completed checks in this session.'}</div>
 <section aria-label="Check summary" style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:12}}>
 {([['Backend responding','ok','#065F46'],['Degraded','degraded','#991B1B'],['Not verified','unknown','#64748B']] as const).map(([label,status,color])=><div key={status} style={{border:'1px solid #E2E8F0',background:'#fff',borderRadius:12,padding:16}}><div style={{color:'#64748B',fontSize:13}}>{label}</div><strong style={{fontSize:28,color}}>{checked?results.filter(r=>r.status===status).length:'—'}</strong></div>)}
 </section>
 <p style={{margin:0,color:'#64748B',fontSize:13}}>For AI availability, push configuration and member backup status, see <Link href="/admin/system-health" style={{color:'#0F766E'}}>System Health</Link>. Registration and device-level functionality require separate testing.</p>
 {error&&<div role="alert" style={{padding:12,background:'#FEF2F2',color:'#991B1B',borderRadius:8}}>{error}</div>}
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(240px,1fr))',gap:12}}>{results.map(r=>{const ok=r.status==='ok',bad=r.status==='degraded';return <section key={r.name} style={{padding:16,borderRadius:12,border:'1px solid '+(ok?'#BBF7D0':bad?'#FECACA':'#E2E8F0'),background:ok?'#F0FDF4':bad?'#FEF2F2':'#F8FAFC'}}><b style={{color:'#0F172A'}}>{r.name}</b><p style={{color:ok?'#065F46':bad?'#991B1B':'#64748B',fontWeight:600}}>{ok?'Backend responding':bad?'Degraded':'Not verified'}</p><p style={{fontSize:13,color:'#475569'}}>{r.note}</p>{r.ms!==undefined&&<small style={{color:'#64748B'}}>{r.ms} ms</small>}</section>;})}</div></div></AdminShell>;
}
