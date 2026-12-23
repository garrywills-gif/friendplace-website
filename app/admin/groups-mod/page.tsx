'use client';

/**
 * Community Groups — Mission Control moderation.
 *
 * Lists every community-group post with author, group, image/text,
 * and date. Admins can:
 *   • Delete a whole post (cascades its comments + any attached media)
 *   • Expand a post to see its comments and delete them individually
 *
 * Lives at /admin/groups-mod on purpose — /admin/groups and
 * /admin/groups/pending are already reserved for CRUD on the group
 * directory itself.
 */

import { useCallback, useEffect, useState } from 'react';
import { AdminShell, adminStyles as s } from '@/components/admin/AdminShell';
import GroupPostPhotos from '@/components/admin/GroupPostPhotos';
import CommentsDrawer from '@/components/admin/CommentsDrawer';
import {
  groupPostsApi,
  type GroupPostRow,
  type GroupOption,
} from '@/lib/cms-api';
import { GeorgeButterflyMark } from '@/components/george/GeorgeButterflyMark';

export default function AdminGroupsModPage() {
  const [groupId, setGroupId] = useState<string>('');
  const [groups, setGroups] = useState<GroupOption[]>([]);
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<GroupPostRow[]>([]);
  const [stats, setStats] = useState({ total_posts: 0, total_comments: 0, total_groups: 0 });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [openCommentsFor, setOpenCommentsFor] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await groupPostsApi.list({
        q: q.trim() || undefined,
        group_id: groupId || undefined,
        limit: 200,
      });
      setRows(r.rows || []);
      setStats({ total_posts: r.total_posts, total_comments: r.total_comments, total_groups: r.total_groups });
    } catch (e: any) {
      setToast(e?.message || 'Failed to load group posts');
      setTimeout(() => setToast(null), 3000);
    } finally {
      setLoading(false);
    }
  }, [q, groupId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    (async () => {
      try {
        const r = await groupPostsApi.groups();
        setGroups(r.rows || []);
      } catch { /* non-fatal */ }
    })();
  }, []);

  const remove = async (row: GroupPostRow) => {
    const title = (row.text || '').trim() || '(empty post)';
    const author = row.author_name || 'Someone';
    const commentPart = row.comments_count > 0
      ? `\n\nThis will also remove ${row.comments_count} comment${row.comments_count === 1 ? '' : 's'}`
      + ((row.image || row.photo_count) ? ` and any attached media.` : `.`)
      : (row.image || row.photo_count) ? `\n\nAttached media will also be removed.` : '';
    const confirmMsg =
      `Delete this group post permanently?\n\n` +
      `"${title.slice(0, 100)}${title.length > 100 ? '…' : ''}"\n` +
      `by ${author} in ${row.group_name || 'the group'}${commentPart}\n\n` +
      `Members can't recover it. This action is logged.`;
    if (!window.confirm(confirmMsg)) return;
    setBusyId(row.id);
    try {
      await groupPostsApi.remove(row.id);
      await load();
      setToast('Post deleted');
      setTimeout(() => setToast(null), 2200);
    } catch (e: any) {
      setToast(e?.message || 'Delete failed');
      setTimeout(() => setToast(null), 3000);
    } finally {
      setBusyId(null);
    }
  };

  const toggleHide = async (row: GroupPostRow) => {
    const title = (row.text || '').trim() || '(empty post)';
    const author = row.author_name || 'Someone';
    const confirmMsg = row.hidden
      ? `Restore this group post so members can see it again?\n\n` +
        `"${title.slice(0, 100)}${title.length > 100 ? '…' : ''}"\n` +
        `by ${author} in ${row.group_name || 'the group'}\n\n` +
        `It will reappear in the group feed on the next refresh.`
      : `Hide this group post from members?\n\n` +
        `"${title.slice(0, 100)}${title.length > 100 ? '…' : ''}"\n` +
        `by ${author} in ${row.group_name || 'the group'}\n\n` +
        `Members stop seeing it immediately. The post + its comments stay here with a Hidden badge so you can Restore later. This action is logged.`;
    if (!window.confirm(confirmMsg)) return;
    setBusyId(row.id);
    try {
      if (row.hidden) await groupPostsApi.restore(row.id);
      else            await groupPostsApi.hide(row.id);
      await load();
      setToast(row.hidden ? 'Post restored' : 'Post hidden');
      setTimeout(() => setToast(null), 2200);
    } catch (e: any) {
      setToast(e?.message || 'Action failed');
      setTimeout(() => setToast(null), 3000);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AdminShell title="Community Group Posts">
      <div style={intro}>
        <p style={{ color: '#475569', fontSize: 16, maxWidth: 720, margin: 0 }}>
          Every post made inside a Community Group, newest first. Delete a
          whole post and its comments cascade with it; expand a post to prune
          individual comments. Group details themselves live on the
          {' '}<b>Groups</b> page.
        </p>
      </div>

      {/* Stats cards */}
      <div style={statsRow}>
        <StatCard label="Group posts"  value={stats.total_posts} />
        <StatCard label="Comments"     value={stats.total_comments} />
        <StatCard label="Active groups" value={stats.total_groups} />
      </div>

      {/* Group chip + search */}
      <div style={controlsRow}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ fontSize: 13, fontWeight: 700, color: '#0A2540' }}>Group:</label>
          <select
            value={groupId}
            onChange={(e) => setGroupId(e.target.value)}
            style={selectInput}
          >
            <option value="">All groups ({stats.total_groups})</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') load(); }}
            placeholder="Search post text or author…"
            style={searchInput}
          />
          <button
            type="button"
            className="cms-btn-primary"
            style={{ ...s.primaryBtn, padding: '10px 18px' }}
            onClick={() => load()}
          >
            Search
          </button>
        </div>
      </div>

      {loading ? (
        <p style={{ color: '#64748B', marginTop: 24 }}>Loading group posts…</p>
      ) : rows.length === 0 ? (
        <div style={emptyBox}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <GeorgeButterflyMark size={48} />
          </div>
          <div style={{ color: '#0A2540', fontSize: 18, fontWeight: 800, marginTop: 8 }}>
            Nothing to moderate
          </div>
          <div style={{ color: '#64748B', fontSize: 14, marginTop: 4 }}>
            When members post inside a Community Group, their posts will show up here.
          </div>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 12, marginTop: 8 }}>
          {rows.map((p) => (
            <PostRow
              key={p.id}
              row={p}
              busy={busyId === p.id}
              expanded={openCommentsFor === p.id}
              onToggleComments={() => setOpenCommentsFor(openCommentsFor === p.id ? null : p.id)}
              onToggleHide={() => toggleHide(p)}
              onDelete={() => remove(p)}
            />
          ))}
        </div>
      )}

      {toast && <div style={s.toast}>{toast}</div>}
    </AdminShell>
  );
}

// ──────────────────────────────────────────────────────────────────────
// Sub-components
// ──────────────────────────────────────────────────────────────────────

function PostRow({
  row, busy, expanded, onToggleComments, onToggleHide, onDelete,
}: {
  row: GroupPostRow;
  busy: boolean;
  expanded: boolean;
  onToggleComments: () => void;
  onToggleHide: () => void;
  onDelete: () => void;
}) {
  return (
    <div style={{
      background: row.hidden ? '#F8FAFC' : '#FFFFFF',
      borderRadius: 16,
      border: `1px solid ${row.hidden ? '#CBD5E1' : '#E2E8F0'}`,
      padding: 16,
      opacity: busy ? 0.6 : 1,
      transition: 'opacity 160ms ease',
    }}>
      <div style={{ display: 'grid', gridTemplateColumns: row.image ? '96px minmax(0, 1fr) auto' : '48px minmax(0, 1fr) auto', gap: 14, alignItems: 'flex-start' }}>
        {row.image ? (
          <img
            src={row.image}
            alt="Attached"
            style={{ width: 96, height: 96, borderRadius: 12, objectFit: 'cover', background: '#F1F5F9' }}
          />
        ) : (
          <GroupPostAvatar value={row.author_avatar} />
        )}

        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 800, color: '#0A2540', fontSize: 16, overflowWrap: 'anywhere', maxWidth: '100%' }}>
              {row.author_name || 'Someone'}
            </span>
            <Pill tone="slate">👥 {row.group_name || 'Group'}</Pill>
            {row.photo_count ? <Pill tone="slate">📷 {row.photo_count} photos</Pill> : row.image ? <Pill tone="slate">📷 Photo</Pill> : null}
            {row.report_count !== undefined && <Pill tone="slate">{row.report_count} reports</Pill>}
            {row.hidden ? <Pill tone="slate">👁️‍🗨️ Hidden</Pill> : null}
          </div>
          <div style={{ fontSize: 12, color: '#64748B', marginTop: 6 }}>
            Posted {fmtDate(row.created_at)}
          </div>
          <p style={{ margin: '8px 0 0', color: '#0A2540', fontSize: 14, lineHeight: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {row.text || <span style={{ color: '#94A3B8', fontStyle: 'italic' }}>(no text)</span>}
          </p>
          <div style={{ marginTop: 8, fontSize: 12, color: '#64748B' }}>
            ❤ {row.likes_count} ·{' '}
            <button
              type="button"
              onClick={onToggleComments}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#0A2540',
                fontWeight: 700,
                cursor: 'pointer',
                padding: 0,
                fontSize: 12,
                textDecoration: 'underline',
              }}
            >
              💬 {row.comments_count} comment{row.comments_count === 1 ? '' : 's'}
              {' '}· {expanded ? 'hide' : 'view'}
            </button>
          </div>
          <GroupPostPhotos urls={row.photo_urls} count={row.photo_count} />
          {expanded ? (
            <CommentsDrawer
              parentLabel={row.text}
              loader={async () => {
                const r = await groupPostsApi.comments(row.id);
                return r.comments || [];
              }}
              deleter={(cid) => groupPostsApi.removeComment(row.id, cid).then(() => undefined)}
            />
          ) : null}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 }}>
          <button
            type="button"
            onClick={onToggleHide}
            disabled={busy}
            className="cms-btn-ghost"
            style={{
              background: row.hidden ? '#DCFCE7' : '#FFFBEB',
              color: row.hidden ? '#166534' : '#92400E',
              border: `1px solid ${row.hidden ? '#86EFAC' : '#F59E0B'}`,
              borderRadius: 8,
              padding: '8px 14px',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {row.hidden ? 'Restore' : 'Hide'}
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={busy}
            className="cms-btn-danger"
            style={{ ...s.dangerBtn, padding: '8px 14px', fontSize: 13 }}
          >
            Delete
          </button>
        </div>
      </div>
      {row.hidden && row.hidden_by ? (
        <div style={{
          marginTop: 10, padding: '8px 12px', background: '#F1F5F9',
          borderRadius: 10, fontSize: 12, color: '#475569',
        }}>
          Hidden by <b>{row.hidden_by}</b>{row.hidden_at ? ` · ${fmtDate(row.hidden_at)}` : ''}
        </div>
      ) : null}
    </div>
  );
}

function GroupPostAvatar({ value }: { value?: string }) {
  const avatar = typeof value === 'string' ? value.trim() : '';
  const [failedSource, setFailedSource] = useState<string | null>(null);
  let source: string | null = null;
  if (/^https?:\/\//i.test(avatar) || /^data:image\/(?:png|jpeg|webp|gif);base64,/i.test(avatar)) {
    source = avatar;
  } else if (avatar.length > 128 && /^[A-Za-z0-9+/\r\n]+={0,2}$/.test(avatar)) {
    // Some mobile profile photos arrive as bare base64 rather than a data URL.
    const mime = avatar.startsWith('/9j/') ? 'jpeg'
      : avatar.startsWith('iVBORw0KGgo') ? 'png'
      : avatar.startsWith('R0lGOD') ? 'gif'
      : avatar.startsWith('UklGR') ? 'webp' : null;
    if (mime) source = `data:image/${mime};base64,${avatar.replace(/\s/g, '')}`;
  }
  // Only emoji are display labels; preset IDs and photo data never become text.
  const emoji = avatar.length <= 24 && /^(?:[\uD83C-\uD83E][\uDC00-\uDFFF]|[\u2600-\u27BF])(?:[\uD83C-\uD83E][\uDC00-\uDFFF]|[\u2600-\u27BF]|\uFE0F|\u200D)*$/.test(avatar);
  return (
    <div aria-label="Member avatar" style={{
      width: 48, height: 48, minWidth: 48, overflow: 'hidden',
      borderRadius: 12, background: '#F1F5F9', fontSize: 24,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      {source && failedSource !== source ? (
        <img src={source} alt="" referrerPolicy="no-referrer"
          style={{ width: 48, height: 48, display: 'block', objectFit: 'cover' }}
          onError={() => setFailedSource(source)} />
      ) : emoji ? avatar : '👤'}
    </div>
  );
}

function Pill({ children, tone }: { children: React.ReactNode; tone: 'slate' }) {
  const palettes: Record<string, { bg: string; ink: string; border: string }> = {
    slate: { bg: '#F1F5F9', ink: '#334155', border: '#CBD5E1' },
  };
  const p = palettes[tone];
  return (
    <span style={{
      background: p.bg, color: p.ink, border: `1px solid ${p.border}`,
      padding: '2px 10px', borderRadius: 999, fontSize: 11, fontWeight: 800,
      letterSpacing: '0.05em', textTransform: 'uppercase', maxWidth: '100%', overflowWrap: 'anywhere',
    }}>{children}</span>
  );
}

function fmtDate(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-AU', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function StatCard({ label, value }: { label: string; value: number | string }) {
  return (
    <div style={{
      background: '#FFFFFF', borderRadius: 16, border: '1px solid #E2E8F0', padding: 16,
      minWidth: 160, flex: '1 1 160px',
    }}>
      <div style={{ fontSize: 11, fontWeight: 900, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#64748B' }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 900, color: '#0A2540', marginTop: 4 }}>{value}</div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────
// Styles
// ──────────────────────────────────────────────────────────────────────
const intro: React.CSSProperties = { marginTop: -12, marginBottom: 20 };
const statsRow: React.CSSProperties = { display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 20 };
const controlsRow: React.CSSProperties = {
  display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
  alignItems: 'center', marginBottom: 16,
};
const searchInput: React.CSSProperties = {
  border: '1px solid #CBD5E1', borderRadius: 10, padding: '10px 14px',
  fontSize: 14, minWidth: 240, background: '#FFFFFF', color: '#0A2540',
};
const selectInput: React.CSSProperties = {
  border: '1px solid #CBD5E1', borderRadius: 10, padding: '10px 12px',
  fontSize: 14, background: '#FFFFFF', color: '#0A2540', minWidth: 220,
};
const emptyBox: React.CSSProperties = {
  background: '#F8FAFC', border: '1px dashed #CBD5E1', borderRadius: 16,
  padding: 32, textAlign: 'center', marginTop: 20,
};

