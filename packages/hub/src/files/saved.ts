/**
 * A file another tool saved while Sprout worked (VAN-5028 point 12): the
 * hub's own saves note themselves, and a tool the estate names in
 * SPROUT_FILE_SAVERS answers with the file it saved. The change and the
 * file are kept at once by the file's link, so it has its card and its
 * place on the person's list; the worker reads which file it is, and the
 * version before, from the store.
 */
import { ulid } from '../decisions/ulid.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { WORK_CHANNEL } from '../db/tell.ts';
import type { MadeThing } from '../sprout/turn-things-shape.ts';
import { fileAddress, isFileId, linkId } from './address.ts';
import { tellFiles } from './changes.ts';

/** A tool's name as an estate writes it, `<server>.<tool>`, whatever way a runtime spells it. */
export const toolName = (name: string): string => (name.startsWith('mcp__') ? name.slice(5).replace('__', '.') : name);

interface Saved {
  readonly url: string;
  readonly name: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The file an answer names: its `item`, or itself, with the link it opens at. An answer cut short is read by its words. */
export function savedIn(output: string): Saved | undefined {
  let url: unknown;
  let name: unknown;
  const at = output.indexOf('{');
  try {
    const v: unknown = JSON.parse(at < 0 ? '' : output.slice(at));
    const item = isObject(v) && isObject(v['item']) ? v['item'] : v;
    if (isObject(item)) ({ webUrl: url, name } = item);
  } catch {
    const read = (key: string): unknown => {
      const m = new RegExp(`"${key}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(output);
      return m ? JSON.parse(m[1]!) : undefined;
    };
    url = read('webUrl');
    name = read('name');
  }
  return typeof url === 'string' && /^https:\/\//.test(url) && typeof name === 'string' && name ? { url, name } : undefined;
}

/** Notes a file a named tool saved in a conversation, once for each call; answers its card. */
export async function noteSaved(ctx: AppContext, tx: Db, at: { readonly id: string; readonly org_id: string; readonly user_id: string }, end: { readonly call: string; readonly output: string; readonly error: boolean }, started: (call: string) => string | undefined): Promise<MadeThing[]> {
  const savers = ctx.config.SPROUT_FILE_SAVERS;
  if (!savers.length || end.error || !end.output.includes('webUrl')) return [];
  const name = started(end.call) ?? (await tx.query<{ name: string }>("select body->>'name' as name from sprout_events where conversation_id = $1 and body->>'kind' = 'tool.started' and body->>'call' = $2 limit 1", [at.id, end.call]))[0]?.name;
  if (!name || !savers.includes(toolName(name))) return [];
  const saved = savedIn(end.output);
  if (!saved) {
    ctx.log.warn('files.saved.unread', { tool: toolName(name) });
    return [];
  }
  const id = linkId(saved.url);
  if (!isFileId(id)) return [];
  const personal = /-my\./i.test(URL.parse(saved.url)?.host ?? '');
  const kept = await tx.query(
    `insert into file_changes (id, org_id, user_id, file_id, verb, what, conversation_id, call_id) values ($1, $2, $3, $4, 'changed', 'Saved', $5, $6)
       on conflict (conversation_id, call_id) where call_id is not null do nothing returning id`,
    [`fch_${ulid().toLowerCase()}`, at.org_id, at.user_id, id, at.id, end.call],
  );
  if (!kept.length) return [];
  await tx.query(
    `insert into person_files (org_id, user_id, file_id, name, home, place, open_url, modified_at) values ($1, $2, $3, $4, $5, $6, $7, now()) on conflict (user_id, file_id) do update set modified_at = now()`,
    [at.org_id, at.user_id, id, saved.name, personal ? 'onedrive' : 'sharepoint', personal ? 'OneDrive' : 'SharePoint', saved.url],
  );
  // The feed names the file soonest, so the list is due now.
  await tx.query("update drive_marks set read_at = 'epoch' where user_id = $1", [at.user_id]);
  await tellFiles(tx, at.user_id);
  // Told once the change is kept: a worker told sooner finds nothing to do, and rests.
  tx.tell(WORK_CHANNEL, 'drive');
  return [{ verb: 'saved', address: fileAddress(id), title: saved.name, link: `${ctx.config.PUBLIC_URL}/files/${encodeURIComponent(id)}` }];
}
