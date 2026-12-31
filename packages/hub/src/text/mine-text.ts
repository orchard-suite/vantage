/** The caller's own work as text at `@me`, and everything they asked for at `@me#requests` (VAN-3155 point 14): the read an agent, and Sprout, answers a person from. */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { openWork } from '../desk/held.ts';
import { askedBy, askedText } from '../tracking/asked.ts';
import { mineText } from '../tracking/mine.ts';
import { REQUESTS_PART } from './address.ts';

/** The most requests `@me` shows before it names the whole list. */
const IN_MINE = 8;

export async function mineAt(ctx: AppContext, p: Principal, part?: string): Promise<string> {
  const root = ctx.config.PUBLIC_URL;
  if (part !== undefined) return askedText(await askedBy(ctx, p, Number(REQUESTS_PART.exec(part)?.[1] ?? 1)), root);
  const [work, asked] = await Promise.all([openWork(ctx, p), askedBy(ctx, p)]);
  return mineText(work, root, askedText(asked, root, IN_MINE));
}
