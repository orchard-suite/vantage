/**
 * Which tools each person holds and how much each was used, for the
 * Control room's grid (VAN-5048). The Toolshed says who is given what; the
 * hub says which of its own apps Sprout opens for whom, and takes out what
 * an admin holds back there. Uses come from Sprout's own counts and from
 * what each person's computers sent Tally. A use nobody counted is not
 * known, and never said to be none.
 */
import type { AppContext } from '../../context.ts';
import { dayOf } from '../../day.ts';
import { switches } from '../../live/switches.ts';
import { USE_DAYS, usesRead } from '../../money/uses.ts';
import { mailOf, people, teams, type HeldPerson } from '../../shared/facts.ts';
import type { SproutConfig } from '../../sprout/settings.ts';
import { HUB_APP, WEB_APP } from '../../sprout/watch/act-name.ts';
import { agentTemplates, bySwitch } from '../../templates/store.ts';
import { everybodyHolds, type HoldingsRead } from '../../toolshed/holdings.ts';
import { dayFrom, peopleUse, type PersonUse } from '../sprout-console/facts.ts';

export type Uses = readonly [number | null, number];

export interface Held {
  readonly shed: HoldingsRead;
  /** The address the Toolshed knows each person by, by the person's id. */
  readonly as: ReadonlyMap<string, string>;
  /** Why the counts of people's own computers could not be read. */
  readonly computers?: string;
  /** Each person's tools, by the person's id. */
  readonly people: ReadonlyMap<string, ReadonlyMap<string, Uses>>;
  /** Where each tool runs. */
  readonly on: ReadonlyMap<string, { readonly sprout: boolean; readonly computer: boolean }>;
  /** The day each person's computers last sent a use, by the person's id. */
  readonly seen: ReadonlyMap<string, string>;
  readonly sprout: readonly PersonUse[];
  /** The tools the hub turns on by itself, at Admin, Tools, and nothing hands out. */
  readonly own: readonly string[];
}

const SHARED = 0.6;
const TEAM = 3;

/** Tools at least six in ten of a department or a team hold, and this person does not, where it is three or more. */
export function gapsOf(team: readonly { readonly id: string; readonly tools: ReadonlySet<string> }[]): ReadonlyMap<string, readonly string[]> {
  if (team.length < TEAM) return new Map();
  const n = new Map<string, number>();
  for (const p of team) for (const t of p.tools) n.set(t, (n.get(t) ?? 0) + 1);
  const most = [...n].filter(([, k]) => k / team.length >= SHARED).map(([t]) => t);
  return new Map(team.map((p) => [p.id, most.filter((t) => !p.tools.has(t))]));
}

export async function heldBy(ctx: AppContext, orgId: string, s: SproutConfig, seesUse: boolean): Promise<Held> {
  const db = ctx.dbRead;
  const today = dayOf();
  const folk = await people(db, orgId);
  const all = folk.everyone;
  const mail = mailOf(folk);
  const [{ shed, as }, told, sprout, groups, templates, sw, counts] = await Promise.all([
    everybodyHolds(ctx, orgId, folk),
    seesUse ? usesRead(ctx) : undefined,
    peopleUse(db, orgId, s, today),
    teams(db, orgId),
    agentTemplates(db, orgId),
    switches(db, orgId),
    db.query<{ person: string; app: string; n: number; fails: number }>("select user_id as person, key as app, sum(n)::int as n, sum(total)::int as fails from sprout_person_counts where org_id = $1 and what = 'app' and day > $2::date group by 1, 2", [orgId, dayFrom(today, -USE_DAYS)]),
  ]);
  const own = [HUB_APP, ...(s.web.on ? [WEB_APP] : []), ...templates.filter((t) => t.offered && bySwitch(t) && sw.some((x) => x.template === t.name && x.on)).map((t) => t.name)].map((x) => x.toLowerCase());
  const has = new Map(sprout.filter((u) => u.has).map((u) => [u.id, u]));
  const used = new Map<string, Map<string, { n: number; fails: number }>>();
  for (const c of counts) used.set(c.person, (used.get(c.person) ?? new Map<string, { n: number; fails: number }>()).set(c.app.toLowerCase(), { n: c.n, fails: c.fails }));
  const rules = new Map(Object.entries(s.apps).map(([id, r]) => [id.toLowerCase(), r]));
  /** An admin lets this person's Sprout reach the app. */
  const allowed = (id: string, u: HeldPerson): boolean => {
    const r = rules.get(id);
    if (!r) return true;
    if (!r.on) return false;
    return !r.for.length || r.for.some((m) => (m.kind === 'user' ? m.id === u.id : m.kind === 'team' ? (groups.ofPerson.get(u.id) ?? []).includes(m.id) : m.id === has.get(u.id)?.wave));
  };
  const on = new Map<string, { sprout: boolean; computer: boolean }>();
  const out = new Map<string, Map<string, Uses>>();
  const last = new Map<string, string>();
  const read = shed.state === 'read';
  const mine = told?.state === 'read' ? told.value : undefined;
  for (const u of all) {
    const there = (mail.get(u.id) ?? []).flatMap((a) => mine?.get(a) ?? []);
    const day = there.flatMap((c) => c.last ?? []).sort().at(-1);
    if (day) last.set(u.id, day);
    const given = read ? shed.holds.people.get(as.get(u.id) ?? '') : undefined;
    const tools = new Map<string, { sprout: boolean; computer: boolean }>();
    for (const [id, w] of given?.tools ?? []) if (!u.disabled || given!.named.has(id)) tools.set(id, { sprout: w.sprout && allowed(id, u), computer: w.computer });
    if (!u.disabled && has.has(u.id)) for (const id of own) if (allowed(id, u)) tools.set(id, { sprout: true, computer: tools.get(id)?.computer ?? false });
    // Nobody could say what they hold, so what they used is what is known of it.
    if (!read && !u.disabled) for (const id of used.get(u.id)?.keys() ?? []) if (!tools.has(id)) tools.set(id, { sprout: true, computer: false });
    const kept = new Map<string, Uses>();
    for (const [id, w] of tools) {
      if (!w.sprout && !w.computer) continue;
      const seen = on.get(id) ?? { sprout: false, computer: false };
      on.set(id, { sprout: seen.sprout || w.sprout, computer: seen.computer || w.computer });
      const c = used.get(u.id)?.get(id) ?? { n: 0, fails: 0 };
      const n = c.n + there.reduce((t, x) => t + (x.tools.get(id) ?? 0), 0);
      // A tool their computer holds was used an unknown number of times where that computer told nothing.
      kept.set(id, seesUse ? [n || !w.computer || there.length ? n : null, c.fails] : [null, 0]);
    }
    if (kept.size) out.set(u.id, kept);
  }
  return { shed, as, ...(told?.state === 'failed' ? { computers: told.error } : {}), people: out, on, seen: last, sprout, own };
}
