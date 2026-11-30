/**
 * The parts of a record's page that the hub keeps beside the record
 * (VAN-3022): who accepted it, its history, the roadmap items it leaves
 * owed, and its comments with their replies. decisions-page.ts draws the
 * record itself and places these.
 */
import type { CommentRow } from '../comments.ts';
import { renderMentions } from '../mentions.ts';
import type { RecordItem } from '../decisions/items.ts';
import type { RevisionRow } from '../decisions/repo.ts';
import type { Acceptance } from '../decisions/types.ts';
import { clockOf } from '../day.ts';
import { escapeHtml } from './html.ts';

/** Everything the record's page shows beyond the record. */
export interface RecordAround {
  readonly revisions: readonly RevisionRow[];
  readonly items: readonly RecordItem[];
  readonly comments: readonly CommentRow[];
  /** Names for authors and mentioned people, by user id. */
  readonly labels: ReadonlyMap<string, string>;
  /** The comments route of the record, which the forms post to. */
  readonly api: string;
}

/** Accepted by whom and when, for the record's meta row. */
export function acceptedText(a: Acceptance): string {
  return `${a.by ?? 'A person no longer on the hub'}${a.via ? ` through ${a.via}` : ''}, ${clockOf(a.at)}`;
}

/** The revisions, newest first, each with when, who, and what it said. */
export function historyHtml(revisions: readonly RevisionRow[]): string {
  if (!revisions.length) return '<h2>History</h2><p class="none">No revisions kept.</p>';
  const rows = revisions.map((v) => `<li><time datetime="${escapeHtml(v.created_at.toISOString())}">${escapeHtml(clockOf(v.created_at))}</time> ${escapeHtml(v.author_label ?? 'Someone')}: ${escapeHtml(v.message || 'saved')} <span class="caps">${escapeHtml(v.surface)}</span></li>`);
  return `<h2>History</h2><details class="dec-history"${revisions.length <= 5 ? ' open' : ''}><summary>${revisions.length} revision${revisions.length === 1 ? '' : 's'}</summary><ul class="dec-links">${rows.join('')}</ul></details>`;
}

/** The items linked to the record, each with its state. */
export function itemsHtml(items: readonly RecordItem[]): string {
  const rows = items.map((i) => `<li><a href="/w/${encodeURIComponent(i.workspace)}/work/${encodeURIComponent(i.key)}">${escapeHtml(i.key)} ${escapeHtml(i.title)}</a> <span class="caps">${escapeHtml(i.stateText)}</span></li>`);
  return `<h2>Roadmap items</h2>${rows.length ? `<ul class="dec-links">${rows.join('')}</ul>` : '<p class="none">No item links this record yet. An item names it with a decision link.</p>'}`;
}

function commentHtml(c: CommentRow, labels: ReadonlyMap<string, string>): string {
  const who = c.author_user_id ? (labels.get(c.author_user_id) ?? 'Someone') : 'Someone';
  const text = escapeHtml(renderMentions(c.text, labels)).replace(/\n/g, '<br>');
  return `<div class="dec-comment" id="c-${escapeHtml(c.id)}"><p class="dec-said"><b>${escapeHtml(who)}</b> <time datetime="${escapeHtml(c.created_at.toISOString())}">${escapeHtml(clockOf(c.created_at))}</time>${c.resolved_at ? ' <span class="caps">resolved</span>' : ''}</p><p>${text}</p></div>`;
}

const form = (api: string, label: string, reply?: string): string =>
  `<form class="dec-say" data-api="${escapeHtml(api)}"${reply ? ` data-reply="${escapeHtml(reply)}"` : ''}><label class="sr-only" for="say-${escapeHtml(reply ?? 'new')}">${label}</label><textarea class="field" id="say-${escapeHtml(reply ?? 'new')}" name="text" rows="2" maxlength="10000" placeholder="${reply ? 'Reply' : 'Comment on this record. Write <@email> to mention a person who can read it.'}" required></textarea><button class="btn sm">${label}</button></form>`;

/** Each thread, oldest first, its replies under it, and a form to reply; then a form for a new thread. */
export function commentsHtml(around: Pick<RecordAround, 'comments' | 'labels' | 'api'>): string {
  const roots = around.comments.filter((c) => !c.reply_to);
  const threads = roots.map((root) => {
    const replies = around.comments.filter((c) => c.reply_to === root.id).map((c) => commentHtml(c, around.labels));
    const resolve = root.resolved_at ? '' : `<button class="btn sm ghost" type="button" data-resolve="${escapeHtml(`${around.api}/${encodeURIComponent(root.id)}/resolve`)}">Resolve</button>`;
    return `<div class="dec-thread${root.resolved_at ? ' gone' : ''}">${commentHtml(root, around.labels)}${replies.length ? `<div class="dec-replies">${replies.join('')}</div>` : ''}${root.resolved_at ? '' : `${form(around.api, 'Reply', root.id)}${resolve}`}</div>`;
  });
  return `<h2 id="comments">Comments</h2>${threads.length ? threads.join('') : '<p class="none">No comments yet.</p>'}${form(around.api, 'Comment')}<p class="work-error dec-say-error" role="alert" hidden></p>`;
}

/** The comment forms: each posts once per form until it fails, then shows the record as it stands. It listens once on the page, so a record the Inbox's pane loads later works too. */
export const COMMENT_SCRIPT = `
(() => {
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  const keys = new WeakMap();
  const call = async (el, url, body) => {
    if (!keys.has(el)) keys.set(el, crypto.randomUUID());
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf, 'idempotency-key': keys.get(el) }, body: JSON.stringify(body) });
    if (res.ok) return location.reload();
    keys.delete(el);
    const j = await res.json().catch(() => ({}));
    const err = (el.closest('.pane') ?? document).querySelector('.dec-say-error');
    if (err) { err.textContent = j.message || j.error || 'That did not land; try again.'; err.hidden = false; }
  };
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('form.dec-say');
    if (!f) return;
    e.preventDefault();
    const text = f.querySelector('[name=text]').value;
    call(f, f.dataset.api, f.dataset.reply ? { text, replyTo: f.dataset.reply } : { text });
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-resolve]');
    if (b) call(b, b.dataset.resolve, { resolved: true });
  });
})();
`;

/** The sections that follow the record's body. */
export function aroundHtml(around: RecordAround): string {
  return `${itemsHtml(around.items)}${historyHtml(around.revisions)}${commentsHtml(around)}`;
}
