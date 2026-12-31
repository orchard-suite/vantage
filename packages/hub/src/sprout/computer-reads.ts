/**
 * Which instructions each person's computer holds (VAN-5048): the version
 * of every layer the last session that started there was told, by the
 * computer's name. A layer saved since is an old copy until the next session
 * starts, and an administrator may ask the open ones to read again now.
 */
import type { Db } from '../db/db.ts';
import { hostName } from './room/computers.ts';
import type { StackPart } from './stack-text.ts';

/** A layer by its kind and its name, as a computer's copy keeps its version: `estate:estate`, `persona:engineer`, `domain:payments`. */
export const layerRef = (x: Pick<StackPart, 'layer' | 'name'>): string => `${x.layer}:${x.name}`;
const KEPT: ReadonlySet<string> = new Set(['estate', 'persona', 'domain']);
const MACHINE = /^[a-z0-9][a-z0-9_-]{0,62}$/;
/** A computer nothing started on for this long is not one of theirs any more. */
const KEEP_DAYS = 45;

export interface ComputerRead {
  readonly user: string;
  readonly machine: string;
  /** The version of each layer it holds, by `layerRef`. */
  readonly layers: Readonly<Record<string, number>>;
  readonly at: Date;
  readonly asked: Date | null;
}

/** Keeps what a session that starts on a computer was told; a name that is no computer's is left out. */
export async function keepRead(db: Db, who: { readonly orgId: string; readonly userId: string }, machine: string | undefined, run: string | undefined, parts: readonly StackPart[]): Promise<void> {
  const at = hostName(machine ?? '');
  if (!MACHINE.test(at)) return;
  const layers = Object.fromEntries(parts.filter((x) => KEPT.has(x.layer)).map((x) => [layerRef(x), Number(x.version)]));
  await db.query(
    `insert into computer_reads (org_id, user_id, machine, layers, run) values ($1, $2, $3, $4::text::jsonb, $5)
     on conflict (org_id, user_id, machine) do update set layers = excluded.layers, run = excluded.run, read_at = now(), asked_at = null`,
    [who.orgId, who.userId, at, JSON.stringify(layers), run ?? null],
  );
}

/** Every computer a session started on lately, each person's newest first; one person's where one is named. */
export const computerReads = (db: Db, orgId: string, userId?: string): Promise<ComputerRead[]> =>
  db.query<ComputerRead>(
    `select user_id as user, machine, layers, read_at as at, asked_at as asked from computer_reads
      where org_id = $1 and read_at > now() - make_interval(days => ${KEEP_DAYS}) and ($2::text is null or user_id = $2) order by user_id, read_at desc`,
    [orgId, userId ?? null],
  );

/** Asks each open session on a person's computers to read its instructions again; answers how many will hear it. */
export async function askReread(db: Db, orgId: string, userId: string, by: string): Promise<number> {
  return db.transaction(async (tx) => {
    const told = await tx.query<{ id: string }>(
      `insert into run_news (org_id, run, at, kind, actor_id)
       select r.org_id, r.id, now(), 'reread', $3 from runs r
        where r.org_id = $1 and r.user_id = $2 and r.stacked and r.ended is null and r.seen_at > now() - interval '5 minutes'
          and not exists (select 1 from run_news n where n.org_id = r.org_id and n.run = r.id and n.kind = 'reread')
       returning run as id`,
      [orgId, userId, by],
    );
    await tx.query('update computer_reads set asked_at = now() where org_id = $1 and user_id = $2', [orgId, userId]);
    return told.length;
  });
}
