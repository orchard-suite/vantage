/**
 * No blind rewrites, and a writer told of a lease (VAN-3066). A rewrite of
 * a thing that exists merges against the version its writer read: the one
 * the write names, or the one this run last read whole. With neither it is
 * refused, so a stale copy can never put back what another session changed.
 * A lease never stops a write; the writer is told who holds it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { parseAddress, type Address } from './address.ts';
import { placeAddress } from './items.ts';
import { documentAt, pagePaths } from './things.ts';
import { heldBy, leaseLine, leasesInDocument, leasesOn, rememberRead, renewLeases, thingAt, versionRead, type Thing } from '../leases/lease.ts';
import type { ChangeResult } from './change.ts';

/** The version a rewrite merges against; undefined for a thing that is new. */
export async function baseOf(ctx: AppContext, p: Principal, a: Address, given: string | undefined): Promise<string | undefined> {
  if (given !== undefined) return given;
  if (a.kind !== 'document' && a.kind !== 'page' && a.kind !== 'record' && a.kind !== 'item' && a.kind !== 'journal-day') return undefined;
  const t = await thingAt(ctx, p, a);
  if (!t) return undefined;
  if (a.kind === 'page') {
    const at = await documentAt(ctx, p, a, 'viewer');
    if (!at?.head || !pagePaths(at.head).includes(a.page)) return undefined;
  }
  const read = await versionRead(ctx.db, p, t);
  if (read !== undefined) return read;
  throw badRequest(`${t.address} exists, and a rewrite names the version it read: read it whole first (vantage_read ${t.address}, or every page of it at one version) and write from that text, or change only what you mean to with vantage_patch`);
}

/** Keeps what a write saved as the version its run read: the writer holds that whole text. */
export async function rememberWrites(ctx: AppContext, p: Principal, out: readonly ChangeResult[]): Promise<void> {
  for (const r of out) {
    if (r.version === undefined || (r.status !== 'saved' && r.status !== 'created' && r.status !== 'unchanged' && !(r.status === 'conflict' && r.readWhole))) continue;
    const t = await placeAddress(ctx, p, parseAddress(r.address))
      .then((a) => thingAt(ctx, p, a))
      .catch(() => undefined);
    if (t) await rememberRead(ctx.db, p, t, r.version);
  }
}

const covers = (thing: string, address: string): boolean => thing === address || thing.startsWith(`${address}/`) || thing.startsWith(`${address}#`);

/** Renews the caller's leases on what it changed, and tells it of a lease another run holds there. */
export async function withLeases(ctx: AppContext, p: Principal, placed: readonly Address[], out: readonly ChangeResult[]): Promise<ChangeResult[]> {
  const things = (await Promise.all(placed.map((a) => thingAt(ctx, p, a).catch(() => undefined)))).filter((t): t is Thing => !!t && !t.item);
  if (!things.length) return [...out];
  const keys = things.map((t) => t.key);
  await renewLeases(ctx.db, p, keys);
  // A change to a document reaches its pages and views, so a lease on any of them is named.
  const docs = [...new Set(things.map((t) => t.versionKey).filter((k) => k.startsWith('doc:')))];
  const found = [...(await leasesOn(ctx.db, p.orgId, keys)).values(), ...(await Promise.all(docs.map((d) => leasesInDocument(ctx.db, p.orgId, d.slice('doc:'.length))))).flat()];
  const others = found.filter((l) => !heldBy(l, p));
  if (!others.length) return [...out];
  return out.map((r) => {
    if (r.status !== 'saved' && r.status !== 'unchanged' && r.status !== 'conflict') return r;
    const l = others.find((x) => covers(x.address, r.address));
    return l ? { ...r, message: `${r.message} ${l.address} is ${leaseLine(l, p)}; a lease never stops a write, so tell them what you changed: vantage_lease {"address":"${l.address}","note":"..."}` } : r;
  });
}
