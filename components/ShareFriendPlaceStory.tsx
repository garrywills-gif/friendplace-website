'use client';

import { useRef, useState, type FormEvent } from 'react';
import { submitContact } from '@/lib/api';

const permission = 'I give FriendPlace permission to publish my story on the public FriendPlace website using my chosen display name.';
const fieldStyle = {
  display: 'block', width: '100%', marginTop: 6, padding: '10px 12px',
  border: '1px solid #CBD5E1', borderRadius: 8, font: 'inherit',
};

export default function ShareFriendPlaceStory() {
  const [credit, setCredit] = useState<'anonymous' | 'first-name'>('anonymous');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const inFlight = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const fields = new FormData(event.currentTarget);
    const story = String(fields.get('story') ?? '').trim();
    const firstName = credit === 'first-name' ? String(fields.get('firstName') ?? '').trim() : '';
    const email = String(fields.get('email') ?? '').trim();
    if (!story || !email || (credit === 'first-name' && !firstName) || fields.get('permission') !== 'on') {
      setState('error');
      return;
    }

    inFlight.current = true;
    setState('sending');
    try {
      const name = firstName || 'Anonymous';
      const result = await submitContact({
        name,
        email,
        reason: 'general',
        message: ['FriendPlace story submission', `Public credit: ${name}`, `Permission given: ${permission}`, '', story].join('\n'),
      });
      setState(result.ok ? 'sent' : 'error');
    } catch {
      setState('error');
    } finally {
      inFlight.current = false;
    }
  }

  return (
    <section id="share-your-story" aria-labelledby="share-story-heading" style={{
      maxWidth: 640, margin: '48px auto 0', padding: 'clamp(16px, 4vw, 32px)',
      border: '1px solid #CBD5E1', borderRadius: 20, background: '#fff', color: '#0A2540',
    }}>
      <h2 id="share-story-heading" style={{ fontSize: 26, margin: '0 0 12px' }}>Share your story</h2>
      {state === 'sent' ? (
        <p role="status">Thanks for sharing your story. The FriendPlace team will review it before anything is published.</p>
      ) : (
        <>
          <p>Have you made a friend, found a group you enjoy, or felt a little more connected? We’d love to hear about it.</p>
          <form onSubmit={submit} style={{ display: 'grid', gap: 18, marginTop: 20 }}>
            <fieldset disabled={state === 'sending'} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: 'grid', gap: 18 }}>
              <label>
                Your story
                <textarea name="story" required maxLength={3000} rows={6} style={{ ...fieldStyle, resize: 'vertical' }} aria-describedby="story-privacy" />
                <span id="story-privacy" style={{ display: 'block', marginTop: 6, color: '#475569', fontSize: 14 }}>
                  Please leave out contact details and other people’s names unless they’ve agreed to be included.
                </span>
              </label>
              <label>
                How should we credit your story?
                <select style={fieldStyle} value={credit} onChange={(event) => setCredit(event.target.value === 'first-name' ? 'first-name' : 'anonymous')}>
                  <option value="anonymous">Anonymous</option>
                  <option value="first-name">Use my first name</option>
                </select>
              </label>
              {credit === 'first-name' && (
                <label>First name<input name="firstName" autoComplete="given-name" required maxLength={60} style={fieldStyle} /></label>
              )}
              <label>
                Email for follow-up (private)
                <input name="email" type="email" autoComplete="email" required maxLength={254} style={fieldStyle} />
              </label>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <input name="permission" type="checkbox" required style={{ marginTop: 5 }} />
                <span>{permission}</span>
              </label>
            </fieldset>
            {state === 'error' && <p role="alert">We couldn’t send your story. Check the fields and try again.</p>}
            <button className="btn btn-primary" type="submit" disabled={state === 'sending'} style={{ justifySelf: 'start' }}>
              {state === 'sending' ? 'Sending…' : 'Send my story'}
            </button>
          </form>
        </>
      )}
    </section>
  );
}
