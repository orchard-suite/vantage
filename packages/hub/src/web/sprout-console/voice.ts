/** What Sprout knows about the organization and how it acts here: its cards, its personas, what people are asked, and each version of it. */
import { BUDGET } from '@vantage/mcp';
import { sproutForm } from '../../cards/form.ts';
import { pilotFirst } from '../../cards/org-save.ts';
import { ORG_CARDS, isOrgCard, orgCard, orgSummary } from '../../cards/org.ts';
import { dayOf } from '../../day.ts';
import { notFound } from '../../http.ts';
import { NO_LAYERS, sproutKernel } from '../../sprout/instructions.ts';
import { ESTATE, estateLayer, layerVersions, livePersonas, type LayerRow } from '../../sprout/layers.ts';
import { DEFAULT_PERSONA, personas } from '../../sprout/personas.ts';
import { dayWords } from '../../sprout/rollout.ts';
import { personStack } from '../../sprout/stack.ts';
import { trialsOn } from '../../sprout/watch/trials.ts';
import { overrides } from '../../roles.ts';
import { sproutHref } from '../sprout-paths.ts';
import { sproutPages } from '../your-sprout.ts';
import { link, pill, row, section, when, type Act, type Block, type Card, type ConsolePage, type Part } from './blocks.ts';
import { count } from './facts.ts';
import { API, SETTINGS, type At, type Page } from './page-kit.ts';

/** What one version changed from the one before it: the cards by name, or the words an admin wrote beside them. */
function changed(now: LayerRow, was: LayerRow | undefined): string {
  const same = (id: (typeof ORG_CARDS)[number]['id']): boolean => Bun.deepEquals(now.cards[id] ?? {}, was?.cards[id] ?? {});
  const cards = ORG_CARDS.filter((c) => !same(c.id)).map((c) => c.title);
  const what = [...cards, ...(now.text.trim() === (was?.text.trim() ?? '') ? [] : ['Your own words'])];
  return what.length === 0 ? 'Put back' : what.length === 1 ? `${what[0]} changed` : `${what.slice(0, -1).join(', ')} and ${what.at(-1)!.charAt(0).toLowerCase()}${what.at(-1)!.slice(1)} changed`;
}

const says = (s: string): string => (s === DEFAULT_PERSONA ? 'Default' : s.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()));

export const voicePage: Page = async ({ ctx, p, s, acts }) => {
  const db = ctx.dbRead;
  const [layer, versions, all, form, stack, spaces, trials, called] = await Promise.all([
    estateLayer(db, p.orgId),
    layerVersions(db, p.orgId, ESTATE, 20),
    personas(db, p.orgId),
    sproutForm(db, p.orgId),
    personStack(ctx, p),
    db.query<{ id: string; name: string }>('select id, name from workspaces where org_id = $1', [p.orgId]),
    trialsOn(db, p.orgId),
    livePersonas(db, p.orgId),
  ]);
  const name = new Map(spaces.map((w) => [w.id, w.name]));
  const cards = ORG_CARDS.map((c): Card => {
    const summary = orgSummary(c, layer.cards[c.id]);
    return { title: c.title, says: summary ?? c.blank, when: summary ? c.read : 'Sprout skips it for now', href: sproutHref(`voice/card/${c.id}`), ...(summary ? {} : { pill: { text: 'Not filled in', tone: 'warn' } }) };
  });
  const asked = form.questions.filter((q) => !q.off).length;
  const pages = sproutPages(form).length;
  const kernel = sproutKernel({ name: 'A person', admin: false, standing: '', layers: NO_LAYERS }).length;
  const room = kernel + BUDGET.standing.stack;
  const size = (...layers: readonly string[]): number => (stack.parts.filter((x) => layers.includes(x.layer)).reduce((n, x) => n + x.text.length, 0) / room) * 100;
  const live = versions.find((v) => v.state === 'live');
  const before = versions.find((v) => live && v.version < live.version);
  const trial = trials.find((t) => t.kind === 'rules');
  const by = live?.author ? await db.query<{ name: string }>('select coalesce(display_name, email, subject) as name from users where org_id = $1 and lower(email) = lower($2) limit 1', [p.orgId, live.author]) : [];
  const story: Part[] = [
    ...when(
      trial,
      row(`Version ${trial?.new.version ?? ''} is on the pilot`, 'Everyone else keeps the one below until you say yes.', link('See how it does', sproutHref('versions'))),
    ),
    live
      ? row(
          `Version ${live.version}, live since ${dayWords(dayOf(new Date(live.created_at)))}`,
          `${changed(live, before)}${by[0] ? ` by ${by[0].name}` : ''}.`,
          ...when<Act>(acts && before, { kind: 'call', label: `Go back to ${before?.version ?? ''}`, method: 'POST', url: `${API}/rules/back`, body: { version: before?.version }, confirm: `Go back to version ${before?.version ?? ''}? Everyone's next chat follows it, and version ${live.version} stays here.` }),
        )
      : { kind: 'words', text: 'Nothing written yet. The first card you save is version 1.', quiet: true },
  ];
  const blocks: Block[] = [
    { kind: 'cards', cards },
    {
      kind: 'pair',
      parts: [
        section(
          'personas',
          'Personas',
          [...when(
            all.length > 1,
            row(`A chat starts with ${says(s.persona)}`, 'For everyone who picked no other.', ...when<Act>(acts, { kind: 'form', label: 'Change', form: { method: 'PATCH', url: SETTINGS, into: 'set', fields: [{ kind: 'choice', id: 'persona', label: 'A chat starts with', value: s.persona, options: all.filter((x) => x.active || x.name === s.persona).map((x) => [x.name, says(x.name)] as const) }], save: 'Save' } })),
          ), ...all.map((x): Part => ({ ...row(says(x.name), `${x.teams.length ? `For ${x.teams.map((id) => name.get(id) ?? 'a space that is gone').join(', ')}` : 'For everyone'}${called.get(x.name)?.called ? `. Goes by ${called.get(x.name)!.called}.` : ''}`, x.active ? pill('In use', 'ok') : pill('Off', 'quiet')), href: sproutHref('voice/personas') }) as Part)],
          { acts: [link(acts ? 'Edit' : 'See them', sproutHref('voice/personas'))] },
        ),
        section('asked', 'What people are asked', [row('The Your Sprout form', `${pages} cards, and ${asked === 0 ? 'no questions' : asked === 1 ? '1 question' : `${asked} questions`} you added`, link(acts ? 'Edit' : 'See it', sproutHref('voice/form')))]),
      ],
    },
    section(
      'reads',
      'What Sprout reads, top to bottom',
      [
        {
          kind: 'meter',
          legend: true,
          parts: [
            { pct: (kernel / room) * 100, name: "Sprout's own", fill: 'sprout' },
            { pct: size('estate'), name: 'Yours', fill: 'yours' },
            { pct: size('domain', 'program'), name: "Team's", fill: 'team' },
            { pct: size('person'), name: "Person's", fill: 'person' },
          ],
          says: `Yours holds ${count(layer.told.length)} characters. The teams and the person here are your own.`,
        },
      ],
      { acts: [link('Read it as Sprout does', sproutHref('voice/reads'))] },
    ),
    section('versions', 'Versions', story, { acts: [link('All versions', sproutHref('voice/words'))] }),
  ];
  return { title: 'Voice and rules', says: 'What Sprout knows about your organization, and how it acts here.', acts: s.hostTemplate || s.ownMachines ? [{ kind: 'ask', label: 'Try it', prompt: 'Tell me who we are, how you talk here, and which house rules you follow.' }] : [], blocks };
};

/** One card of the organization's, with its answers. */
export async function orgCardPage({ ctx, p }: At, id: string): Promise<ConsolePage> {
  if (!isOrgCard(id)) throw notFound(`the card ${id}`);
  const card = orgCard(id);
  const [layer, pilot] = await Promise.all([estateLayer(ctx.dbRead, p.orgId), pilotFirst(ctx, p.orgId)]);
  return { title: card.title, says: card.lead, acts: [], blocks: [{ kind: 'orgcard', card, answers: layer.cards[id] ?? {}, version: layer.version, pilot, url: `${API}/cards/${id}`, back: sproutHref('voice') }] };
}
