/**
 * Someone looks at the room (VAN-5104): while an admin has Running now
 * open, the hub tells the shared host so, and the host tells its room more
 * often and as it moves. The word holds for a while and is said again
 * while the page is open, so it wears off by itself when the page closes
 * or this copy of the hub stops. The open page hears each time a new word
 * of the room is kept.
 */
import type { AppContext } from '../../context.ts';
import { channelName, maybe, type Db } from '../../db/db.ts';
import { follower } from '../../web/event-stream.ts';

/** How long the shared host may take it that someone looks, and how often it is told again while they do. */
const HOLDS_S = 60;
const AGAIN_MS = 20_000;

/** Where an open page hears that the room was told anew. */
export const roomTold = (orgId: string): string => channelName('vantage_sprout_room', orgId);
/** Where the copy of the hub that holds the shared host's line hears that someone looks. */
export const roomWatched = (orgId: string): string => channelName('vantage_sprout_room_watched', orgId);

/** The word as the line carries it down. */
export const watchedFrame = (): string => JSON.stringify({ watched: { room: HOLDS_S } });

/** A shared host that does not name `watched` would refuse the word, so it is not told. */
const takesWatched = async (db: Db, orgId: string): Promise<boolean> => (await maybe<{ yes: boolean }>(db, "select 'watched' = any(can) as yes from sprout_shared_hosts where org_id = $1", [orgId]))?.yes ?? false;

/** Says that someone looks until the returned call, and calls `told` each time the room was told. */
export async function watchRoom(ctx: AppContext, orgId: string, told: () => void): Promise<() => Promise<void>> {
  const unlisten = await ctx.db.listen(roomTold(orgId), told);
  const say = follower(ctx, 'room watched', async () => {
    if (await takesWatched(ctx.db, orgId)) await ctx.db.notify(roomWatched(orgId), '');
    return false;
  });
  // A word that did not go is said again by the next; the page reads on either way.
  const beat = (): void => void say().catch((err: unknown) => ctx.log.debug('sprout.room.watched.unsaid', { orgId, error: err }));
  beat();
  const timer = setInterval(beat, AGAIN_MS);
  return async () => {
    clearInterval(timer);
    await unlisten();
  };
}
