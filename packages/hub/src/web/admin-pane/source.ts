/**
 * What one source of instructions says, for its sheet of the Control room
 * (VAN-5048): the words whole, where they are changed, and a call to each
 * computer that still holds an old version. Every layer here is one the
 * organization wrote; a space's words are there for a reader who may open
 * that space, an area nobody showed them is not named, and people's own
 * words are never here (VAN-2038).
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { accessibleWorkspaces } from '../../authz.ts';
import { conflict, notFound } from '../../http.ts';
import { can, requireRoom } from '../../roles.ts';
import { people } from '../../shared/facts.ts';
import { computerReads, layerRef } from '../../sprout/computer-reads.ts';
import { domainLayer, estateLayer, LAYER_MAX, layerVersions, liveDomains, liveLayer, liveLayers, personaLayer } from '../../sprout/layers.ts';
import { layerFacts } from '../../sprout/layer-facts.ts';
import { domainAddress, writeInstructions } from '../../sprout/layers-text.ts';
import { DEFAULT_PERSONA, personas } from '../../sprout/personas.ts';
import { shedEntries } from '../../toolshed/handed.ts';
import { spaceName } from '../library.ts';
import { link, type Act } from '../sprout-console/blocks.ts';
import { sproutHref } from '../sprout-paths.ts';
import { rereadAct } from './person.ts';
import type { SourcePage } from './person-shape.ts';
import { calledBy, FROM, HAND, ORG, OWN, PERSONAS, SPACES } from './reads.ts';
import { titled } from './facts.ts';

export const sourceUrl = (id: string): string => `/api/v1/admin/pane/source/${encodeURIComponent(id)}`;

/** The layer an entry of the shed names; while none names one, the entry's own name is its layer's. */
async function layerOf(ctx: AppContext, orgId: string, id: string): Promise<{ readonly entry: string; readonly layer?: string }> {
  const entry = id.slice(FROM.length);
  const [outline, live] = await Promise.all([shedEntries(ctx, orgId), liveDomains(ctx.db, orgId)]);
  const e = outline.find((x) => x.name === entry);
  if (!e && !live.has(entry)) throw notFound('that source of instructions');
  const layer = outline.some((x) => x.layer) ? e?.layer : entry;
  return { entry, ...(layer ? { layer } : {}) };
}

/** Asks the computers that still hold an older version of one layer. */
async function askAgain(ctx: AppContext, p: Principal, ref: string, version: number): Promise<Record<string, Act>> {
  if (!can(p, 'people', 'act') || !version) return {};
  const [reads, folk] = await Promise.all([computerReads(ctx.dbRead, p.orgId), people(ctx.dbRead, p.orgId)]);
  return Object.fromEntries(
    reads.flatMap((r) => {
      const u = folk.byId.get(r.user);
      const had = r.layers[ref];
      return u && had !== undefined && had < version ? [[r.user, rereadAct(r.user, calledBy(u).split(' ')[0]!)] as const] : [];
    }),
  );
}

export async function sourcePage(ctx: AppContext, reader: Principal, id: string): Promise<SourcePage> {
  const p = requireRoom(reader, 'sprout', 'read');
  const db = ctx.dbRead;
  const acts = can(p, 'sprout', 'act');
  const change = (href: string): readonly Act[] => [link(acts ? 'Change the words' : 'See where they are kept', href)];
  if (id === ORG) {
    const layer = await estateLayer(db, p.orgId);
    return { texts: layer.told ? [{ name: 'What it says', text: layer.told, chars: layer.told.length }] : [], acts: change(sproutHref('voice')), reread: await askAgain(ctx, p, layerRef({ layer: 'estate', name: 'estate' }), layer.version) };
  }
  if (id === PERSONAS) {
    const all = await personas(db, p.orgId);
    const texts = await Promise.all(all.map(async (x) => ({ x, live: await liveLayer(db, p.orgId, personaLayer(x.name)) })));
    return { texts: texts.map(({ x, live }) => ({ name: x.name === DEFAULT_PERSONA ? 'Default' : titled(x.name), text: live.text, chars: live.text.length, ...(x.active ? {} : { sub: 'Off' }) })), acts: change(sproutHref('voice/personas')), reread: {} };
  }
  if (id === SPACES) {
    const [facts, mine] = await Promise.all([layerFacts(db, p.orgId), accessibleWorkspaces(db, p)]);
    const open = new Map(mine.map((w) => [w.id, w]));
    const said = facts.filter((f) => f.kind === 'space' && f.chars);
    const rows = await db.query<{ id: string; slug: string; name: string; area: boolean }>("select id, slug, name, kind = 'area' as area from workspaces where org_id = $1 and disabled_at is null and id = any($2::uuid[]) order by name", [p.orgId, said.map((f) => f.name)]);
    const words = new Map((await liveLayers(db, p.orgId, rows.filter((w) => open.has(w.id)).map((w) => w.id))).map((l) => [l.id, l.text]));
    return {
      texts: rows.flatMap((w) => {
        const here = open.get(w.id);
        if (!here && w.area) return [];
        const text = words.get(w.id);
        return [{ name: here ? spaceName(here, p.userId) : w.name, ...(text === undefined ? { sub: 'You may not open this space, so its words stay there.' } : { text }), chars: said.find((f) => f.name === w.id)!.chars, href: `/w/${w.slug}` }];
      }),
      acts: [],
      reread: {},
    };
  }
  if (id === HAND || id === OWN) return { texts: [], acts: [], reread: {} };
  if (!id.startsWith(FROM)) throw notFound('that source of instructions');
  const { layer } = await layerOf(ctx, p.orgId, id);
  if (!layer) return { texts: [], acts: [], reread: {} };
  const live = await liveLayer(db, p.orgId, domainLayer(layer));
  const edit: Act = { kind: 'form', label: live.text ? 'Change the words' : 'Write the words', form: { says: 'It is live as saved, for the next conversation and the next session on a computer.', method: 'PUT', url: sourceUrl(id), base: { version: live.version }, fields: [{ kind: 'text', id: 'text', label: 'What it says', value: live.text, rows: 14, max: LAYER_MAX, needed: true }], save: 'Save', done: 'Saved. It is live.' } };
  return {
    texts: live.text ? [{ name: 'What it says', text: live.text, chars: live.text.length }] : [],
    acts: acts ? [edit] : [],
    reread: await askAgain(ctx, p, layerRef({ layer: 'domain', name: layer }), live.version),
  };
}

/** Saves the words an entry of the shed hands out, over the version the writer read. */
export async function writeSource(ctx: AppContext, p: Principal, id: string, version: number, text: string): Promise<{ readonly version: string }> {
  requireRoom(p, 'sprout', 'act');
  const { layer } = id.startsWith(FROM) ? await layerOf(ctx, p.orgId, id) : { layer: undefined };
  if (!layer) throw notFound('words that are changed here');
  const [now] = await layerVersions(ctx.db, p.orgId, domainLayer(layer), 1);
  if ((now?.version ?? 0) !== version) throw conflict('Somebody saved a newer version while you wrote. Open it again to see theirs.');
  const saved = await writeInstructions(ctx, p, domainAddress(layer).slice('instructions/'.length), text);
  return { version: saved.version ?? String(version) };
}
