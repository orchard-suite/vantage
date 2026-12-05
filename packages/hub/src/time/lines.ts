/**
 * Where an entry's hours are charged (VAN-3095). An item's time goes to
 * its program's charge line for the day: the nearest scope that names
 * lines up the tree from the item's own scope, then from its workspace's
 * program, then from its workspace's owner. Time off an item goes to its program's
 * line, or with no program to its category's own line. Where more than one
 * line fits, the person picks one, and the pick is kept on the entry as
 * `<scope>/<line id>`; a later entry with none takes the person's last
 * pick in that scope.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { lineage } from '../scopes/repo.ts';
import { lineOn, type ChargeLine, type LineFields, type TimeSetting } from './settings.ts';
import { eventOf, keyed } from '../models/event-keys.ts';

/** Where hours land: a charge line, a category's own line, or nowhere yet. */
export interface Charge {
  /** The row's key on a timesheet. */
  readonly key: string;
  /** The scope whose line it is, or the program a category entry is against. */
  readonly scope: string | null;
  readonly line: LineFields | null;
  /** `<scope>/<id>` of a program's line. */
  readonly ref: string | null;
  /** More than one line fits and the entry names none: the person picks. */
  readonly pick?: readonly string[];
  readonly category?: string;
}

/** The scopes each scope inherits lines from, nearest first, read once per sheet. */
export class LineFinder {
  private readonly chains = new Map<string, string[]>();
  constructor(
    private readonly db: Db,
    private readonly orgId: string,
    private readonly setting: TimeSetting,
  ) {}

  /** The nearest scope above `scope`, itself first, that names charge lines. */
  async owner(scope: string | null | undefined): Promise<string | null> {
    if (!scope) return null;
    let chain = this.chains.get(scope);
    if (!chain) this.chains.set(scope, (chain = (await lineage(this.db, this.orgId, scope)).map((s) => s.id)));
    if (!chain.length) chain = [scope];
    return chain.find((id) => (this.setting['charge-lines'][id] ?? []).length > 0) ?? null;
  }

  /** The lines that fit a day, from the first of the scopes, in order, whose tree names lines. */
  async fitting(scopes: readonly string[], day: string): Promise<{ owner: string | null; lines: ChargeLine[] }> {
    let owner: string | null = null;
    for (const s of scopes) if (!owner) owner = await this.owner(s);
    return { owner, lines: owner ? (this.setting['charge-lines'][owner] ?? []).filter((l) => lineOn(l, day)) : [] };
  }

  /** Where an entry's hours go on its day. */
  async charge(e: { readonly day: string; readonly scopes?: readonly string[]; readonly program?: string; readonly category?: string; readonly line?: string }): Promise<Charge> {
    const scopes = e.category ? (e.program ? [e.program] : []) : (e.scopes ?? []);
    const scope = scopes[0] ?? null;
    const { owner, lines } = await this.fitting(scopes, e.day);
    const fields = (l: ChargeLine): LineFields => ({ project: l.project, ...(l.task ? { task: l.task } : {}), ...(l.code ? { code: l.code } : {}), ...(l['project-id'] ? { 'project-id': l['project-id'] } : {}), ...(l['service-item'] ? { 'service-item': l['service-item'] } : {}) });
    if (owner && lines.length) {
      const picked = e.line?.startsWith(`${owner}/`) ? lines.find((l) => `${owner}/${l.id}` === e.line) : undefined;
      const line = picked ?? lines[0]!;
      return { key: `${owner}/${line.id}`, scope: owner, line: fields(line), ref: `${owner}/${line.id}`, ...(!picked && lines.length > 1 ? { pick: lines.map((l) => `${owner}/${l.id}`) } : {}) };
    }
    if (e.category && !e.program) {
      const own = this.setting.categories.find((c) => c.id === e.category)?.line;
      if (own) return { key: `category:${e.category}`, scope: null, line: own, ref: null, category: e.category };
    }
    return { key: `none:${scope ?? ''}`, scope, line: null, ref: null };
  }
}

/** The person's newest pick among a scope's lines, from either log. */
export async function lastPick(db: Db, orgId: string, userId: string, owner: string): Promise<string | undefined> {
  const like = `${owner.replace(/[\\%_]/g, (c) => `\\${c}`)}/%`;
  const row = await maybe<{ line: string }>(
    db,
    `select line from (
       (select e.data ->> 'line' as line, e.at from ${keyed('$1', "'timed:' || $2::text")} k ${eventOf('k', 'e')} where e.data ->> 'line' like $3 order by k.position desc limit 1)
       union all
       (select line, at from time_log where org_id = $1 and user_id = $2 and line like $3 order by position desc limit 1)
     ) x order by at desc limit 1`,
    [orgId, userId, like],
  );
  return row?.line;
}
