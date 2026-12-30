/**
 * An act whose move takes values, sent: the work a request becomes is
 * filed first and links came-from it beside the move (VAN-3155), then the
 * values and the move go as one request. A refusal is the error's words.
 */
import { needsBatch, workToFile, type Act, type NeedValues } from '../../../hub/src/web/desk-stage-model.ts';
import { send } from './api.ts';
import { noteMovedOn } from './seen.ts';

/** Where in the feed the page the act stands on was read, as a header (seen.ts). */
type Seen = Readonly<Record<string, string>>;

interface Result {
  readonly status: string;
  readonly key?: string;
  readonly line: string;
  readonly moved?: string;
}

async function batch(actions: readonly Record<string, unknown>[], seen: Seen): Promise<readonly Result[]> {
  const b = await send<{ readonly results: readonly Result[] }>('POST', '/api/v1/items/batch', { actions }, seen);
  const refused = b.results.find((x) => x.status === 'refused');
  if (refused?.moved) noteMovedOn(refused.moved);
  if (refused) throw new Error(refused.moved ?? refused.line);
  return b.results;
}

export async function sendNeeds(a: Act, item: { readonly key: string; readonly title: string }, note: string, vals: NeedValues, key: string, seen: Seen): Promise<void> {
  const file = workToFile(a, item.title, vals, key);
  const made = file ? (await batch([file], seen))[0]?.key : undefined;
  await batch([...(made ? [{ verb: 'link', key: `${key}:link:came-from`, item: made, rel: 'came-from', target: item.key }] : []), ...needsBatch(a, item.key, note, vals, key).actions], seen);
}
