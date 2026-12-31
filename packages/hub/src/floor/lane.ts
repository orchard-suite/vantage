/**
 * A run as the one lane of runs draws it (VAN-5059 point 8): from its start
 * to its end, or to now while it works, cut to the window the page shows,
 * with how it stands. Today, Builders, and an item read a run through this,
 * so a run spans the same on each. Where a page shows a day of work, the
 * runs on one item are one piece, named by the item, with its big moments
 * and how it ended; an item's own page keeps each run by its agent.
 */
import type { LaneRun, LaneRunState, RunMoment } from '@vantage/layout/core';
import { agentShort } from '../auth/agent-shown.ts';
import type { Db } from '../db/db.ts';
import type { FloorRun } from './read.ts';
import { runHref } from './words.ts';

/** The window a page shows, in milliseconds. */
export interface LaneWindow {
  readonly start: number;
  readonly end: number;
}

const iso = (ms: number): string => new Date(ms).toISOString();

/** The run's span in the window, or none when it falls outside it. */
export function laneRunOf(r: FloorRun, w: LaneWindow, now: number = Date.now()): LaneRun | null {
  const end = Math.min(w.end, now);
  const started = Date.parse(r.started);
  const from = Math.max(started, w.start);
  // A run that stopped ends at its last act, not when its session was last heard or marked stopped.
  const to = r.state === 'working' && (r.live || r.claimed) ? end : Math.min(Date.parse(r.state === 'stopped' ? (r.last?.at ?? r.ended ?? r.started) : (r.ended ?? r.heard)), w.end);
  if (from >= w.end || to < w.start) return null;
  const state: LaneRunState = r.state === 'working' ? (r.waits || r.asks ? 'waiting' : 'working') : r.state;
  return {
    id: `run:${r.id}`,
    title: agentShort(r.agent.shown),
    ...(r.item ? { key: r.item.key } : {}),
    href: runHref(r.id),
    state,
    start: iso(from),
    end: iso(Math.max(from, to)),
    runs: [r.id],
    ...(started < w.start ? { began: r.started } : {}),
    ...(state === 'waiting' && r.waits ? { waits: r.waits } : {}),
  };
}

/** A big moment of an item, as its events say it. */
export interface ItemMoment extends RunMoment {
  readonly key: string;
}

/** The most moments one window reads. */
const MOMENTS = 400;

/** The big moments in the window of the items these runs worked: claimed, asked, answered, and shipped. */
export async function momentsOf(db: Db, orgId: string, runs: readonly FloorRun[], w: LaneWindow): Promise<ItemMoment[]> {
  const keys = [...new Set(runs.flatMap((r) => (r.item ? [r.item.key] : [])))];
  if (!keys.length) return [];
  const rows = await db.query<{ key: string; at: Date; type: string; text: string | null; run: string | null }>(
    `select i.key, e.at, e.type, e.data ->> 'text' as text, e.data ->> 'run' as run
       from items i join item_events e on e.item_id = i.id
      where i.org_id = $1 and i.key = any($2::text[]) and e.at >= $3 and e.at < $4
        and (e.type = 'answered' or (e.type = 'asked' and (e.data ->> 'agent' is not null or e.data ->> 'run' is not null))
          or (e.type = 'claimed' and coalesce(e.data ->> 'agentId', '') <> '') or (e.type = 'moved' and e.data ->> 'class' = 'done'))
      order by e.position desc limit $5`,
    [orgId, keys, new Date(w.start), new Date(w.end), MOMENTS],
  );
  const says = new Map(runs.map((r) => [r.id, agentShort(r.agent.shown)]));
  return rows.reverse().map((r): ItemMoment => {
    const at = r.at.toISOString();
    if (r.type === 'asked') return { key: r.key, at, kind: 'asked', words: r.text ? `Asked: ${r.text}` : 'Asked a question' };
    if (r.type === 'answered') return { key: r.key, at, kind: 'answered', words: 'Got an answer' };
    if (r.type === 'claimed') return { key: r.key, at, kind: 'claimed', words: `Claimed by ${says.get(r.run ?? '') ?? 'an agent'}` };
    return { key: r.key, at, kind: 'shipped', words: 'Shipped' };
  });
}

/** One item's runs as one piece: the runs on it, together, with what happened to it and how it stands now. */
function pieceOf(runs: readonly FloorRun[], moments: readonly ItemMoment[], w: LaneWindow, now: number): LaneRun | null {
  const lanes = runs.flatMap((r) => laneRunOf(r, w, now) ?? []).sort((a, b) => a.start.localeCompare(b.start));
  const newest = [...runs].sort((a, b) => Date.parse(b.started) - Date.parse(a.started))[0]!;
  const item = newest.item!;
  if (!lanes.length) return null;
  // Work that shipped is done, even while a session that did it stays open.
  const done = item.class === 'done' && !runs.some((r) => r.claimed);
  const at = (s: LaneRunState): LaneRun | undefined => lanes.find((l) => l.state === s);
  const state: LaneRunState = done ? 'finished' : at('waiting') ? 'waiting' : at('working') ? 'working' : (lanes.find((l) => l.id === `run:${newest.id}`)?.state ?? lanes.at(-1)!.state);
  const shipped = moments.findLast((m) => m.kind === 'shipped');
  const asked = moments.findLast((m) => m.kind === 'asked');
  const open = asked && !moments.some((m) => m.kind === 'answered' && m.at > asked.at) ? asked : undefined;
  const stops = runs.flatMap((r): RunMoment[] => (r.stop && r.state === 'stopped' && !done ? [{ at: r.last?.at ?? r.stop.at, kind: 'stopped', words: r.stop.how === 'stopped' ? 'A person stopped it' : 'Stopped before it finished' }] : []));
  const start = lanes[0]!.start;
  const last = lanes.map((l) => l.end).sort().at(-1)!;
  // A finished piece ends where it shipped, not when its sessions were last heard.
  const end = done ? (shipped && shipped.at > start ? shipped.at : last) : last;
  const waits = runs.some((r) => r.asks) ? open?.at : undefined;
  const since = state === 'waiting' ? (waits ?? lanes.flatMap((l) => l.waits ?? []).sort()[0]) : undefined;
  const began = lanes.flatMap((l) => l.began ?? []).sort()[0];
  return {
    id: `run:${newest.id}`,
    title: item.title,
    key: item.key,
    href: runHref(newest.id),
    state,
    start,
    end,
    agent: agentShort(newest.agent.shown),
    runs: runs.map((r) => r.id),
    moments: [...moments.map(({ key: _k, ...m }): RunMoment => m), ...stops].sort((a, b) => a.at.localeCompare(b.at)),
    ...(since ? { waits: since } : {}),
    ...(began ? { began } : {}),
    ...(done ? { ended: 'shipped' } : {}),
  };
}

/** The pieces of work these runs did in the window: one for each item, named by it. A run on no item is no piece. */
export function piecesOf(runs: readonly FloorRun[], moments: readonly ItemMoment[], w: LaneWindow, now: number = Date.now()): LaneRun[] {
  const by = new Map<string, FloorRun[]>();
  for (const r of runs) if (r.item) by.set(r.item.key, [...(by.get(r.item.key) ?? []), r]);
  return [...by].flatMap(([key, held]) => pieceOf(held, moments.filter((m) => m.key === key), w, now) ?? []);
}

/** The runs as a page of many people's work draws them: the pieces, each with its busy minutes, and a run on no item by its agent. */
export async function workedLanes(db: Db, orgId: string, runs: readonly FloorRun[], w: LaneWindow, now: number = Date.now()): Promise<LaneRun[]> {
  const lanes = [...piecesOf(runs, await momentsOf(db, orgId, runs, w), w, now), ...runs.flatMap((r) => (r.item ? [] : (laneRunOf(r, w, now) ?? [])))];
  return withBusy(db, runs.map((r) => r.person.id), lanes, w);
}

/** The most bins a lane's busy minutes come in: a lane of days groups its minutes. */
const BINS = 720;

/** These lanes with their busy minutes in the window, as the pulse counted them (VANW-1378); one nobody counted stays without. */
export async function withBusy(db: Db, people: readonly (string | null)[], lanes: readonly LaneRun[], w: LaneWindow): Promise<LaneRun[]> {
  const ids = [...new Set(lanes.flatMap((l) => l.runs ?? []))];
  const users = [...new Set(people.filter((u): u is string => !!u))];
  if (!ids.length || !users.length) return [...lanes];
  const step = Math.max(1, Math.ceil((w.end - w.start) / 60_000 / BINS));
  const rows = await db.query<{ source: string; m: string | number; n: string | number }>(
    `select source, floor(extract(epoch from minute) / 60 / $5)::bigint * $5 as m, sum(events) as n from agent_pulse
      where user_id = any($1::text[]) and minute >= $2 and minute < $3 and source = any($4::text[]) group by 1, 2 order by 2`,
    [users, new Date(w.start), new Date(w.end), ids.map((id) => `run:${id}`), step],
  );
  return lanes.map((l) => {
    const own = new Set((l.runs ?? []).map((id) => `run:${id}`));
    const at = new Map<number, number>();
    for (const r of rows) if (own.has(r.source)) at.set(Number(r.m), (at.get(Number(r.m)) ?? 0) + Number(r.n));
    return at.size ? { ...l, busy: [...at].sort((a, b) => a[0] - b[0]), ...(step > 1 ? { step } : {}) } : l;
  });
}
