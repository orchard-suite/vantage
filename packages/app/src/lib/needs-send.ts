/**
 * An act whose move takes values, sent: the work a request becomes is
 * filed first and links came-from it beside the move (VAN-3155), then the
 * values and the move go as one request. A refusal is the error's words.
 */
import { needsBatch, workToFile, type Act, type NeedValues } from '../../../hub/src/web/desk-stage-model.ts';
import { send } from './api.ts';

interface Result {
  readonly status: string;
  readonly key?: string;
  readonly line: string;
}

async function batch(actions: readonly Record<string, unknown>[]): Promise<readonly Result[]> {
  const b = await send<{ readonly results: readonly Result[] }>('POST', '/api/v1/items/batch', { actions });
  const refused = b.results.find((x) => x.status === 'refused');
  if (refused) throw new Error(refused.line);
  return b.results;
}

export async function sendNeeds(a: Act, item: { readonly key: string; readonly title: string }, note: string, vals: NeedValues, key: string): Promise<void> {
  const file = workToFile(a, item.title, vals, key);
  const made = file ? (await batch([file]))[0]?.key : undefined;
  await batch([...(made ? [{ verb: 'link', key: `${key}:link:came-from`, item: made, rel: 'came-from', target: item.key }] : []), ...needsBatch(a, item.key, note, vals, key).actions]);
}
