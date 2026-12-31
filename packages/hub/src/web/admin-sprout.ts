/**
 * The pages under a page of the Sprout section (VAN-5021 point 19), where
 * a part of Sprout is changed whole: the settings and the organization's
 * instructions as the same text an agent reads and writes, the personas, the
 * form people shape their own Sprout with, every tool, who may use each
 * agent, where skills come from, and what one conversation reads. Each
 * editor writes through the text API, so a change is audited like an agent's.
 */
import type { Form } from '../cards/fields.ts';
import type { SproutAdminData } from './admin-sprout-data.ts';
import { plural } from './library.ts';
import { sproutForm, type SproutForm } from './sprout-form.ts';
import { CHIEF_OF_STAFF } from '../sprout/instructions.ts';
import { SPROUT_NAME } from '../sprout/contract.ts';
import { sproutHref, type SproutUnder } from './sprout-paths.ts';
import type { AgentsPage } from './admin-agents.ts';
import type { ToolsPage } from './tools.ts';
import type { SproutReadsModel } from './your-sprout.ts';

/** A text an admin edits in place, at its address, saved through the text API. */
export interface SproutText {
  readonly address: string;
  readonly version: string;
  readonly text: string;
}

/** One version of an instruction layer: its state, and when and by whom. */
export interface LayerHistoryRow {
  readonly version: number;
  readonly state: string;
  readonly at: string;
  readonly by: string;
  readonly live: boolean;
  /** What Sprout goes by under this version of a persona. */
  readonly called: string;
}

/** A persona on the admin page (VAN-5046 point 4). */
export interface PersonaRowModel {
  readonly name: string;
  readonly on: boolean;
  /** Team workspaces by slug; none is everyone. */
  readonly teams: readonly string[];
  readonly open: string;
  readonly live: string;
  readonly isDefault: boolean;
  /** The name it gives Sprout; empty is Sprout. */
  readonly called: string;
  /** Its live text at its address. */
  readonly text: SproutText;
  readonly history: readonly LayerHistoryRow[];
}

/** One layer of the instructions every conversation follows, top to bottom (VAN-5048 point 4). */
export interface StackLayer {
  readonly id: string;
  readonly title: string;
  /** Who writes it, and how it goes live. */
  readonly who: string;
  /** Its live version and when, or that it has none. */
  readonly version: string;
  /** Whose conversations it reaches. */
  readonly reach: string;
  readonly tone: 'good' | 'info' | '';
  /** Where it is edited. */
  readonly href?: string;
}

export interface AdminSproutModel {
  readonly under: SproutUnder;
  readonly form: SproutForm;
  /** The form people shape their own Sprout with (VAN-5096), and what the organization is called; read on its page only. */
  readonly cards?: { readonly form: Form; readonly org: string };
  readonly stack: readonly StackLayer[];
  /** Sprout's tools: each personal template's switch for everyone, and the workspace templates; read on their page only. */
  readonly toolsPage?: ToolsPage;
  /** Which agents run here, and who may use each; read on their page only. */
  readonly agentsPage?: AgentsPage;
  /** All a conversation reads before a person's words, as the reader's own does; read on its page only. */
  readonly reads?: SproutReadsModel;
  /** The estate's settings: the spaces that write skills, the web and its lists, limits, and how long conversations are kept. */
  readonly settings: SproutText;
  readonly layer: SproutText & {
    readonly history: readonly LayerHistoryRow[];
    readonly workspaces: readonly { readonly slug: string; readonly name: string; readonly line: string }[];
  };
  readonly personas: { readonly rows: readonly PersonaRowModel[]; readonly teams: readonly { readonly slug: string; readonly name: string }[] };
  readonly skills: {
    readonly source: string;
    readonly chief: string;
    readonly rows: readonly { readonly name: string; readonly line: string; readonly uses: string }[];
    readonly none: string;
  };
}

const day = (d: Date): string => d.toISOString().slice(0, 10);

function skills(d: SproutAdminData): AdminSproutModel['skills'] {
  const s = d.skills;
  return {
    source: `Each person's come from their tool packs. ${s.workspaces.length ? `${s.workspaces.join(', ')} ${s.workspaces.length === 1 ? 'writes its own' : 'write their own'}.` : 'No space writes its own.'}`,
    chief: s.chief ? `${s.chief} fills the chief of staff slot.` : 'The chief of staff that ships with Vantage fills its slot.',
    rows: s.rows.map((r) => ({ name: r.name, line: `${r.origin === 'estate' ? 'The organization, for the chief of staff' : 'A space'}, version ${r.version}`, uses: r.origin === 'estate' ? '' : plural(r.uses, 'use') })),
    none: 'None written here yet. Turn a space on under Settings, and its owner writes one at skills/<space>/<name>.',
  };
}

/** The layers top to bottom: Sprout's own rules, the organization's, each persona, each department's, team's, and role's, each space's, and each person's own. */
function stackOf(d: SproutAdminData, history: (v: SproutAdminData['layers']['estate']) => LayerHistoryRow[]): StackLayer[] {
  const liveOf = (rows: LayerHistoryRow[]) => rows.find((h) => h.live);
  const live = (rows: LayerHistoryRow[]): Pick<StackLayer, 'version' | 'tone'> => {
    const on = liveOf(rows);
    return { version: on ? `Version ${on.version}, live since ${on.at}` : 'No text yet', tone: on ? 'good' : '' };
  };
  return [
    { id: 'kernel', title: "Sprout's own rules", who: 'Ship with Vantage; nobody edits them here', version: 'This hub’s release', reach: 'Every conversation', tone: 'good' },
    { id: 'estate', title: "The organization's", who: 'An admin writes it; it is live as saved', reach: 'Every conversation, from the next one that starts', ...live(history(d.layers.estate)), href: sproutHref('voice/words') },
    ...d.personas.rows.map((p) => ({ id: `persona-${p.name}`, title: `Persona: ${p.name}${p.name === d.personas.default ? ' (the default)' : ''}`, who: `${p.on ? 'On' : 'Off'}, for ${p.teams.length ? p.teams.join(', ') : 'everyone'}; live as saved`, reach: 'The conversations that follow it', ...live(history(p.versions)), href: sproutHref('voice/personas') })),
    ...d.layers.entries.map((e) => ({ id: `entry-${e.name}`, title: `Department or team: ${e.name}`, who: 'An admin writes it; it is live as saved', version: `Version ${e.version}, ${day(e.at)}`, reach: 'The people and builders the shed hands it to', tone: 'info' as const })),
    ...d.layers.workspaces.map((w) => ({ id: `ws-${w.slug}`, title: `Space: ${w.name}`, who: 'Its owner writes it; it is live as saved', version: `Version ${w.version}, ${day(w.at)}`, reach: 'Conversations in it, and any whose work goes there', tone: 'info' as const, href: `/w/${w.slug}` })),
    { id: 'person', title: "Each person's own", who: 'Each person writes theirs in their settings', version: 'Read at the start of each of their conversations', reach: 'Only their own conversations', tone: '' },
  ];
}

export function adminSproutModel(d: SproutAdminData, settings: SproutText, layer: SproutText, under: SproutUnder, pages: Pick<AdminSproutModel, 'toolsPage' | 'agentsPage' | 'cards' | 'reads'> = {}): AdminSproutModel {
  const live = d.layers.estate.find((l) => l.state === 'live')?.version;
  const history = (versions: SproutAdminData['layers']['estate']): LayerHistoryRow[] => versions.map((l) => ({ version: l.version, state: l.state, at: day(l.at), by: l.by ?? 'the hub', live: l.state === 'live', called: l.called || SPROUT_NAME }));
  const teamName = new Map(d.personas.teams.map((t) => [t.slug, t.name]));
  return {
    under,
    form: sproutForm(settings, { refused: d.web.refused, personas: d.personas.rows.map((p) => p.name), teams: d.personas.teams, chiefs: d.skills.chiefs, shipped: CHIEF_OF_STAFF }),
    stack: stackOf(d, history),
    ...pages,
    settings,
    layer: {
      ...layer,
      history: history(d.layers.estate).map((h) => ({ ...h, live: h.version === live })),
      workspaces: d.layers.workspaces.map((w) => ({ slug: w.slug, name: w.name, line: `Version ${w.version}, ${day(w.at)}` })),
    },
    personas: {
      rows: d.personas.rows.map((p) => {
        const on = p.versions.find((v) => v.state === 'live');
        return {
          name: p.name,
          on: p.on,
          teams: p.teams,
          open: p.teams.length ? p.teams.map((t) => teamName.get(t) ?? t).join(', ') : 'everyone',
          live: on ? `Version ${on.version}` : 'No text yet',
          isDefault: p.name === d.personas.default,
          called: on?.called ?? '',
          text: { address: `instructions/persona/${p.name}`, version: String(on?.version ?? 0), text: on?.text ?? '' },
          history: history(p.versions),
        };
      }),
      teams: d.personas.teams,
    },
    skills: skills(d),
  };
}
