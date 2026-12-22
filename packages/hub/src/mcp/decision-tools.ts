/**
 * The decision record tools that are actions: registries, supersede, move,
 * discard, the next number, and import from Markdown. Reading, listing, writing, and
 * refining a record are the five verbs in text-tools.ts.
 * Each call runs as the bearer's principal through the same service as
 * the API.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { guardFor, text } from './run.ts';
import { listRegistries } from '../decisions/read.ts';
import { createRegistry, peekNextNumber, supersedeDecision, updateRegistry } from '../decisions/write.ts';
import { importExceptions, type ImportEntry } from '../standards/exception-write.ts';
import { importDecisions } from '../decisions/import-apply.ts';
import { moveDecision } from '../decisions/move.ts';
import { foldDecision, foldText } from '../decisions/fold.ts';
import { discardDecision } from '../decisions/discard.ts';
import { strikeFromHistory, strikeText } from '../decisions/strike.ts';
import { discardText, importText, moveText, registryLine } from '../decisions/text.ts';
import { publishEdition } from '../standards/publish.ts';
import { whoOf } from '../decisions/write.ts';
import { PositionSchema, AlternativeSchema, CategoriesSchema, GovernsSchema } from '../decisions/types.ts';
import { MARKS } from '../tracking/footing.ts';


const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe('YYYY-MM-DD, the local date');
const md = (what: string) => z.string().describe(`${what}, as Markdown. Plain words, short sentences.`);

const body = {
  title: z.string().describe('What was decided, as a short sentence a reader can scan'),
  deciders: z.array(z.string()).optional().describe('The people who decide it, by name; a proposed record waits on them, else on its owner. Ask when you do not know; never guess.'),
  authors: z.array(z.string()).optional().describe('Who drafted it, by email or name; the person you act for when absent'),
  owner: z.string().optional().describe("The one person whose authority it needs, by email; only their approval accepts a proposed record. Its scope's steward when absent"),
  decidedOn: Day.describe('The day the decision was made, YYYY-MM-DD'),
  updatedOn: Day.optional().describe('Last updated, YYYY-MM-DD, the local date; the hub fills in today in its time zone when absent'),
  context: md('Why a decision was needed: the forces and the facts'),
  decision: md('Only what its person decided, in their words. It alone binds'),
  design: md('What you worked out: the mechanism, the names, the numbers. Advice any agent betters with a reason; it binds nobody').optional(),
  said: z.array(z.string()).optional().describe('What its person said that the Decision rests on, in their own words, or the choice they picked as it was put to them. An accepted record needs it, and every figure in the Decision is in it'),
  consequences: md('What follows: the benefits and the costs (### Benefits, ### Costs)'),
  alternatives: z.array(AlternativeSchema).optional().describe('Each option not taken, with why it was rejected'),
  related: z.array(z.string()).optional().describe('Related records: SHOP-2001, adr:<ULID>, or ADR-2001 for one in the same registry'),
  position: PositionSchema.optional().describe("The line the record sets for its scope's standard: line, binding, binds, and optionally locked, reach, enforced_by, checked_by. Leave out for a one-off choice."),
  governs: z.array(GovernsSchema).optional().describe('Boxes and views the decision governs: { document: "workspace/document", box: "node-id" } or { document, view: "view-id" }. A box shows the records that govern it.'),
};

const supersedeShape = {
  ref: z.string().describe('The record being superseded'),
  category: z.number().int().min(0).max(9).optional(),
  status: z.enum(['proposed', 'accepted']).optional(),
  ...body,
  reverses: z.string().describe("The words of the old record's Decision the new record abandons, quoted as they stand: the 180. A smaller change is an edit to the old record itself (vantage_patch), never a new record"),
  builds: z.record(z.string(), z.literal('decision')).optional().describe('For each record it leans on whose Design nobody has run: { "SHOP-2001": "decision" } says it builds on that Decision alone'),
  touches: z.record(z.string(), z.enum(MARKS)).optional().describe('With status accepted: your mark on each approved item that rests on the old record, by key: holds when it still holds as approved, reshape to send it back to be shaped. A write that leaves one out is refused with the list'),
};
type Args<S extends z.ZodRawShape> = z.infer<z.ZodObject<S>>;

export function registerDecisionTools(server: McpServer, ctx: AppContext, p: Principal): void {
  const log = ctx.log.child({ surface: 'mcp', userId: p.userId });
  const url = ctx.config.PUBLIC_URL;
  const guarded = guardFor(log);

  server.registerTool(
    'vantage_registries',
    {
      description:
        'Decision registries: named, numbered sets of decision records, each held by a space. list shows the ones you can open; create makes one in a space (its prefix, such as SHOP, is how its records are cited, SHOP-2001, and never changes); update renames it or changes its category scheme. A number starts with its category digit.',
      inputSchema: {
        action: z.enum(['list', 'create', 'update']).default('list'),
        workspace: z.string().optional().describe('Space slug: filters list; where create puts the registry'),
        prefix: z.string().optional().describe('For create and update: 2 to 12 upper-case letters and digits'),
        name: z.string().optional(),
        description: z.string().optional(),
        categories: CategoriesSchema.optional().describe('For create and update: [{ digit: 0, name: "Governance" }, ...]; create defaults to 0 Governance, 1 Infrastructure, 2 Security, 3 Data, 4 Compute, 5 Development, 6 Operations'),
      },
    },
    guarded<{ action?: 'list' | 'create' | 'update' | undefined; workspace?: string | undefined; prefix?: string | undefined; name?: string | undefined; description?: string | undefined; categories?: { digit: number; name: string }[] | undefined }>('vantage_registries', async (a) => {
      if (a.action === 'create') {
        if (!a.workspace || !a.prefix || !a.name) return text('create needs space, prefix, and name', true);
        const r = await createRegistry(ctx, p, a.workspace, { prefix: a.prefix, name: a.name, ...(a.description !== undefined ? { description: a.description } : {}), ...(a.categories ? { categories: a.categories } : {}) });
        return text(`created ${registryLine(r)}`);
      }
      if (a.action === 'update') {
        if (!a.prefix) return text('update needs prefix', true);
        const r = await updateRegistry(ctx, p, a.prefix, { ...(a.name !== undefined ? { name: a.name } : {}), ...(a.description !== undefined ? { description: a.description } : {}), ...(a.categories ? { categories: a.categories } : {}) });
        return text(`updated ${registryLine(r)}`);
      }
      const list = await listRegistries(ctx, p, a.workspace);
      return text(list.map(registryLine).join('\n') || 'no registries you can open');
    }),
  );

  server.registerTool(
    'vantage_decision_next',
    { description: 'The number the next record in a category would take: one past the highest any record there holds or held before it moved. Only a discarded record gives its number back.', inputSchema: { registry: z.string(), category: z.number().int().min(0).max(9) } },
    guarded<{ registry: string; category: number }>('vantage_decision_next', async (a) => {
      const n = await peekNextNumber(ctx, p, a.registry, a.category);
      return text(`${n.ref} (${n.categoryName})`);
    }),
  );

  server.registerTool(
    'vantage_standard_publish',
    {
      description: "Publish the edition of a scope's standard that waits for its steward (the steward gate is on). Only the scope's steward or an admin. The scopes below build on it at once. vantage_outline standard/<scope> says whether one waits; vantage_read standard/<scope>@<n> reads it first.",
      inputSchema: { scope: z.string().min(1).describe('The scope id, or estate for the whole estate') },
    },
    guarded<{ scope: string }>('vantage_standard_publish', async (a) => text(await publishEdition(ctx, p, a.scope, whoOf(p)))),
  );

  server.registerTool(
    'vantage_exceptions_import',
    {
      description:
        "Bring exceptions in from another store: a waiver file, a policy engine's exemptions, a catalog list. Read the store, then send one entry per exception with the store, its own key, the line it bends, the scope it stands at, and what the store knows. One with an owner, a reason, and an end arrives granted by that owner (ended when its end is past); one that lacks any arrives incomplete, as a steward item. One seen before is skipped, but takes the rules an entry names. Run with dryRun: true first.",
      inputSchema: {
        entries: z
          .array(
            z
              .object({
                store: z.string().min(1).max(60).describe('Where it came from: git, policy, catalog, or the store\'s own name'),
                ref: z.string().min(1).max(500).describe("The store's own key for it"),
                line: z.string().min(1).describe('The record whose line it bends: PAY-3001'),
                scope: z.string().min(1).describe('Where it stands: a scope, owner+program, or estate'),
                records: z.array(z.string()).optional().describe('The departing records it lets stand'),
                things: z.array(z.string()).optional().describe('The resources it exempts, as the catalog or the engine names them'),
                rules: z.array(z.string()).optional().describe("The rules it bends, each an entry of the line's checked_by; none bends every rule that checks the line. For one seen before, these replace its rules"),
                reason: z.string().optional(),
                safeguard: z.string().optional(),
                owner: z.string().optional().describe('Who granted it in that store'),
                ends: z.string().optional().describe('Its last day, YYYY-MM-DD'),
              })
              .strict(),
          )
          .min(1)
          .max(500),
        dryRun: z.boolean().optional().describe('Report what would come in and write nothing'),
      },
    },
    guarded<{ entries: ImportEntry[]; dryRun?: boolean | undefined }>('vantage_exceptions_import', async (a) => text(await importExceptions(ctx, p, a.entries, a.dryRun === true))),
  );

  server.registerTool(
    'vantage_decision_supersede',
    {
      description: 'Reverse a decision outright, a 180: write the new record, which takes the next number (in the old record\'s category unless you name one), and mark the old one Superseded by it. The old record keeps its body. Without governs, the new record governs what the old one did. Anything short of a 180 (narrower, wider, a new tool, a part reversed) changes the old record in place with vantage_patch (VAN-3087); a successor that restates most of the old Decision is refused.',
      inputSchema: supersedeShape,
    },
    guarded<Args<typeof supersedeShape>>('vantage_decision_supersede', async ({ ref, ...rest }) => {
      const r = await supersedeDecision(ctx, p, ref, rest);
      return text(`created ${r.new.ref} (${r.new.machineRef}); ${r.old.ref} is now Superseded by it\n${url}/w/${r.new.workspace}/decisions/${r.new.ref}`);
    }),
  );

  server.registerTool(
    'vantage_decision_move',
    {
      description:
        'Renumber a decision record, move it to another category (it takes the next number there), or move it to another registry. A move to a registry in another scope promotes it: it takes that scope\'s steward as owner (or the owner you name); a proposed record moves at once and waits on its new owner, and an accepted one stands where it is until the new owner accepts the move. It keeps its id; the old citation stays an alias that still resolves, and no other record ever takes that number. Every document and record that cites it is rewritten to the new citation, as a new version or revision by you; one you cannot write keeps resolving and is reported. Run with dryRun: true first and read what it would rewrite and what it cannot.',
      inputSchema: {
        ref: z.string().describe('The record to move: SHOP-2001 or adr:<ULID>'),
        registry: z.string().optional().describe('The registry prefix to move it to; its own when absent'),
        number: z.number().int().min(1).max(9999).optional().describe('The exact new number; it must be free'),
        category: z.number().int().min(0).max(9).optional().describe('The new category; the record takes the next number there'),
        owner: z.string().optional().describe("Who owns it after the move, by email; on a move to another scope, that scope's steward when absent"),
        dryRun: z.boolean().optional().describe('Report what would change and write nothing'),
        message: z.string().optional().describe('Why it moved, for the history'),
      },
    },
    guarded<{ ref: string; registry?: string | undefined; number?: number | undefined; category?: number | undefined; owner?: string | undefined; dryRun?: boolean | undefined; message?: string | undefined }>('vantage_decision_move', async ({ ref, ...rest }) => {
      const r = await moveDecision(ctx, p, ref, Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)));
      return text(moveText(r, url));
    }),
  );

  server.registerTool(
    'vantage_decision_fold',
    {
      description:
        "Fold a record into the one that holds its decision now, when the decision changed by less than a 180: a record that amends, restates, or partly replaces another, or several records that are one decision. The record that stays keeps its number; the folded record's numbers become aliases of it, so an old citation still resolves and no number is reused. Every document and record that cites the folded one is rewritten to cite the one that stays, each item that rests on it is linked to the one that stays, and its history, comments, governed boxes, and said words join the one that stays. A successor folded into the record it superseded gives it its body and status. Otherwise it moves no prose: write what the one that stays says with vantage_patch. You must rule both records. Run with dryRun: true first.",
      inputSchema: {
        ref: z.string().describe('The record that goes: SHOP-2002'),
        into: z.string().describe('The record that stays: SHOP-2001'),
        dryRun: z.boolean().optional().describe('Report what would change and write nothing'),
        message: z.string().optional().describe('Why they are one decision, for the history'),
      },
    },
    guarded<{ ref: string; into: string; dryRun?: boolean | undefined; message?: string | undefined }>('vantage_decision_fold', async ({ ref, ...rest }) => {
      const r = await foldDecision(ctx, p, ref, Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) as { into: string });
      return text(foldText(r, url));
    }),
  );

  server.registerTool(
    'vantage_decision_discard',
    {
      description:
        'Take back a record you wrote by mistake: it is removed and its number is free for the next record in its category. Only while nothing points to it: no document or other record cites it, no record names it in related or a supersede link, no item links it, no old citation of it resolves, and every revision of it is yours. What it governs goes with it. Otherwise it is refused with the list of what points to it; retire it instead (deprecate or supersede). Run with dryRun: true first. The audit log keeps its whole text.',
      inputSchema: {
        ref: z.string().describe('The record to discard: SHOP-2001 or adr:<ULID>'),
        dryRun: z.boolean().optional().describe('Answer what points to it and write nothing'),
        message: z.string().optional().describe('Why it is discarded, for the audit log'),
      },
    },
    guarded<{ ref: string; dryRun?: boolean | undefined; message?: string | undefined }>('vantage_decision_discard', async ({ ref, ...rest }) => {
      const r = await discardDecision(ctx, p, ref, Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)));
      return text(discardText(r), r.dryRun && (r.pointers.length > 0 || r.hidden > 0));
    }),
  );

  server.registerTool(
    'vantage_decision_strike',
    {
      description:
        "Strike words from a record's history that should never have been written there: a person's own circumstances, a secret, a name. First take them out of the record with vantage_patch, then strike each passage, copied exactly as vantage_history shows it. Every earlier revision's line and snapshot, the waiting revision, and the record's audit entries read [struck] in its place. Those who rule the record strike any passage; anyone else strikes only words found nowhere but in revisions they wrote. The audit log keeps that you struck, never the words.",
      inputSchema: {
        ref: z.string().describe('The record: SHOP-2001 or adr:<ULID>'),
        text: z.array(z.string()).min(1).max(20).describe('Each passage to strike, exactly as the history holds it'),
      },
    },
    guarded<{ ref: string; text: string[] }>('vantage_decision_strike', async ({ ref, text: passages }) => text(strikeText(await strikeFromHistory(ctx, p, ref, { text: passages })))),
  );

  server.registerTool(
    'vantage_decision_import',
    {
      description:
        'Bring Markdown decision records from a repository into a registry. Send each file\'s path and text. Every record keeps its number, dates, status, decision makers, and supersede links. The answer lists each file with its new citation and link, so links in the repository can be repointed, and everything that could not be mapped. dryRun: true reports and writes nothing. Running it again skips records already there.',
      inputSchema: {
        registry: z.string(),
        files: z.array(z.object({ path: z.string(), text: z.string() })).min(1).max(500),
        dryRun: z.boolean().optional(),
      },
    },
    guarded<{ registry: string; files: { path: string; text: string }[]; dryRun?: boolean | undefined }>('vantage_decision_import', async (a) => {
      const r = await importDecisions(ctx, p, a.registry, a.files, { dryRun: a.dryRun ?? false });
      return text(importText(r, url));
    }),
  );
}
