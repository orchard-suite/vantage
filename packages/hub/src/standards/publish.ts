/**
 * Rebuilds every scope's standard and publishes what changed (VAN-3018).
 * Each write that can change a build calls it, in that write's
 * transaction where it has one. Scopes build parents first, so a scope's
 * edition is built on its parent's newest one. The machine gate runs on
 * every edition; with the steward gate on, a scope's own changes wait as a
 * pending edition while what comes from above publishes at once. A scope
 * whose steward resolves to nobody, and the whole estate, hold theirs that
 * way whatever the setting says, for an admin to publish (VAN-3100).
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden, HttpError } from '../http.ts';
import { actsFor } from './steward.ts';
import { stewardsOf } from '../tracking/owner.ts';
import { listScopes, type Scope } from '../scopes/repo.ts';
import { lineHomes } from '../scopes/topics.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { isDomainLine } from './access.ts';
import { assemble, byFacet, chainOf, changesOf, hashBody, ownPart, passedDown, withConflicts, withDomains, type ClashFacts, type OwnLine } from './build.ts';
import { fileChecks, type Filing } from './checks.ts';
import { exceptionRefs, inForceExceptions, pinsFor, staleRules } from './exceptions.ts';
import { machineGate, type GateFacts } from './gate.ts';
import { bindingKey, EMPTY_BODY, ESTATE, scopeKey, scopeName, type Edition, type EditionBody, type EditionState, type Manifest, type PackPin, type ScopeKey, type StandardLine } from './model.ts';
import { citingPages, clearNext, hasStandards, latestEditions, linesAmong, lockStandards, markingRecords, openConflicts, ownLines, publishPending, teamWorkspaces, workspacePairs, writeEdition } from './repo.ts';
import { standardSetting } from './setting.ts';
import { queueStalePass } from '../jobs/stale-queue.ts';
import { standardNow } from '../scopes/now.ts';

export interface Built {
  readonly scope: string;
  readonly version: number;
  readonly state: EditionState;
}

/** The whole estate as a scope: the root every scope with no parent hangs from. */
const ESTATE_SCOPE: Scope = { id: '', name: 'The whole estate', kind: ESTATE, facets: [], profile: {}, topics: {} };

const asLine = (l: OwnLine): StandardLine => ({ ...l, path: [] });

/** What comes down to a scope: from its parent, every line; with rules_from elsewhere, only the domain lines and the estate's own from the parent, and the house lines and packs from the scope it names (VAN-3092). */
export function linesDown(parent: ScopeKey, rules: ScopeKey, effective: ReadonlyMap<ScopeKey, EditionBody>): { lines: StandardLine[]; packs: PackPin[] } {
  const fromParent = passedDown(parent, effective.get(parent) ?? EMPTY_BODY);
  if (rules === parent) return fromParent;
  const fromRules = passedDown(rules, effective.get(rules) ?? EMPTY_BODY);
  const house = (l: StandardLine): boolean => !isDomainLine(l) && l.from !== '';
  return { lines: [...fromParent.lines.filter((l) => !house(l)), ...fromRules.lines.filter(house)], packs: fromRules.packs };
}

/** Whether the edition that waits is this one already, so writing it again would change nothing. */
function waits(edition: Edition | undefined, wanted: Pick<Edition, 'state' | 'version' | 'hash' | 'manifest' | 'problems'>): boolean {
  if (!edition) return false;
  return edition.state === wanted.state && edition.version === wanted.version && edition.hash === wanted.hash && Bun.deepEquals(edition.manifest, wanted.manifest) && Bun.deepEquals(edition.problems, wanted.problems);
}

/** Each scope after its parent and the scope it takes house lines from, so both editions are built first. */
export function buildOrder(tree: readonly Scope[]): Scope[] {
  const byId = new Map(tree.map((s) => [s.id, s]));
  const out: Scope[] = [];
  const done = new Set<string>();
  const visiting = new Set<string>();
  const visit = (s: Scope): void => {
    if (done.has(s.id) || visiting.has(s.id)) return;
    visiting.add(s.id);
    for (const dep of [s.parent, s.rulesFrom]) if (dep !== undefined && byId.has(dep)) visit(byId.get(dep)!);
    visiting.delete(s.id);
    done.add(s.id);
    out.push(s);
  };
  for (const s of tree) visit(s);
  return out;
}

/** Rebuilds the organization's standards inside `tx` and answers each edition it wrote. */
export async function rebuildStandards(ctx: Pick<AppContext, 'log'>, tx: Db, orgId: string, by: string): Promise<Built[]> {
  if (!(await hasStandards(tx, orgId))) return [];
  await lockStandards(tx, orgId);
  const setting = await standardSetting(tx, orgId);
  const tree = await listScopes(tx, orgId, (await scopeSetting(tx, orgId)).source);
  const held = await heldScopes(tx, orgId, tree, setting.steward_gate);
  const byId = new Map(tree.map((s) => [s.id, s]));
  const own = await ownLines(tx, orgId);
  const { published, next } = await latestEditions(tx, orgId);
  const facts: GateFacts = { setting, records: new Set(own.map((l) => l.record)), team: await teamWorkspaces(tx, orgId) };

  const current = new Map<ScopeKey, { lines: StandardLine[]; packs: PackPin[] }>();
  const part = (m: typeof current, key: ScopeKey) => m.get(key) ?? { lines: [], packs: [] };
  // A line on a topic its workspace holds belongs to each scope that handed it the topic (VAN-3075).
  const place = (key: ScopeKey, l: StandardLine): void => {
    const p = part(current, key);
    current.set(key, { ...p, lines: [...p.lines, l] });
  };
  for (const l of own) {
    const ownKey = byId.has(l.from) ? l.from : '';
    const { homes, own: stays } = lineHomes(l.position.topic, { slug: l.workspace, scope: ownKey === '' ? null : ownKey }, tree);
    for (const h of homes) place(h.scope, asLine({ ...l, from: h.scope, topic: h.topic }));
    if (stays) place(ownKey, asLine({ ...l, from: ownKey }));
  }
  for (const [name, packs] of Object.entries(setting.packs)) {
    const key = scopeKey(name);
    if (key !== '' && !byId.has(key)) continue;
    current.set(key, { ...part(current, key), packs: packs.map((x) => ({ ...x, from: key })) });
  }
  // What each scope holds in force of its own: where the gate holds it, what was last published.
  const inForce = new Map([...current].filter(([key]) => !held.has(key)));
  for (const [key, e] of published) if (held.has(key)) inForce.set(key, ownPart(key, e.body));
  const ownInForce = new Map([...inForce].map(([key, p]) => [key, p.lines]));

  const refs = new Map<string, string>();
  for (const l of own) refs.set(l.record, l.ref);
  for (const e of published.values()) for (const l of e.body.lines) if (!refs.has(l.record)) refs.set(l.record, l.ref);
  const pages = await citingPages(tx, orgId, refs);
  // A lines conflict names exactly two lines (VAN-3019).
  const open = (await openConflicts(tx, orgId)).map((c) => ({ number: c.number, scope: c.scope, lines: [c.lines[0]!, c.lines[1]!] as [string, string] }));
  const clash: ClashFacts = { clash: setting.clash, ranked: setting.ranked, bindings: setting.bindings, chainOf: (k) => chainOf(k, byId) };
  const marking = setting.checks ? await markingRecords(tx, orgId) : [];
  const granted = await inForceExceptions(tx, orgId);
  const grantedRefs = await exceptionRefs(tx, orgId, granted);
  const excepting = (key: ScopeKey, b: EditionBody): EditionBody => ({ ...b, exceptions: pinsFor(key, b.lines, granted, grantedRefs, byId) });
  const filings: Filing[] = [];

  const effective = new Map<ScopeKey, EditionBody>();
  const versions = new Map([...published].map(([key, e]) => [key, e.version]));
  const out: Built[] = [];
  for (const scope of [ESTATE_SCOPE, ...buildOrder(tree)]) {
    const key = scope.id;
    const parent = key === '' ? undefined : scope.parent !== undefined && byId.has(scope.parent) ? scope.parent : '';
    // House lines come from rules_from where the scope names one; domain lines and the estate's own come down the parent (VAN-3092).
    const rules = key === '' ? undefined : scope.rulesFrom !== undefined && byId.has(scope.rulesFrom) ? scope.rulesFrom : parent;
    const ancestors = new Set<ScopeKey>();
    for (const start of [parent, rules])
      for (let at = start; at !== undefined; at = at === '' ? undefined : (byId.get(at)?.parent ?? '')) {
        if (ancestors.has(at)) break;
        ancestors.add(at);
      }
    const down = parent === undefined ? { lines: [], packs: [] } : linesDown(parent, rules!, effective);
    const facet = byFacet(scope, ancestors, ownInForce);
    const body = (mine: { lines: readonly StandardLine[]; packs: readonly PackPin[] }): EditionBody => withDomains(excepting(key, withConflicts(assemble({ own: mine.lines, down: down.lines, facet, packs: [...mine.packs, ...down.packs], pages }), key, ancestors, open, clash)), byId);
    const holds = held.has(key);
    const kept = body(part(inForce, key));
    const wanted = holds ? body(part(current, key)) : kept;
    const last = published.get(key);
    const manifest: Manifest = {
      scope: scopeName(key),
      name: scope.name,
      kind: scope.kind,
      ...(scope.steward ? { steward: scope.steward } : {}),
      builds_on: [...new Set([...(parent !== undefined ? [parent] : []), ...(rules !== undefined && rules !== parent ? [rules] : []), ...facet.map((l) => l.path[0]!)])].filter((k) => versions.has(k)).map((k) => ({ scope: scopeName(k), version: versions.get(k)! })),
    };
    const write = async (state: EditionState, b: EditionBody, base: EditionBody, version: number, problems: readonly string[]): Promise<void> => {
      if (state !== 'published' && waits(next.get(key), { state, version, hash: await hashBody(b), manifest, problems })) return;
      await writeEdition(tx, orgId, { scope: key, version, state, hash: await hashBody(b), body: b, manifest, changes: changesOf(base, b), problems, by });
      out.push({ scope: scopeName(key), version, state });
    };
    let base = last?.body ?? EMPTY_BODY;
    let version = last?.version ?? 0;
    let refused = false;
    const keptHash = await hashBody(kept);
    if (keptHash !== (last?.hash ?? (await hashBody(EMPTY_BODY)))) {
      const problems = machineGate(kept, facts);
      if (problems.length) {
        await write('refused', kept, base, version + 1, problems);
        refused = true;
      } else {
        await write('published', kept, base, version + 1, []);
        if (setting.checks) filings.push(...checksFor(key, version + 1, base, kept, marking), ...staleFor(key, version + 1, base, kept, byId));
        base = kept;
        version += 1;
        versions.set(key, version);
      }
    }
    effective.set(key, base);
    if (refused) continue;
    if (holds && (await hashBody(wanted)) !== keptHash) {
      const problems = machineGate(wanted, facts);
      await write(problems.length ? 'refused' : 'pending', wanted, base, version + 1, problems);
    } else if (next.has(key)) await clearNext(tx, orgId, key);
  }
  // A workspace that serves a program is bound by its owner's edition and the program's own lines, never its ancestors' (VAN-3017).
  const empty = await hashBody(EMPTY_BODY);
  for (const pair of await workspacePairs(tx, orgId)) {
    const owner = byId.has(pair.owner) ? pair.owner : '';
    const program = byId.get(pair.program);
    if (!program || program.id === owner) continue;
    const key = bindingKey(owner, program.id);
    const o = effective.get(owner) ?? EMPTY_BODY;
    const g = effective.get(program.id) ?? EMPTY_BODY;
    const down = o.lines.map((l) => ({ ...l, path: [owner, ...l.path] }));
    const through = g.lines.filter((l) => !l.path.length || l.facet !== undefined).map((l) => ({ ...l, path: [program.id, ...l.path], program: program.id }));
    const packs = [...o.packs, ...g.packs.filter((x) => x.from === program.id)];
    const body = withDomains(excepting(key, withConflicts(assemble({ own: [], down, facet: through, packs, pages }), key, new Set(chainOf(owner, byId)), open, clash)), byId);
    const last = published.get(key);
    const hash = await hashBody(body);
    if (hash === (last?.hash ?? empty)) {
      if (next.has(key)) await clearNext(tx, orgId, key);
      continue;
    }
    const manifest: Manifest = {
      scope: scopeName(key),
      name: `${(byId.get(owner) ?? ESTATE_SCOPE).name}, serving ${program.name}`,
      kind: 'workspace',
      builds_on: [owner, program.id].filter((k) => versions.has(k)).map((k) => ({ scope: scopeName(k), version: versions.get(k)! })),
    };
    const problems = machineGate(body, facts);
    const version = (last?.version ?? 0) + 1;
    const state: EditionState = problems.length ? 'refused' : 'published';
    if (state === 'refused' && waits(next.get(key), { state, version, hash, manifest, problems })) continue;
    await writeEdition(tx, orgId, { scope: key, version, state, hash, body, manifest, changes: changesOf(last?.body ?? EMPTY_BODY, body), problems, by });
    out.push({ scope: scopeName(key), version, state });
    if (state === 'published' && setting.checks) filings.push(...checksFor(key, version, last?.body ?? EMPTY_BODY, body, marking), ...staleFor(key, version, last?.body ?? EMPTY_BODY, body, byId));
  }
  if (out.length) ctx.log.info('standards.built', { orgId, editions: out.map((e) => `${e.scope}@${e.version} ${e.state}`) });
  // A published edition can move a line approved work rests on (VAN-3111).
  if (out.some((e) => e.state === 'published')) await queueStalePass(tx, orgId);
  const filed = await fileChecks(tx, orgId, setting.checks, filings);
  if (filed.length) ctx.log.info('standards.checks_filed', { orgId, items: filed });
  return out;
}

/**
 * What a newly published edition asks agents to check (VAN-3019): each
 * record of the scope whose map marks a line the edition changed or took
 * out, and each line newly accepted in the scope itself.
 */
function checksFor(key: ScopeKey, version: number, last: EditionBody, next: EditionBody, marking: Awaited<ReturnType<typeof markingRecords>>): Filing[] {
  const edition = `${scopeName(key)}@${version}`;
  const out: Filing[] = [];
  const recordOf = (ref: string): string | undefined => (next.lines.find((l) => l.ref === ref) ?? last.lines.find((l) => l.ref === ref))?.record;
  for (const c of changesOf(last, next)) {
    if (c.what !== 'line') continue;
    const line = recordOf(c.ref);
    if (!line) continue;
    if (c.change === 'added') {
      const l = next.lines.find((x) => x.record === line)!;
      if (l.from !== key || l.path.length) continue;
      out.push({ subject: `line:${line}`, cause: edition, title: `Check ${c.ref} still fits the other rules`, body: `${c.ref} sets a new line in standard/${edition}: ${c.line}\n\nRead the standards of the scopes it reaches, and of the scopes that carry its facets. Close this when it holds beside every line there, or flag a conflict at conflicts with the two lines and the scope.`, records: [line] });
      continue;
    }
    for (const m of marking) {
      if (!m.inherits.some((i) => i.line === line && i.scope === key)) continue;
      out.push({ subject: `recheck:${m.id}:${line}`, cause: edition, title: `Check ${m.ref} still fits ${c.ref}, which was ${c.change}`, body: `${m.ref} marks ${c.ref} in its inherits, and standard/${edition} ${c.change === 'removed' ? 'no longer carries it' : `changed it: ${c.line}`}.\n\nRead ${m.ref} and the edition. Update its inherits to name standard/${edition}, change the record if it no longer holds, or flag a conflict at conflicts.`, records: [m.id, line] });
    }
  }
  return out;
}

/** The scopes whose own changes wait to be published: every one with the steward gate on, else each whose steward resolves to nobody, and the estate. */
async function heldScopes(db: Db, orgId: string, tree: readonly Scope[], gate: boolean): Promise<Set<ScopeKey>> {
  if (gate) return new Set<ScopeKey>(['', ...tree.map((s) => s.id)]);
  const out = new Set<ScopeKey>(['']);
  const stewards = await stewardsOf(db, orgId, tree.map((s) => s.id));
  for (const s of tree) if (!stewards.get(s.id)) out.add(s.id);
  return out;
}

/**
 * What a newly published edition asks a line's steward to set right
 * (VAN-3020): an exception in force that names a rule its line's
 * checked_by stopped listing. The exception keeps the name and bends that
 * rule nowhere; the steward narrows it, or asks for a new one.
 */
function staleFor(key: ScopeKey, version: number, last: EditionBody, next: EditionBody, byId: ReadonlyMap<string, Scope>): Filing[] {
  const edition = `${scopeName(key)}@${version}`;
  const out: Filing[] = [];
  for (const x of next.exceptions) {
    const line = next.lines.find((l) => l.record === x.line_record);
    const stale = line ? staleRules(x.rules ?? [], line.position.checked_by) : [];
    if (!line || !stale.length) continue;
    const before = last.lines.find((l) => l.record === x.line_record);
    const was = last.exceptions.some((e) => e.exception === x.exception) && before ? staleRules(x.rules ?? [], before.position.checked_by) : [];
    if (was.length === stale.length) continue;
    const from = byId.get(line.from);
    const steward = (line.topic !== undefined ? from?.topics[line.topic]?.steward : undefined) ?? from?.steward;
    out.push({ subject: `exception-rules:${x.exception}`, cause: edition, title: `Set exceptions/${x.exception} right: ${line.ref} is no longer checked by ${stale.join(', ')}`, body: `exceptions/${x.exception} bends ${line.ref} on ${x.rules!.join(', ')}, and standard/${edition} lists ${line.position.checked_by.length ? line.position.checked_by.join(', ') : 'no rule'} in its checked_by. It bends ${stale.join(', ')} nowhere now.\n\nRead exceptions/${x.exception}. Revoke it and ask for one on the rules that check the line now, or set its line's checked_by back.`, records: [line.record], ...(steward ? { stewards: [steward] } : {}) });
  }
  return out;
}

/**
 * Rebuilds when a write touched a line: a record that is one or was one,
 * or a page that cites one before or after. Any other write leaves every
 * standard as it stands, so it reads none of them.
 */
export async function rebuildFor(ctx: Pick<AppContext, 'log'>, tx: Db, orgId: string, by: string, records: readonly string[]): Promise<Built[]> {
  if (!(await linesAmong(tx, orgId, records))) return [];
  return rebuildStandards(ctx, tx, orgId, by);
}

/** Rebuilds in a transaction of its own, for a write that has none. */
export async function rebuildNow(ctx: Pick<AppContext, 'log' | 'db'>, orgId: string, by: string): Promise<Built[]> {
  return ctx.db.transaction((tx) => rebuildStandards(ctx, tx, orgId, by));
}

/** A scope's steward, or an admin, publishes the edition that waits for them; the scopes below build on it at once. */
export async function publishEdition(ctx: AppContext, p: Principal, asked: string, who: string): Promise<string> {
  const name = await standardNow(ctx.db, p.orgId, asked);
  const key = scopeKey(name);
  const tree = await listScopes(ctx.db, p.orgId, (await scopeSetting(ctx.db, p.orgId)).source);
  const scope = key === '' ? ESTATE_SCOPE : tree.find((s) => s.id === key);
  if (!scope) throw new HttpError(404, `no scope ${name}; vantage_outline scopes lists them`);
  if (!(await actsFor(ctx.db, p, scope.steward))) throw forbidden(`only the steward of ${name}${scope.steward ? ` (${scope.steward})` : ''} or an admin publishes its edition`);
  const { version, built } = await ctx.db.transaction(async (tx) => {
    await lockStandards(tx, p.orgId);
    const version = await publishPending(tx, p.orgId, key, who);
    if (version === undefined) throw badRequest(`no edition of ${name} waits for its steward; vantage_outline standard/${name} says where it stands`);
    await queueStalePass(tx, p.orgId);
    return { version, built: await rebuildStandards(ctx, tx, p.orgId, who) };
  });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who, what: 'standard.publish', surface: p.surface, target: `standard:${name}`, details: { version, built: built.map((b) => `${b.scope}@${b.version} ${b.state}`) } });
  const below = built.filter((b) => b.state === 'published');
  return `published standard/${name} edition ${version}${below.length ? `; built on it: ${below.map((b) => `${b.scope} edition ${b.version}`).join(', ')}` : ''}`;
}
