/**
 * A space's General and Notifications settings (space-settings.ts): its
 * name, its owner, where it sits (owner scope, program, level, work kind),
 * how it keeps diagrams, and where its notices go. Each control shows only
 * to the people its API route lets change it: authors rename and set how
 * diagrams are kept and who hears of them; the owner and org admins hand
 * the space over and say where it sits. Everyone else reads the same rows
 * as text.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import { LEVELS, LEVEL_WHO, levelOf, type Level } from '../scopes/level.ts';
import type { WorkspaceScope } from '../scopes/outline.ts';
import { DEFAULT_CHANNEL, KIND_WORDS, NOTIFICATION_KINDS, NotificationSettingsSchema, type Target } from '../notify/notify.ts';
import { escapeHtml } from './html.ts';
import { segmented } from './grammar.ts';
import { row, sec, type KindSetup } from './space-settings-parts.ts';

/** A scope a space may sit in or serve, as its pickers list it. */
export interface ScopeChoice {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
}

export interface GeneralModel {
  readonly workspace: AccessibleWorkspace;
  /** The display name the page gives the space. */
  readonly name: string;
  /** Whether the reader is its owner or an org admin. */
  readonly owner: boolean;
  /** Its owner, by name and email, when it has one. */
  readonly ownerPerson?: { readonly name: string; readonly email: string | null };
  readonly scope?: WorkspaceScope;
  readonly program?: WorkspaceScope;
  /** Every scope in the tree, for the owner's pickers. */
  readonly scopes: readonly ScopeChoice[];
  readonly setup: readonly KindSetup[];
  /** Whether the hub allows guest links at all (GUEST_LINKS). */
  readonly guestLinks: boolean;
}

const api = (ws: AccessibleWorkspace): string => `/api/v1/workspaces/${encodeURIComponent(ws.slug)}`;
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function where(s: WorkspaceScope): string {
  return `${escapeHtml(s.name)}${s.above.length ? `, in ${s.above.map((a) => escapeHtml(a.name)).join(', in ')}` : ''}`;
}

/** A one-field form: a picker or an input and a Save button, sent as JSON to `url`. */
function form(o: { readonly method: string; readonly url: string; readonly id: string; readonly label: string; readonly field: string; readonly button: string; readonly confirm?: string }): string {
  return `<form class="st-ctl" data-ws-form="${o.method}" data-url="${escapeHtml(o.url)}"${o.confirm ? ` data-confirm="${escapeHtml(o.confirm)}"` : ''}><label class="sr-only" for="${o.id}">${escapeHtml(o.label)}</label>${o.field}<button class="btn" type="submit">${escapeHtml(o.button)}</button></form>`;
}

/** A select of scopes, with a first choice that names none; its empty value sends null. */
function scopeSelect(id: string, name: string, none: string, scopes: readonly ScopeChoice[], current: string | null): string {
  const opts = [`<option value=""${current === null ? ' selected' : ''}>${escapeHtml(none)}</option>`, ...scopes.map((s) => `<option value="${escapeHtml(s.id)}"${s.id === current ? ' selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.kind)})</option>`)];
  return `<select class="field" id="${id}" name="${name}" data-null>${opts.join('')}</select>`;
}

function ownerRow(m: GeneralModel): string {
  const ws = m.workspace;
  const who = m.ownerPerson ? `${escapeHtml(m.ownerPerson.name)}${m.ownerPerson.email && m.ownerPerson.email !== m.ownerPerson.name ? ` (${escapeHtml(m.ownerPerson.email)})` : ''}` : 'Nobody';
  if (ws.kind !== 'team' || !m.owner) return row('Owner', `${who}. The owner and org admins set this space's rules${ws.kind === 'team' ? ' and can hand it to someone else' : ''}.`, '');
  const field = `<input class="field" id="sp-owner" name="owner" type="email" placeholder="New owner's email" autocomplete="off" required>`;
  return `<div class="st-row"><div class="st-lab"><b>Owner</b><small>${who}. Hand it to someone who has signed in here; you keep it as an editor.</small></div>${form({ method: 'PUT', url: `${api(ws)}/owner`, id: 'sp-owner', label: 'New owner', field, button: 'Hand over', confirm: `Hand ${ws.name} to someone else? Only they and org admins can set its rules after this.` })}</div>`;
}

function placeRows(m: GeneralModel): string[] {
  const ws = m.workspace;
  const url = `${api(ws)}/scope`;
  const level = levelOf(ws.level);
  const pill = `<span class="pill${level === 'restricted' ? ' warn' : ''}">${escapeHtml(cap(level))}</span>`;
  // The restricted area sits inside its person's space, restricted, under no scope (VAN-2025): nothing here to pick.
  if (ws.kind === 'area') return [row('Part of', 'Your own space. Only you and your own agents see what is here, and nothing in it leaves you.', pill)];
  if (!m.owner) {
    return [
      row('Part of', m.scope ? `${where(m.scope)}. People who can see that area can see this space.` : 'The whole organization.', ''),
      ...(m.program ? [row('Serves', `${where(m.program)}.`, '')] : []),
      row('Level', `Who can see it: ${escapeHtml(LEVEL_WHO[level])}${ws.work_kind ? `. Its work goes in ${escapeHtml(ws.work_kind)}` : ''}.`, pill),
    ];
  }
  const kinds = [`<option value=""${ws.work_kind === null ? ' selected' : ''}>None</option>`, ...m.setup.map((k) => `<option value="${escapeHtml(k.prefix)}"${k.prefix === ws.work_kind ? ' selected' : ''}>${escapeHtml(k.prefix)} ${escapeHtml(k.name)}</option>`)].join('');
  const levelPick = `<span class="st-pick" data-ws-field="level" data-url="${escapeHtml(url)}">${segmented('Level', LEVELS.map((l: Level) => ({ label: cap(l), value: l, pressed: l === level })))}</span>`;
  return [
    `<div class="st-row"><div class="st-lab"><b>Part of</b><small>${m.scope ? `${where(m.scope)}.` : 'The whole organization.'} People who can see that area can see this space.</small></div>${form({ method: 'PUT', url, id: 'sp-scope', label: 'Part of', field: scopeSelect('sp-scope', 'scope', 'The whole organization', m.scopes, ws.scope), button: 'Save' })}</div>`,
    `<div class="st-row"><div class="st-lab"><b>Serves</b><small>${m.program ? `${where(m.program)}.` : 'No program.'} A program this space works for, beside the area it belongs to.</small></div>${form({ method: 'PUT', url, id: 'sp-program', label: 'Serves', field: scopeSelect('sp-program', 'program', 'No program', m.scopes, ws.program), button: 'Save' })}</div>`,
    row('Level', `Who can see it: ${escapeHtml(LEVEL_WHO[level])}.`, levelPick),
    `<div class="st-row"><div class="st-lab"><b>Work kind</b><small>${ws.work_kind ? `Its work goes in ${escapeHtml(ws.work_kind)}.` : 'No work kind.'} The kind of work this space holds.</small></div>${m.setup.length ? form({ method: 'PUT', url, id: 'sp-work', label: 'Work kind', field: `<select class="field" id="sp-work" name="workKind" data-null>${kinds}</select>`, button: 'Save' }) : '<div class="st-ctl"><span class="st-note">Add a work type first.</span></div>'}</div>`,
  ];
}

function keepingRows(m: GeneralModel): string[] {
  const ws = m.workspace;
  const s = ws.settings;
  const keep = typeof s['retentionVersions'] === 'number' ? s['retentionVersions'] : undefined;
  const fresh = typeof s['freshnessDays'] === 'number' ? s['freshnessDays'] : undefined;
  const guest = s['guestLinks'] !== false;
  if (ws.role !== 'author') {
    return [
      row('Versions kept', keep ? `The last ${keep} versions of each diagram.` : 'As many as the hub keeps.', ''),
      row('Guest links', m.guestLinks ? (guest ? 'Allowed.' : 'Off in this space.') : 'Off on this hub.', ''),
    ];
  }
  const num = (id: string, name: string, value: number | undefined, min: number, max: number, hint: string): string => `<input class="field" id="${id}" name="${name}" type="number" min="${min}" max="${max}" step="1"${value !== undefined ? ` value="${value}"` : ''} placeholder="${escapeHtml(hint)}" required>`;
  return [
    `<div class="st-row"><div class="st-lab"><b>Versions kept</b><small>${keep ? `The last ${keep} versions of each diagram.` : 'As many as the hub keeps.'} Older ones are cleared.</small></div>${form({ method: 'PATCH', url: api(ws), id: 'sp-keep', label: 'Versions kept', field: num('sp-keep', 'settings.retentionVersions', keep, 1, 1000, 'Versions'), button: 'Save' })}</div>`,
    `<div class="st-row"><div class="st-lab"><b>Values go stale after</b><small>${fresh ? `${fresh} days.` : 'The hub default.'} A value read from a source dims in every picture after this many days.</small></div>${form({ method: 'PATCH', url: api(ws), id: 'sp-fresh', label: 'Days before a value goes stale', field: num('sp-fresh', 'settings.freshnessDays', fresh, 1, 365, 'Days'), button: 'Save' })}</div>`,
    ws.kind === 'area'
      ? row('Guest links', 'Never. Nothing in a restricted area leaves you.', '')
      : m.guestLinks
      ? row('Guest links', 'Let authors share a diagram with someone who has no account.', `<span class="st-pick" data-ws-setting="guestLinks">${segmented('Guest links', [{ label: 'Allowed', value: 'true', pressed: guest }, { label: 'Off', value: 'false', pressed: !guest }])}</span>`)
      : row('Guest links', 'Off on this hub. An org admin turns them on for the whole hub.', ''),
  ];
}

export function generalSection(m: GeneralModel): string {
  const ws = m.workspace;
  const rename = ws.role === 'author' && ws.kind === 'team'
    ? `<form class="st-ctl" data-ws-form="PATCH" data-url="${api(ws)}"><label class="sr-only" for="sp-name">Space name</label><input class="field" id="sp-name" name="name" maxlength="200" value="${escapeHtml(ws.name)}" required><button class="btn" type="submit">Rename</button></form>`
    : `<div class="st-ctl"><b>${escapeHtml(m.name)}</b></div>`;
  const rows = [`<div class="st-row"><div class="st-lab"><b>Name</b></div>${rename}</div>`, ownerRow(m), ...placeRows(m), ...keepingRows(m)];
  return sec('sp-general', 'General', rows.join(''));
}

const targetText = (t: Target): string => ('person' in t ? t.person : 'group' in t ? `group:${t.group}` : `chain:${t.chain}`);

/** Where the space's own notices go and which kinds it sends; an author sets it, anyone else reads it. */
export function notificationsSection(ws: AccessibleWorkspace): string {
  const parsed = NotificationSettingsSchema.safeParse(ws.settings['notifications'] ?? {});
  const n = parsed.success ? parsed.data : {};
  const to = (n.to ?? []).map(targetText).join(', ');
  const sends = (k: (typeof NOTIFICATION_KINDS)[number]): boolean => (n.kinds ? n.kinds.includes(k) : DEFAULT_CHANNEL[k] === 'email');
  const line = 'Notices about this space go to Dispatch. Name who gets them here, or leave it empty to let Dispatch route them.';
  if (ws.role !== 'author') {
    const body = row('Sent to', to ? escapeHtml(to) : 'Whoever Dispatch routes them to.', '') + row('Kinds', NOTIFICATION_KINDS.filter(sends).map((k) => escapeHtml(KIND_WORDS[k])).join('. ') || 'None.', '');
    return sec('sp-notify', 'Notifications', body, { line });
  }
  const boxes = NOTIFICATION_KINDS.map((k) => `<label class="choice"><input type="checkbox" class="check" name="settings.notifications.kinds" value="${k}" data-list${sends(k) ? ' checked' : ''}>${escapeHtml(KIND_WORDS[k])}</label>`).join('');
  const body = `<form data-ws-form="PATCH" data-url="${api(ws)}"><div class="st-row"><div class="st-lab"><b>Sent to</b><small>People by email, group:&lt;slug&gt;, or chain:&lt;slug&gt;, split by commas.</small></div><div class="st-ctl"><label class="sr-only" for="sp-notify-to">Sent to</label><input class="field" id="sp-notify-to" name="settings.notifications.to" data-targets value="${escapeHtml(to)}" placeholder="Dispatch routes them" autocomplete="off"></div></div><div class="st-row" role="group" aria-labelledby="sp-notify-kinds"><div class="st-lab"><b id="sp-notify-kinds">Kinds</b><small>What this space sends.</small></div><div class="st-ctl">${boxes}</div></div><div class="st-row"><div class="st-lab"></div><div class="st-ctl"><button class="btn" type="submit">Save notifications</button></div></div></form>`;
  return sec('sp-notify', 'Notifications', body, { line });
}
