/**
 * What a person did with Sprout, read from what their talks did (VAN-5102):
 * which tools a turn called, what the person sent, what they pressed. No
 * model judges a talk, and no words in it are read for meaning. A turn the
 * hub began by itself, as it wakes a chief of staff with news, is nobody's.
 */
import type { ConversationEvent } from '../sprout/contract.ts';

export interface Deed {
  readonly deed: string;
  readonly thing: string;
  readonly at: string;
}

/** A deed that holds only if the item it names was being worked at that moment. */
export interface AskedOn extends Deed {
  readonly item: string;
}

export interface Talk {
  readonly id: string;
  /** Its person's chief of staff for a day. */
  readonly chief: boolean;
}

type Fields = Readonly<Record<string, unknown>>;
const fields = (v: unknown): Fields => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Fields) : {});
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** One call to the hub, however Sprout made it: by the tool's own name, through the tool that calls others, or as a request. */
export interface HubCall {
  readonly tool: string;
  readonly args: Fields;
}

/** The hub call a tool call is; undefined for a call to anything else. */
export function hubCall(name: string, input: unknown): HubCall | undefined {
  const m = /^mcp__(?:plugin_vantage_)?vantage__(.+)$/.exec(name);
  if (!m) return undefined;
  const args = fields(input);
  if (m[1] === 'vantage_tool') return { tool: text(args['tool']), args: fields(args['arguments']) };
  if (m[1] !== 'call') return { tool: m[1]!, args };
  const body = fields(args['body']);
  const path = text(args['path']);
  if (path === '/mcp') {
    const params = fields(body['params']);
    return hubCall(`mcp__vantage__${text(params['name'])}`, params['arguments']);
  }
  const verb = /^\/api\/v1\/text\/(\w+)/.exec(path)?.[1];
  if (verb) return { tool: `vantage_${verb}`, args: body };
  const item = /^\/api\/v1\/items\/([A-Z][A-Z0-9]*-\d+)/.exec(path)?.[1];
  return { tool: 'request', args: { ...body, ...(item ? { address: item } : {}) } };
}

/** Every address a call names, in any of the shapes a call takes. */
function addresses(args: Fields): string[] {
  const out: string[] = [];
  const take = (v: unknown): void => {
    if (typeof v === 'string') out.push(...(v.startsWith('[') ? [...v.matchAll(/"([^"]+)"/g)].map((m) => m[1]!) : [v]));
    else if (Array.isArray(v)) v.forEach(take);
    else if (typeof v === 'object' && v !== null) take((v as Fields)['address']);
  };
  for (const k of ['address', 'addresses', 'reads', 'writes', 'edits', 'item']) take(args[k]);
  return out;
}

const KEY = /^#?([A-Z][A-Z0-9]*-\d+)(?:#|$)/;

/** What each tool outside the hub is, by its name: a person's mail, calendar, chats, and files, or any other tool they gave Sprout. */
const OUTSIDE: readonly (readonly [deed: string, name: RegExp])[] = [
  ['mail-found', /^mcp__(?:mail|plugin_exchange_exchange)__(?:search|get|list)|^mcp__gate__office_(?:day-)?mail$/],
  ['calendar-read', /^mcp__(?:calendar|plugin_calendar_calendar)__(?!create|delete|update)|^mcp__gate__office_(?:day-)?calendar$/],
  ['teams-found', /^mcp__(?:teams|plugin_teams_teams)__(?:search|get|list)|^mcp__gate__office_teams$/],
  ['file-opened', /^mcp__(?:files|plugin_sharepoint_sharepoint)__|^mcp__gate__office_files$/],
  ['tool-used', /^mcp__gate__(?!office_)/],
];

/** The kinds of event a talk is read from; its words are never fetched. */
export const READ_KINDS = ['sent', 'tool.started', 'tool.ended', 'rewound', 'model', 'space'] as const;

/**
 * The deeds in a stretch of one talk. `mine` says whether the turn the
 * stretch opens in answers its person, and is handed back for the next.
 */
export function talkDeeds(talk: Talk, events: readonly ConversationEvent[], mine: boolean): { readonly deeds: (Deed | AskedOn)[]; readonly mine: boolean } {
  const deeds: (Deed | AskedOn)[] = [];
  let at = '';
  const add = (deed: string, thing = talk.id): void => void deeds.push({ deed, thing, at });
  for (const e of events) {
    at = e.at;
    if (e.kind === 'sent') {
      mine = !e.hub;
      if (!mine || e.resumes) continue;
      add('sprout-asked');
      if (e.page?.selected) add('point-and-ask');
      if (e.attachments?.length) add('here-look');
      if (/^\/[a-z][\w:-]*(?:\s|$)/.test(e.text)) add('shortcut');
    } else if (e.kind === 'rewound') add('take-two');
    else if (e.kind === 'model') add('voice');
    else if (e.kind === 'space' && e.space) add('right-room');
    else if (!mine) continue;
    else if (e.kind === 'tool.ended') {
      if (e.made?.length && !e.error) add('sprout-kept');
    } else if (e.kind === 'tool.started') {
      for (const [deed, name] of OUTSIDE) if (name.test(e.name)) add(deed);
      const call = talk.chief ? hubCall(e.name, e.input) : undefined;
      if (!call) continue;
      add('morning-chief');
      const writes = /write|patch/.test(call.tool);
      for (const a of addresses(call.args)) {
        if (/^chats\/(?!this)/.test(a) && writes) add('word-gets-around');
        else if (/^chats(?:$|\/|#)/.test(a) && !writes) add('roll-call');
        if (/^#?[A-Z][A-Z0-9]*-\d+#path$/.test(a)) add('clear-the-way');
        const item = KEY.exec(a)?.[1];
        if (item && !writes && !('note' in call.args)) deeds.push({ deed: 'how-is-it', thing: item, item, at });
      }
    }
  }
  return { deeds, mine };
}
