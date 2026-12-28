/** A write to `files/<id>` (VAN-5028): a new file, a deck saved over its PowerPoint copy, or a file's own text. */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { ChangeResult } from '../text/change.ts';
import { saveDeckOver } from './copies.ts';
import { NEW, writeFileThing } from './files.ts';
import { addressIn, madeResult, saveNew } from './make.ts';

/** `files/new/<name>` makes a file, answered at the address its store gave it; a deck's address saves that deck over a PowerPoint file; anything else is the file's text. */
export async function writeFile(ctx: AppContext, p: Principal, id: string, text: string): Promise<ChangeResult> {
  if (id.startsWith(NEW)) return madeResult(ctx, await saveNew(ctx, p, id.slice(NEW.length), text));
  const deck = addressIn(text);
  return (deck && (await saveDeckOver(ctx, p, id, deck))) || writeFileThing(ctx, p, id, text);
}
