/**
 * The hub person a ticket names (VAN-3090), for the mirror and the import
 * alike. The mapping names them first: a line for their login or email, or
 * their email itself, resolves to whoever holds it, and `~` leaves them out.
 * One nobody holds becomes a pending person (VAN-3024), known by their
 * tracker account (`tracker:<site host>/<account id>`) and shown by the name
 * the tracker gives, so every later ticket that names them finds the same
 * person. When the mapping or the tracker gives their email, they are known
 * by it too, and the first sign-in by it makes the row theirs; when a person
 * who already signed in holds that email, the pending person is brought into
 * them. A tracker's own system account is never a person.
 */
import { PENDING_PEOPLE, type Ticket, type TicketPerson } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { holdersOf, pendingTrackerPerson, trackerAddress, trackerHolder } from '../auth/people.ts';
import { normalAddress } from '../auth/address.ts';
import { mergePending } from '../auth/identity.ts';
import { addUnmapped, mappedPerson, personKey, type Mapping, type Unmapped } from './import-map.ts';
import { ownerOf } from './owner.ts';
import type { Owner, Said, TrackedChange } from './state.ts';

/** A hub person or team a ticket names, with the name it goes by in an answer's counts. */
export type TrackerOwner = Owner & { readonly name: string };

/** Turns a ticket person into a hub owner; undefined when the mapping leaves them out or nothing names them. */
export type TrackerPeople = (who: TicketPerson | undefined, ticketUrl: string) => Promise<TrackerOwner | undefined>;

/**
 * The people of one run. `make` is false for a dry run, which finds the
 * people the hub holds and counts the ones it would make under
 * `PENDING_PEOPLE`, changing nothing; each person is resolved once a run.
 */
export function trackerPeople(ctx: AppContext, p: Principal, mapping: Mapping, u: Unmapped, opts: { readonly make: boolean }): TrackerPeople {
  const named = new Map<string, Owner | undefined>();
  const seen = new Map<string, TrackerOwner | undefined>();
  let made = 0;
  const ownerNamed = async (name: string): Promise<Owner | undefined> => {
    if (!named.has(name)) named.set(name, await ownerOf(ctx.db, p, name).catch((err: unknown) => (err instanceof HttpError && err.status === 404 ? undefined : Promise.reject(err))));
    return named.get(name);
  };

  async function resolve(who: TicketPerson, url: string, mapped: string | undefined): Promise<TrackerOwner | undefined> {
    const email = normalAddress(mapped);
    const found = mapped !== undefined ? await ownerNamed(mapped) : undefined;
    // A mapping that names a team, or anything but an email, is the mapping's word alone.
    if (mapped !== undefined && !email) {
      if (!found) addUnmapped(u, 'people', `${personKey(who)} → ${mapped}`);
      return found ? { ...found, name: mapped } : undefined;
    }
    const account = who.login ? trackerAddress(url, who.login) : undefined;
    const key = account ?? email;
    const name = who.name?.trim() || mapped || personKey(who);
    if (!key) {
      addUnmapped(u, 'people', personKey(who));
      return undefined;
    }
    if (!opts.make) {
      const held = found ?? (account ? await trackerHolder(ctx.db, p.orgId, account) : undefined);
      if (held) return { kind: 'user', id: 'kind' in held ? held.id : held.userId, name };
      addUnmapped(u, PENDING_PEOPLE, personKey(who));
      return undefined;
    }
    const id = await ctx.db.transaction(async (tx) => {
      const holder = account ? await trackerHolder(tx, p.orgId, account) : undefined;
      if (found?.kind === 'user') {
        if (holder?.pending && holder.userId !== found.id) await mergePending(tx, ctx.log, p.orgId, holder.userId, found.id, 'tracker');
        else if (!holder && account) await tx.query("insert into person_addresses (org_id, address, user_id, source) values ($1, $2, $3, 'tracker') on conflict do nothing", [p.orgId, account, found.id]);
        return found.id;
      }
      if (holder) {
        // A pending person learns the email the mapping or the tracker now gives, when nobody holds it.
        if (email && holder.pending && !(await holdersOf(tx, p.orgId, [email])).size) {
          await tx.query("insert into person_addresses (org_id, address, user_id, source) values ($1, $2, $3, 'tracker') on conflict do nothing", [p.orgId, email, holder.userId]);
          await tx.query('update users set email = coalesce(email, $2) where id = $1', [holder.userId, email]);
        }
        return holder.userId;
      }
      made++;
      return pendingTrackerPerson(tx, p.orgId, { address: key, email, name: who.name });
    });
    return { kind: 'user', id, name };
  }

  return async (who, url) => {
    if (!who || who.system) return undefined;
    const mapped = mappedPerson(mapping, who);
    if (mapped === null) return undefined;
    const cacheKey = `${who.login ?? ''}|${who.email ?? ''}|${mapped ?? ''}`;
    if (!seen.has(cacheKey)) {
      const before = made;
      seen.set(cacheKey, await resolve(who, url, mapped));
      if (made > before) ctx.log.info('tracker.person.pending', { orgId: p.orgId, made });
    }
    return seen.get(cacheKey);
  };
}

/** One history entry as a `tracked` event says it. */
export interface Tracked {
  readonly said: Said & { readonly ref: string };
  readonly changes: readonly TrackedChange[];
}

/** A ticket's history as `tracked` events, oldest first, each by the person who made it; `tracker` names its own automation. */
export async function trackedOf(people: TrackerPeople, t: Ticket, tracker: string): Promise<Tracked[]> {
  const out: Tracked[] = [];
  for (const h of t.history ?? []) {
    const by = await people(h.by, t.url);
    const changes = h.changes.map((c): TrackedChange => ({ field: c.field, ...(c.from !== undefined ? { from: c.from } : {}), ...(c.to !== undefined ? { to: c.to } : {}) }));
    out.push({ said: { by: by?.kind === 'user' ? by.id : null, name: h.by?.system ? `${tracker} automation` : (h.by?.name ?? (h.by ? personKey(h.by) : 'someone')), at: h.at, ref: h.id }, changes });
  }
  return out;
}
