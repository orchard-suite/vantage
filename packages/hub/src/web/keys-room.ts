/**
 * The Keys and secrets room (VAN-5048 point 4), as a model the app draws:
 * every credential the hub holds or gave out, and when each ends. Tokens
 * with their maker, reach, last use, and end, beside the hub's default end;
 * secrets with what names them, the model key's state, and the modules'
 * apps; the live guest links; and the move to space key codes.
 */
import type { KeysFacts } from './keys-data.ts';
import { KEYS_TABS, keysHref, type KeysTab } from './keys-paths.ts';
import { reachOf } from './settings-tokens.ts';
import { plural } from './library.ts';
import { dayOf } from '../day.ts';

export type KeysTone = 'ok' | 'warn' | 'bad' | '';

export interface TokenLine {
  readonly id: string;
  readonly name: string;
  /** What signs in with it: a person, a script, or an agent by name. */
  readonly what: string;
  readonly maker: string;
  readonly reach: string;
  /** When it was last used, as an instant; absent when never. */
  readonly seen?: string;
  /** Its last day, YYYY-MM-DD; absent when it never ends. */
  readonly ends?: string;
  readonly tone: KeysTone;
}

export interface KeysModel {
  readonly tab: KeysTab;
  readonly tabs: readonly { readonly id: KeysTab; readonly label: string; readonly href: string; readonly current: boolean }[];
  readonly sum: string;
  readonly tokens?: { readonly days: number | null; readonly keepJobs: boolean; readonly policy: string; readonly forever: number; readonly rows: readonly TokenLine[] };
  readonly secrets?: {
    readonly rows: readonly { readonly name: string; readonly changed: string; readonly usedBy: readonly string[] }[];
    readonly model: { readonly text: string; readonly tone: KeysTone; readonly detail: string };
    readonly apps: readonly { readonly id: string; readonly name: string; readonly clientId: string; readonly line: string }[];
  };
  readonly links?: { readonly rows: readonly { readonly id: string; readonly documentId: string; readonly title: string; readonly href: string; readonly maker: string; readonly ends: string; readonly line: string }[] };
  readonly rekey?: {
    readonly say: string;
    readonly faults: readonly string[];
    readonly pending: number;
    readonly spaces: readonly { readonly workspace: string; readonly code: string; readonly line: string; readonly sample: readonly string[] }[];
  };
}

const SOON_MS = 14 * 86_400_000;

function tokenLine(t: KeysFacts['tokens'][number], now: number): TokenLine {
  const ends = t.expiresAt ? dayOf(t.expiresAt) : undefined;
  return {
    id: t.id,
    name: t.name,
    what: t.agent ? `Signs in ${t.agent}` : t.kind === 'personal' ? 'Acts as its maker' : 'A script',
    maker: t.maker,
    reach: t.kind === 'personal' ? 'All its maker may do' : reachOf(t.scope),
    ...(t.lastUsedAt ? { seen: t.lastUsedAt.toISOString() } : {}),
    ...(ends ? { ends } : {}),
    tone: !t.expiresAt ? 'warn' : t.expiresAt.getTime() - now < SOON_MS ? 'bad' : '',
  };
}

export function keysModel(f: KeysFacts, tab: KeysTab, now = Date.now()): KeysModel {
  const forever = f.tokens.filter((t) => !t.expiresAt).length;
  const words: Readonly<Record<KeysTab, string>> = { tokens: `Tokens ${f.tokens.length}`, secrets: `Secrets and apps ${f.secrets.length + f.apps.length}`, links: `Guest links ${f.links.length}`, rekey: 'Platform: space key codes' };
  return {
    tab,
    tabs: KEYS_TABS.map((t) => ({ id: t, label: words[t], href: keysHref(t), current: t === tab })),
    sum: `${plural(f.tokens.length, 'token')} can call the hub, ${forever ? `${forever} with no end date` : 'each with an end date'}. ${plural(f.secrets.length, 'secret')} stored, and ${plural(f.links.length, 'guest link')} open.`,
    ...(tab === 'tokens'
      ? {
          tokens: {
            days: f.ends.days,
            keepJobs: f.ends.keepJobs,
            policy: f.ends.days ? `A new token ends after ${plural(f.ends.days, 'day')}${f.ends.keepJobs ? ", except a job's" : ''}.` : 'A new token never ends unless its maker picks a date.',
            forever,
            rows: f.tokens.map((t) => tokenLine(t, now)),
          },
        }
      : {}),
    ...(tab === 'secrets'
      ? {
          secrets: {
            rows: f.secrets.map((s) => ({ name: s.name, changed: dayOf(s.updatedAt), usedBy: s.usedBy })),
            model: !f.model.set
              ? { text: 'No model key', tone: 'warn', detail: 'Sprout and the writing helpers need one. Set AI_API_KEY or AI_KEY_FILE where the hub runs.' }
              : {
                  text: f.model.ready ? 'Set and ready' : 'Set, with nowhere to send it',
                  tone: f.model.ready ? 'ok' : 'warn',
                  detail: `${f.model.kind === 'claude-subscription' ? 'A Claude subscription' : 'An API key'}${f.model.host ? `, sent to ${f.model.host}` : ''}${f.model.fromFile ? ', read from a file on each use, so a new key needs no restart' : ''}.${f.model.ready ? '' : ' Set AI_BASE_URL where the hub runs.'}`,
                },
            apps: f.apps.map((a) => ({ id: a.id, name: a.name, clientId: a.clientId, line: `Works ${a.kinds.length ? a.kinds.join(', ') : 'no kind yet'} in ${a.workspace}` })),
          },
        }
      : {}),
    ...(tab === 'links' ? { links: { rows: f.links.map((g) => ({ id: g.id, documentId: g.documentId, title: g.title, href: g.href, maker: g.maker, ends: g.expiresAt.toISOString(), line: `${plural(g.opens, 'open')}${g.passcode ? ', behind a passcode' : ', no passcode'}` })) } } : {}),
    ...(tab === 'rekey' && f.rekey ? { rekey: rekeyPart(f.rekey) } : {}),
  };
}

function rekeyPart(r: NonNullable<KeysFacts['rekey']>): NonNullable<KeysModel['rekey']> {
  const c = r.check;
  const faults = [...(c.wrong.length ? [`${plural(c.wrong.length, 'old key')} no longer ${c.wrong.length === 1 ? 'finds its item' : 'find their items'}: ${c.wrong.slice(0, 5).join(', ')}`] : []), ...(c.twice ? [`${plural(c.twice, 'key')} two items share`] : [])];
  const spaces = r.plan.spaces.filter((s) => s.moved.length);
  return {
    say: c.pending ? `${plural(c.pending, 'space')} still ${c.pending === 1 ? 'keeps' : 'keep'} the old keys. Moving gives each item its space's code; every old key still finds its item.` : `Every item carries its space's code. ${plural(c.old, 'old key')} still ${c.old === 1 ? 'finds its item' : 'find their items'}.`,
    faults,
    pending: c.pending,
    spaces: spaces.map((s) => ({ workspace: s.workspace, code: s.code, line: `${plural(s.moved.length, 'item')} ${s.moved.length === 1 ? 'moves' : 'move'} to ${s.code}, ${s.kept} keep their keys${s.retired.length ? `; ${s.retired.join(', ')} ${s.retired.length === 1 ? 'retires' : 'retire'}` : ''}`, sample: s.moved.slice(0, 3).map((m) => `${m.from} becomes ${m.to}`) })),
  };
}
