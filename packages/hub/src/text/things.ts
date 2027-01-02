/**
 * Resolves an address to the thing it names and hands back its text form,
 * as the caller may see it. The verbs, the REST text routes, and the
 * working copy all read through here, so every door answers the same text.
 */
import { goalsAddress, goalsPlaceText } from './goals-place-text.ts';
import { asReadThrough, workspaceForDocument } from '../bundles/door.ts';
import { narrowPage, narrowYaml, shownPages } from '../access/narrow.ts';
import { readerNarrowing } from '../access/narrowing.ts';
import { shownDocument } from '../access/narrowing.ts';
import { timeThing } from '../time/settings.ts';
import { timesheetLink, timesheetThing } from '../time/text.ts';
import { glossaryThing } from '../glossary/text.ts';
import { pageTemplateThing } from '../documents/page-template-text.ts';
import { sproutThing } from '../sprout/text.ts';
import { fileThing } from '../files/files.ts';
import { personThing } from '../people/text.ts';
import { yourDayThing } from '../day/text.ts';
import { STALE, staleOf } from './stale.ts';
import { pageState, pageStateText } from '../pages/read.ts';
import { readingThing } from '../pages/reading.ts';
import { breaksThing, staleThing, whyThing } from '../graph/say.ts';
import { mineAt } from './mine-text.ts';
import type { AppContext } from '../context.ts';
import { guideDoor, type Principal, type Role } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { headVersion, type DocumentRow, type VersionRow } from '../documents/repo.ts';
import { documentFollowing } from '../identity/documents.ts';
import { readPage } from '../documents/pages.ts';
import { keptRecord, readDecision, requireDecision, veiled } from '../decisions/read.ts';
import { revisionsOf, type RevisionRow } from '../decisions/repo.ts';
import type { Decision } from '../decisions/types.ts';
import { helpFor } from '../guide/own-text.ts';
import { coveredFeatures, shippedCovered } from '../guide/coverage.ts';
import { guideFor } from '../guide/of.ts';
import { guideCoverage } from '../guide/owed.ts';
import { placeNow } from '../guide/book.ts';
import { shippedGuide } from '../guide/shipped.ts';
import { HttpError, badRequest } from '../http.ts';
import { HUB_VERSION } from '../version.ts';
import { guideText, schemaText } from '@vantage/mcp';
import { isDefault, writingSetting } from '../writing/settings.ts';
import { guideWith } from '../writing/topic.ts';
import { MINE, thingAddress, type Address } from './address.ts';
import { PERSONAL, workspaceAt } from './workspace-at.ts';
import { recordText } from './record-text.ts';
import { itemThing, placeAddress } from './items.ts';
import { documentLink, pageLink, recordLink, titledLink } from './links.ts';
import { scopesState, scopesText, scopesVersion } from '../scopes/text.ts';
import { settingsThing, standardThing } from '../standards/text.ts';
import { policiesThing } from '../decisions/policy-text.ts';
import { steeringThing } from '../steering/text.ts';
import { grantsThing } from '../analytics/grants.ts';
import { governanceThing } from '../governance/text.ts';
import { favoritesThing } from '../favorites/text.ts';
import { playbookThing } from '../service-desk/playbook/text.ts';
import { loadBudgetsThing, loadThing } from '../load/text.ts';
import { hubSettingsThing } from '../hub-settings-text.ts';
import { hubUnder } from '../web/admin-pane/reads-text.ts';
import { hubThing } from '../web/hub-text.ts';
import { consoleThing } from '../web/sprout-console/text.ts';
import { wakesThing } from '../tracking/wakes-text.ts';
import { frictionThing } from '../friction/text.ts';
import { featuresThing, featureThing } from '../catalog/feature-text.ts';
import { catalogThingText } from '../catalog/thing-items.ts';
import { pointsText, pointThing } from '../friction/point-text.ts';
import { frictionRoomOf } from '../web/friction-room-data.ts';
import { frictionRoomText } from '../web/friction-room-text.ts';
import { can } from '../roles.ts';
import { conflictsThing, conflictThing } from '../standards/conflicts.ts';
import { exceptionsThing } from '../standards/exception-text.ts';
import { readException } from '../standards/exception-write.ts';
import { scopeThing } from '../scopes/profile.ts';
import { readStanding, standingsOutline } from '../tracking/standing-text.ts';
import { readRoutine, routinesOutline } from '../tracking/routine-text.ts';
import { ROUTINES } from '../tracking/routine.ts';
import { INSTALLS } from '../jobs/install.ts';
import { jobMeasures, measuresText } from '../jobs/measures.ts';
import { doorText } from '../tracking/request-answers.ts';
import { shippedJob, shippedJobsOutline, shippedJobText } from '../jobs/shipped.ts';
import { installsOutline, readInstall } from '../jobs/install-text.ts';
import { BUDGETS, readBudgets } from '../tracking/budget-text.ts';
import { sha256 } from '../crypto.ts';
import { statusThing } from '../status/write.ts';
import { programThing } from '../program/thing.ts';
import { runsLink, runsThing } from '../tracking/runs-text.ts';
import { analyticsLink, analyticsThing } from '../analytics/text.ts';
import { utilizationThing } from '../time/utilization-text.ts';
import { askText, queriesText, savedThing } from './query-text.ts';
import { dayThing } from '../journal/text.ts';
import { dashboardThing, dashboardsText } from '../dashboards/text.ts';
import { showcasesText } from '../tracking/showcases.ts';

/** One thing's text as it stands, and the version to send back with a change to it. */
export interface TextThing {
  /** The address as the hub writes it, without a part. */
  readonly address: string;
  readonly version: string;
  readonly text: string;
  readonly kind: 'yaml' | 'markdown' | 'json';
  /** The thing's page in the hub; the guide, the schema, the scope tree, and the standards have none. */
  readonly link?: string;
  /** An item or a record as a person is told of it, `[KEY (Title)](url)` (VAN-0005): a read and a find name it so, outside its text. */
  readonly name?: string;
}

export interface DocumentAt {
  readonly ws: AccessibleWorkspace;
  readonly doc: DocumentRow;
  readonly head: VersionRow | undefined;
}

/** The document an address names, or undefined when the workspace has none by that slug. */
export async function documentAt(ctx: AppContext, p: Principal, a: { workspace: string; document: string }, role: Role): Promise<DocumentAt | undefined> {
  // A bundle reader comes in through the bundle door, to read only, at the last passed version (VAN-3049).
  const ws = a.workspace === PERSONAL ? await workspaceAt(ctx, p, a.workspace, role) : await workspaceForDocument(ctx.db, p, a.workspace, role);
  const shown = ws.disabled_at ? undefined : await shownDocument(ctx.db, p, ws.id, a.document);
  const doc = shown ? await asReadThrough(ctx.db, ws, shown) : undefined;
  return doc ? { ws, doc, head: await headVersion(ctx.db, doc) } : undefined;
}

export async function requireDocumentAt(ctx: AppContext, p: Principal, a: { workspace: string; document: string }, role: Role): Promise<DocumentAt & { head: VersionRow }> {
  // Every address a document ever had finds it where it is now, and the answer names that place (VAN-3045).
  const here = a.workspace === PERSONAL ? await workspaceAt(ctx, p, a.workspace, role) : await workspaceForDocument(ctx.db, p, a.workspace, role);
  const { workspace: ws, document: doc } = await documentFollowing(ctx.db, p, here, a.document, role).catch((err: unknown) => {
    throw err instanceof HttpError && err.status === 404 ? new HttpError(404, `no document ${a.workspace}/${a.document}; vantage_outline ${a.workspace} lists the documents there`) : err;
  });
  const at = { ws, doc, head: await headVersion(ctx.db, doc) };
  if (!at.head) throw new HttpError(404, `${a.workspace}/${a.document} has no saved version yet`);
  return { ...at, head: at.head };
}

export const pagePaths = (v: Pick<VersionRow, 'attachments'>): string[] => v.attachments.filter((x) => /\.md$/i.test(x.path)).map((x) => x.path);

export interface RecordAt {
  readonly decision: Decision;
  readonly version: string;
  readonly revisions: readonly RevisionRow[];
}

export async function recordAt(ctx: AppContext, p: Principal, ref: string, role: Role = 'viewer'): Promise<RecordAt> {
  const { row } = await requireDecision(ctx, p, ref, role);
  const decision = await readDecision(ctx, p, ref);
  const kept = await revisionsOf(ctx.db, row.id);
  // A revision's snapshot shows what its person said only to its deciders (VAN-0030).
  const shown = await veiled(ctx.db, p, kept.map((r) => keptRecord(r.snapshot)));
  const revisions = kept.map((r, i) => ({ ...r, snapshot: shown[i] as unknown as RevisionRow['snapshot'] }));
  return { decision, version: revisions[0]?.id ?? 'none', revisions };
}

/** The whole text of the thing an address names. A workspace, a registry, and the root have an outline and no text. */
/** A read of an address whose answer is an outline, not lines of its own: a kind, a workspace, a registry. */
export class NoOwnText extends HttpError {
  constructor(message: string) {
    super(400, message);
  }
}

export async function readThing(ctx: AppContext, p: Principal, given: Address): Promise<TextThing> {
  const a = await placeAddress(ctx, p, given);
  switch (a.kind) {
    case 'item':
      return itemThing(ctx, p, a.key);
    case 'guide': {
      // The writing topic is the organization's own (VAN-3150); its version moves when they change it.
      const w = await writingSetting(ctx.dbRead, p.orgId);
      const door = guideDoor(p);
      const text = guideWith(guideText(door), w);
      // Each door reads its own text, so its version names the door.
      const version = `${HUB_VERSION}${door === 'bridge' ? '+bridge' : ''}`;
      return { address: 'guide', version: isDefault(w) ? version : `${version}+${(await sha256(text)).slice(0, 12)}`, text, kind: 'markdown' };
    }
    case 'help':
      if (a.page === STALE) return { address: `help/${STALE}`, version: String(Date.now()), text: await guideCoverage(ctx, p, undefined, shippedGuide(), shippedCovered()), kind: 'markdown' };
      // A part that moved to another page is read there.
      return { ...(await helpFor(ctx, p, a.part ? placeNow(shippedGuide(), `${a.page}#${a.part}`).page : a.page)), kind: 'markdown' };
    case 'schema':
      return { address: 'schema', version: HUB_VERSION, text: schemaText(), kind: 'json' };
    case 'scopes': {
      const text = scopesText(await scopesState(ctx, p));
      return { address: 'scopes', version: await scopesVersion(text), text, kind: 'yaml' };
    }
    case 'scope':
      return { ...(await scopeThing(ctx, p, a.id)), kind: 'markdown' };
    case 'standards':
      return { ...(await settingsThing(ctx, p)), kind: 'yaml' };
    case 'policies':
      return { ...(await policiesThing(ctx, p)), kind: 'yaml' };
    case 'steering':
      return { ...(await steeringThing(ctx, p)), kind: 'yaml' };
    case 'analytics-grants':
      return { ...(await grantsThing(ctx, p)), kind: 'yaml' };
    case 'governance':
      return { ...(await governanceThing(ctx, p)), kind: 'markdown' };
    case 'favorites':
      return { ...(await favoritesThing(ctx, p)), kind: 'yaml' };
    case 'standard':
      return { ...(await standardThing(ctx, p, a.scope)), kind: 'markdown' };
    case 'conflicts':
      return { ...(await conflictsThing(ctx, p)), kind: 'markdown' };
    case 'conflict':
      return { ...(await conflictThing(ctx, p, a.number)), kind: 'markdown' };
    case 'exceptions':
      return { ...(await exceptionsThing(ctx, p)), kind: 'markdown' };
    case 'exception':
      return { ...(await readException(ctx, p, a.number)), kind: 'markdown' };
    case 'showcases':
      return { address: a.workspace ? `showcases/${a.workspace}` : 'showcases', version: String(Date.now()), text: await showcasesText(ctx, p, a.workspace), kind: 'markdown' };
    case 'delegations':
      return { address: 'delegations', version: String(Date.now()), text: (await standingsOutline(ctx, p)).join('\n'), kind: 'markdown' };
    case 'delegation': {
      const { text, standing } = await readStanding(ctx, p, a.number);
      return { address: `delegations/${a.number}`, version: String(standing.position), text, kind: 'markdown' };
    }
    case 'jobs': {
      if (!a.name) return { address: 'jobs', version: HUB_VERSION, text: shippedJobsOutline(), kind: 'markdown' };
      const job = shippedJob(a.name);
      if (!job) throw new HttpError(404, `Vantage ships no job ${a.name}; read jobs for the list`);
      const here = can(p, 'jobs', 'read') ? (await jobMeasures(ctx, p.orgId, job.name))[0] : undefined;
      return { address: `jobs/${job.name}`, version: `${job.version}.${job.rubric.version}`, text: [shippedJobText(job), ...(here ? ['', measuresText(here)] : [])].join('\n'), kind: 'markdown' };
    }
    case 'installs':
      return { address: INSTALLS, version: String(Date.now()), text: (await installsOutline(ctx, p)).join('\n'), kind: 'markdown' };
    case 'install': {
      const { text, position } = await readInstall(ctx, p, a.id);
      return { address: `${INSTALLS}/${a.id}`, version: `${position}.${(await sha256(text)).slice(0, 8)}`, text, kind: 'markdown' };
    }
    case 'routines':
      return { address: ROUTINES, version: String(Date.now()), text: (await routinesOutline(ctx, p)).join('\n'), kind: 'markdown' };
    case 'routine': {
      const { text, routine } = await readRoutine(ctx, p, a.number);
      return { address: `${ROUTINES}/${a.number}`, version: `${routine.position}.${(await sha256(text)).slice(0, 8)}`, text, kind: 'markdown' };
    }
    case 'budgets': {
      const text = await readBudgets(ctx, p);
      return { address: BUDGETS, version: (await sha256(text)).slice(0, 16), text, kind: 'markdown' };
    }
    case 'status':
      return { ...(await statusThing(ctx, p, a.at)), kind: 'markdown' };
    case 'program':
      return { ...(await programThing(ctx, p, a.scope)), kind: 'markdown' };
    case 'runs':
      return { address: `runs/${a.id}`, version: String(Date.now()), text: await runsThing(ctx, p, a.id, a.part), kind: 'markdown', link: runsLink(ctx, a.id) };
    case 'analytics':
      return { address: `analytics/${a.id}`, version: String(Date.now()), text: await analyticsThing(ctx, p, a.id, a.part), kind: 'markdown', link: analyticsLink(ctx, a.id, a.part) };
    case 'utilization':
      return { address: `utilization/${a.id}`, version: String(Date.now()), text: await utilizationThing(ctx, p, a.id, a.part), kind: 'markdown', link: analyticsLink(ctx, a.id) };
    case 'ask':
      return { address: `?${a.text}`, version: String(Date.now()), text: await askText(ctx, p, a.text), kind: 'markdown' };
    case 'queries':
      return { address: 'queries', version: String(Date.now()), text: await queriesText(ctx, p), kind: 'markdown' };
    case 'query':
      return savedThing(ctx, p, a.slug);
    case 'dashboards':
      return { address: thingAddress(a), version: String(Date.now()), text: await dashboardsText(ctx, p, a.workspace), kind: 'markdown' };
    case 'dashboard':
      return dashboardThing(ctx, p, a.workspace, a.slug);
    case 'request':
      return { address: thingAddress(a), version: String(Date.now()), text: await doorText(ctx, p, a.at), kind: 'markdown' };
    case 'reading':
      return { ...(await readingThing(ctx, p, a.of)), kind: 'markdown' };
    case 'why':
      return { ...(await whyThing(ctx, p, a.of)), kind: 'markdown' };
    case 'breaks':
      return { ...(await breaksThing(ctx, p, a.of)), kind: 'markdown' };
    case 'stale':
      return { ...(await staleThing(ctx, p, a.space, a.part)), kind: 'markdown' };
    case 'mine':
      return { address: MINE, version: String(Date.now()), text: await mineAt(ctx, p), kind: 'markdown' };
    case 'document': {
      const { ws, doc, head } = await requireDocumentAt(ctx, p, a, 'viewer');
      const n = await readerNarrowing(ctx.db, p, doc);
      return { address: `${ws.slug}/${doc.slug}`, version: head.id, text: narrowYaml(n, head.yaml), kind: 'yaml', link: documentLink(ctx, ws.slug, doc.slug) };
    }
    case 'page': {
      const { ws, doc, head } = await requireDocumentAt(ctx, p, a, 'viewer');
      if (a.page === STALE) {
        // A guide's coverage counts what its ties say too (guide#a-guide).
        const book = await guideFor(ctx, p, ws.slug, doc, head);
        const state = await pageState(ctx, p, { workspace: ws, document: doc });
        const top = state ? `${pageStateText(`${ws.slug}/${doc.slug}`, state)}\n\n` : '';
        if (book) return { address: `${ws.slug}/${doc.slug}/${STALE}`, version: `${head.id}.${Date.now()}`, text: top + (await guideCoverage(ctx, p, ws, book, await coveredFeatures(ctx, p, ws, book))), kind: 'markdown', link: documentLink(ctx, ws.slug, doc.slug) };
        const s = await staleOf(ctx, doc.org_id, `${ws.slug}/${doc.slug}`, head.yaml);
        return { address: `${ws.slug}/${doc.slug}/${STALE}`, version: `${head.id}.${s.head?.slice(0, 12) ?? 'none'}${state ? `.${Date.now()}` : ''}`, text: top + s.text, kind: 'markdown', link: documentLink(ctx, ws.slug, doc.slug) };
      }
      const n = await readerNarrowing(ctx.db, p, doc);
      const read = await readPage(ctx, head, a.page);
      const body = read === undefined ? undefined : narrowPage(n, a.page, read);
      if (body === undefined) throw new HttpError(404, `no page ${a.page} in ${ws.slug}/${doc.slug}; its pages: ${shownPages(n, pagePaths(head)).join(', ') || 'none'}`);
      return { address: `${ws.slug}/${doc.slug}/${a.page}`, version: head.id, text: body, kind: 'markdown', link: pageLink(ctx, ws.slug, doc.slug, head.yaml, a.page) };
    }
    case 'journal-day':
      return dayThing(ctx, p, a.workspace, a.day);
    case 'record': {
      const { decision, version } = await recordAt(ctx, p, a.ref);
      const link = recordLink(ctx, decision.workspace, decision.ref);
      return { address: decision.ref, version, text: recordText(decision, link), kind: 'markdown', link, name: titledLink(decision.ref, decision.title, link) };
    }
    case 'time':
      return { ...(await timeThing(ctx, p)), kind: 'yaml' };
    case 'load':
      return { ...(await loadThing(ctx, p, a.hours)), kind: 'markdown' };
    case 'playbook':
      return { ...(await playbookThing(ctx, p, a.space)), kind: 'yaml' };
    case 'load-budgets':
      return { ...(await loadBudgetsThing(ctx, p)), kind: 'yaml' };
    case 'hub':
      return { ...(await hubThing(ctx, p)), kind: 'markdown' };
    case 'hub-under':
      return { ...(await hubUnder(ctx, p, a.address)), kind: 'markdown' };
    case 'sprout-console':
      return { ...(await consoleThing(ctx, p, a.address)), kind: 'markdown' };
    case 'wakes':
      return { ...(await wakesThing(ctx, p)), kind: 'markdown' };
    case 'friction':
      return { ...(await frictionThing(ctx, p, can(p, 'friction', 'read') ? frictionRoomText(await frictionRoomOf(ctx, p)) : undefined)), kind: 'markdown' };
    case 'friction-points':
      return { address: 'friction/points', version: String(Date.now()), text: await pointsText(ctx, p), kind: 'markdown' };
    case 'features':
      return { ...(await featuresThing(ctx, p)), kind: 'markdown' };
    case 'feature':
      return { ...(await featureThing(ctx, p, a.key)), kind: 'markdown' };
    case 'catalog-thing':
      return { ...(await catalogThingText(ctx, p, a.thing)), kind: 'markdown' };
    case 'friction-point':
      return { ...(await pointThing(ctx, p, a.slug)), kind: 'yaml' };
    case 'hub-settings':
      return { ...(await hubSettingsThing(ctx, p)), kind: 'yaml' };
    case 'timesheet': {
      const t = await timesheetThing(ctx, p, a.period, a.person);
      return { address: t.address, version: t.version, text: t.text, kind: 'yaml', link: timesheetLink(ctx, t.period, a.person) };
    }
    case 'page-templates':
      return { ...(await pageTemplateThing(ctx, p, a.ref)), kind: 'markdown' };
    case 'glossary':
      return { ...(await glossaryThing(ctx, p, a.workspace)), kind: 'markdown' };
    case 'goals':
      return { address: goalsAddress(a.cut), version: String(Date.now()), text: await goalsPlaceText(ctx, p, a.cut, a.part), kind: 'markdown' };
    case 'sprout':
      return { ...(await sproutThing(ctx, p, a.path)), kind: 'markdown' };
    case 'file':
      return { ...(await fileThing(ctx, p, a.id, a.part)), kind: 'markdown' };
    case 'person':
      return personThing(ctx, p, a.who);
    case 'day':
      return { ...(await yourDayThing(ctx, p, a.day)), kind: 'markdown' };
    default:
      throw new NoOwnText(`${thingAddress(a) || 'that'} has no text of its own; vantage_outline it for what is inside`);
  }
}
