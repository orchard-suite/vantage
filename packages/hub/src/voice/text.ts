/**
 * Voices as text (VAN-5097), read and changed with the five verbs:
 *
 * - `voice/@me/for/<to,…>[/cc/<copied,…>]`: the caller's own voice for the
 *   people a message goes to. The hub picks the group and says why.
 * - `voice/@me`, `voice/@me/<group>`, `voice/@me/style/<style>`: the whole
 *   of it, one group's, or a style used only when it is asked for.
 * - `voice/<space>/docs`, `/blog`, `/news`: what a page for many readers is
 *   written in there; `voice/<space>/style/<style>` is one of its styles. `voice/<space>` and `voice` are a team's own part and
 *   the organization's, whole.
 *
 * A write to `voice/@me`, `voice/<space>`, or `voice` changes nothing by
 * itself: each part that differs waits for the voice's owner as a
 * suggestion.
 */
import { stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { workspaceRole } from '../authz.ts';
import { personIsHere, signedInPerson } from '../cards/cards.ts';
import { sha256 } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import type { ChangeResult } from '../text/change.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { can } from '../roles.ts';
import { chooseGroup, dialWords, EVERYONE, KINDS, personText, sectionName, sectionText, stylesOf, teamText, type Group, type PageKind, type PersonVoice, type Reader, type Voice } from './model.ts';
import { eachOnce } from './message.ts';
import { withTitles } from './readers.ts';
import { ownerAt, personVoice, teamVoice, liveVoice, type Owner } from './store.ts';
import { suggest, type Suggested } from './suggestions.ts';
import { keepUse } from './uses.ts';

export const VOICE = 'voice';
const MINE = '@me';

interface Thing {
  readonly address: string;
  readonly version: string;
  readonly text: string;
}
async function thing(address: string, head: Record<string, unknown>, body: string): Promise<Thing> {
  const text = `---\n${stringify(head, { lineWidth: 0 })}---\n${body.trim()}\n`;
  return { address, version: (await sha256(text)).slice(0, 16), text };
}

/** The sections of a voice an agent may suggest a change to, in the order they are read. */
function sectionsOf(v: Voice): string[] {
  return 'groups' in v ? ['rules', 'text', ...v.groups.map((g) => `group:${g.id}`), ...v.styles.map((s) => `style:${s.id}`)] : ['sound', 'never', ...KINDS.map((k) => `kind:${k}`), ...v.styles.map((s) => `style:${s.id}`)];
}
const whole = (v: Voice): string => sectionsOf(v).map((s) => `## [${s}] ${sectionName(v, s)}${s === 'rules' ? ', a line each' : ''}\n${sectionText(v, s)?.trim() ?? ''}`.trimEnd()).join('\n\n');
const WRITES = 'send it back with the words under its headings changed. Nothing changes by itself: each part that differs waits for its owner as a suggestion, on its page';

async function nameOf(ctx: AppContext, p: Principal): Promise<string> {
  return (await maybe<{ name: string }>(ctx.db, 'select coalesce(display_name, subject) as name from users where id = $1', [p.userId]))?.name ?? 'them';
}

/** The people an address names, by commas: an address, or a name the directory knows. */
const people = (list: string, copied: boolean): Reader[] => decodeURIComponent(list).split(/[,;]/).flatMap((x) => (x.trim() ? [{ address: x.trim().toLowerCase(), ...(x.includes('@') ? {} : { name: x.trim() }), ...(copied ? { copied } : {}) }] : []));

async function forReaders(ctx: AppContext, p: Principal, voice: PersonVoice, rest: string): Promise<Thing> {
  const [to, cc] = rest.split('/cc/') as [string, string | undefined];
  const named = eachOnce([...people(to.replace(/\/+$/, ''), false), ...(cc ? people(cc, true) : [])]);
  if (!named.length) throw badRequest('name who it goes to: voice/@me/for/robin@shop.example,dana@shop.example, and /cc/ before those copied');
  if (named.length > 200) throw badRequest('a message to more than 200 people is for many readers: write it in a team\'s voice, at voice/<space>/news');
  const { readers, read } = await withTitles(ctx, p, voice, named);
  const c = chooseGroup(voice, readers);
  await keepUse(ctx.db, p, { kind: 'person', readers, group: c.group.id });
  const head = {
    voice: `${c.group.name} voice. ${c.why}`,
    readers: c.placed.map((x) => `${x.reader.name ?? x.reader.address}${x.reader.title ? `, ${x.reader.title}` : ''}${x.reader.copied ? ', copied' : ''}: ${x.group.name}${x.by === 'name' ? ', placed by name' : x.by === 'title' ? ', by title' : ''}`),
    ...(read ? {} : { titles: 'not read just now, so only people placed by name are sure' }),
    'when you show a draft': 'say the voice line above, in those words, over it. A draft you hold for their Send says it by itself',
  };
  return thing(`${VOICE}/${MINE}/for/${rest}`, head, personText(await nameOf(ctx, p), voice, c.group));
}

async function mine(ctx: AppContext, p: Principal, rest: string | undefined): Promise<Thing> {
  const live = await personVoice(ctx.db, p.orgId, p.userId);
  const v = live.voice;
  if (!rest) {
    const head = { voice: "the caller's own, for mail and chat that go out as them", version: live.version, 'to write a message': 'read voice/@me/for/<to addresses, by commas>, with /cc/<copied> after it', groups: v.groups.map((g) => `${g.name}: ${dialWords(g.dials)}${g.people.length ? ` Placed by name: ${g.people.map((x) => x.name).join(', ')}.` : ''}`), 'title rule': v.titles.on ? `${v.titles.from} and above are in ${v.groups.find((g) => g.id === v.titles.group)?.name}` : 'off', 'to suggest a change': WRITES };
    return thing(`${VOICE}/${MINE}`, head, whole(v));
  }
  if (rest.startsWith('for/')) return forReaders(ctx, p, v, rest.slice(4));
  if (rest.startsWith('style/')) {
    const s = v.styles.find((x) => x.id === rest.slice(6));
    if (!s) throw notFound(`${VOICE}/${MINE}/${rest}`);
    return thing(`${VOICE}/${MINE}/${rest}`, { style: s.name, ...(s.when ? { when: s.when } : {}) }, s.text);
  }
  const g = v.groups.find((x) => x.id === rest);
  if (!g) throw notFound(`${VOICE}/${MINE}/${rest}; the groups are ${v.groups.map((x) => x.id).join(', ')}`);
  return thing(`${VOICE}/${MINE}/${rest}`, { voice: `${g.name} voice` }, personText(await nameOf(ctx, p), v, g));
}

async function team(ctx: AppContext, p: Principal, rest: string): Promise<Thing> {
  const [slug, kind, more] = rest.split('/') as [string, string | undefined, string | undefined];
  const style = kind === 'style' && more !== undefined;
  if (!style && (more !== undefined || (kind !== undefined && !(KINDS as readonly string[]).includes(kind)))) throw notFound(`${VOICE}/${rest}; a team's voice is read for ${KINDS.join(', ')}, or for a style, at ${VOICE}/<space>/style/<style>`);
  const org = await teamVoice(ctx.db, p.orgId, { kind: 'org' });
  const ws = await workspaceAt(ctx, p, slug, 'viewer');
  if (ws.kind === 'personal') {
    // What a person publishes from their own space goes out as them, to everyone.
    if (ws.owner_user_id !== p.userId) throw notFound(`${VOICE}/${rest}`);
    const v = (await personVoice(ctx.db, p.orgId, p.userId)).voice;
    return thing(`${VOICE}/${rest}`, { voice: 'your own, as you write to everyone else: this is your own space' }, personText(await nameOf(ctx, p), v, v.groups.find((g): g is Group => g.id === EVERYONE)!));
  }
  const live = await teamVoice(ctx.db, p.orgId, { kind: 'space', ws });
  if (!kind) return thing(`${VOICE}/${slug}`, { voice: `${ws.name}'s, for what it publishes for many readers`, version: live.version, 'to write a page': KINDS.map((k) => `${VOICE}/${slug}/${k}`).join(', '), 'from the organization': `${VOICE}; it holds for every team`, 'to suggest a change': WRITES }, whole(live.voice));
  if (style) {
    const s = stylesOf(org.voice, live.voice).find((x) => x.id === more);
    if (!s) throw notFound(`${VOICE}/${rest}`);
    return thing(`${VOICE}/${rest}`, { style: s.name, ...(s.when ? { when: s.when } : {}) }, s.text);
  }
  const own = live.version > 0;
  await keepUse(ctx.db, p, { kind: 'team', ...(own ? { space: ws.slug } : {}), name: own ? ws.name : 'The organization', page: kind as PageKind });
  return thing(`${VOICE}/${slug}/${kind}`, { voice: own ? `${ws.name}'s` : `the organization's; ${ws.name} keeps none of its own` }, teamText(org.voice, own ? { name: ws.name, voice: live.voice } : undefined, kind as PageKind, `${VOICE}/${slug}`));
}

export async function voiceThing(ctx: AppContext, p: Principal, rest: string | undefined): Promise<Thing> {
  if (rest === MINE || rest?.startsWith(`${MINE}/`)) return mine(ctx, p, rest.slice(MINE.length + 1) || undefined);
  if (rest) return team(ctx, p, rest);
  const live = await teamVoice(ctx.db, p.orgId, { kind: 'org' });
  await keepUse(ctx.db, p, { kind: 'team', name: 'The organization' });
  return thing(VOICE, { voice: "the organization's, for what is published for many readers; it holds for every team", version: live.version, "a team's": `${VOICE}/<space>/${KINDS.join(' | ')}`, "a person's own": `${VOICE}/${MINE}/for/<addresses>`, 'to suggest a change': WRITES }, whole(live.voice));
}

const HEAD = /^## \[([a-z]+(?::[a-z0-9-]+)?)\][^\n]*$/gm;

/** What a text sent back changes, one suggestion for each part that differs: the lines that moved, with the line before them when lines were only added. */
export function suggestedBy(v: Voice, text: string, why: string): Suggested[] {
  const heads = [...text.matchAll(HEAD)];
  if (!heads.length) throw badRequest('keep the headings as you read them, such as ## [rules]: they say which part each word is in');
  return heads.flatMap((m, i): Suggested[] => {
    const section = m[1]!;
    const now = sectionText(v, section);
    if (now === undefined) throw badRequest(`this voice has no part ${section}; it has ${sectionsOf(v).join(', ')}`);
    const was = now.trim().split('\n');
    const next = text.slice(m.index + m[0].length, heads[i + 1]?.index ?? text.length).trim().split('\n');
    if (was.join('\n') === next.join('\n')) return [];
    let start = 0;
    while (start < was.length && start < next.length && was[start] === next[start]) start++;
    let end = 0;
    while (end < was.length - start && end < next.length - start && was[was.length - 1 - end] === next[next.length - 1 - end]) end++;
    const pure = start === was.length - end && start > 0;
    const from = pure ? start - 1 : start;
    return [{ kind: 'change', section, body: { title: sectionName(v, section), before: was.slice(from, was.length - end).join('\n'), after: next.slice(from, next.length - end).join('\n') }, evidence: { line: why } }];
  });
}

/** Keeps what a write would change, for the voice's owner to take or refuse. */
export async function writeVoice(ctx: AppContext, p: Principal, rest: string | undefined, text: string): Promise<ChangeResult> {
  if (rest?.includes('/')) throw badRequest(`write the whole voice, at ${VOICE}/${rest.split('/')[0]}: read it first, and change the words under its headings`);
  const o: Owner = await ownerAt(ctx, p, rest);
  if (o.kind === 'person' && !signedInPerson(p) && !(await personIsHere(ctx.db, p))) throw forbidden('a change to a person\'s voice is suggested in a conversation they are in, or by their own study');
  if (o.kind === 'space' && (await workspaceRole(ctx.db, p, o.ws.id)) !== 'author') throw forbidden(`only an author in ${o.ws.name} suggests a change to its voice`);
  if (o.kind === 'org' && !can(p, 'hub', 'read')) throw forbidden("only an admin's agent suggests a change to the organization's voice");
  const live = await liveVoice(ctx.db, p.orgId, o);
  const list = suggestedBy(live.voice, text, o.kind === 'person' ? 'Sprout wrote this when you asked.' : `${await nameOf(ctx, p)} asked for this.`);
  const kept = await suggest(ctx.db, p.orgId, o, 'agent', list);
  const address = rest ? `${VOICE}/${rest}` : VOICE;
  if (!list.length) return { address, status: 'unchanged', message: 'the voice already says that' };
  const where = o.kind === 'person' ? '/settings/sprout/voice' : o.kind === 'space' ? `/settings/spaces/${o.ws.slug}/voice` : '/admin/settings#hs-voice';
  return { address, status: kept ? 'saved' : 'unchanged', link: `${ctx.config.PUBLIC_URL}${where}`, message: kept ? `${kept} suggestion${kept === 1 ? '' : 's'} wait${kept === 1 ? 's' : ''} for ${o.kind === 'person' ? 'your person' : "the voice's owners"} at ${ctx.config.PUBLIC_URL}${where}. Nothing has changed yet: say so, with the link` : 'this waits already, or its owner turned it down before; nothing changed' };
}
