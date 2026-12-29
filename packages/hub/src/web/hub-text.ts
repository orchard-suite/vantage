/**
 * The Control room as text (VAN-5048, VAN-5002): `hub` is the map the page
 * draws, as markdown an agent reads a section at a time (`hub#what-comes-in`,
 * `hub#needs-an-admin`). The same model as the page, so the two never say
 * different things. For every system role, as the page is (VAN-2034).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { can, opensHub, overrides } from '../roles.ts';
import { forbidden } from '../http.ts';
import { sha256 } from '../crypto.ts';
import { hubFacts } from './hub-map-data.ts';
import { hubMapModel } from './hub-map.ts';
import { COLUMN_WORD, COLUMNS, type HubMapModel } from './hub-map-shape.ts';

export const HUB_ADDRESS = 'hub';

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function model(ctx: AppContext, p: Principal): Promise<HubMapModel> {
  if (!opensHub(p)) throw forbidden('hub is for System readers, System admins, and Platform admins, as the Control room is');
  return hubMapModel(await hubFacts(ctx, p.orgId, p.userId, overrides(p)), can(p, 'changes', 'act'));
}

export function hubText(m: HubMapModel): string {
  const L: string[] = ['# Control room', '', `As of ${m.at} (UTC). ${m.headline.map((s) => s.text).join('')}`, ''];
  L.push('## Sprout', '', m.sprout.on ? `${m.sprout.stats.map((s) => `- ${s.label}: ${s.value}`).join('\n')}${m.sprout.trouble ? `\n- ${m.sprout.trouble}` : ''}\n\nAll of it is at admin/sprout.` : 'It is off here.', '');
  for (const col of COLUMNS) {
    L.push(`## ${COLUMN_WORD[col]}`, '');
    for (const b of m.boxes.filter((x) => x.col === col)) {
      L.push(`- ${b.title}: ${b.n} (${b.tone}). ${b.small}. ${b.status}. ${b.lead}${b.rooms.length ? ` Rooms: ${b.rooms.map((r) => r.href).join(', ')}` : ''}`);
      for (const l of b.lines) L.push(`  - ${l.text}${l.note ? `: ${l.note}` : ''}`);
    }
    L.push('');
  }
  L.push('## Traffic', '', ...m.wires.map((w) => `- ${w.from} to ${w.to}: ${w.says}`), '');
  L.push('## Needs an admin', '', ...(m.needs.length ? m.needs.map((x, i) => `${i + 1}. ${x.tone}: ${x.title}. ${x.detail}${x.act ? ` Fix at ${x.act.href}: ${x.result}.` : ''}`) : ['nothing']), '');
  L.push('## Changed by people', '', ...m.changes.map((c) => `- ${c.at} ${c.who} ${c.what}${c.target ? ` ${c.target}` : ''}${c.undo ? ` (undo: POST ${c.undo.url})` : ''}`), m.apart);
  return `${L.join('\n')}\n`;
}

export async function hubThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const text = hubText(await model(ctx, p));
  return { address: HUB_ADDRESS, version: (await sha256(text)).slice(0, 16), text };
}

export async function hubOutline(ctx: AppContext, p: Principal): Promise<string[]> {
  const m = await model(ctx, p);
  const n = (title: string, x: number | string) => `${HUB_ADDRESS}#${slug(title)}  ${x}`;
  return [
    `${HUB_ADDRESS}  the Control room: the hub as a map of what comes in, what it does, what goes out, and who runs it; vantage_read ${HUB_ADDRESS}#<section>`,
    n('Sprout', m.sprout.on ? `${m.sprout.trouble ?? 'no problem open'}; its own pages are at admin/sprout` : 'off'),
    ...COLUMNS.map((c) => n(COLUMN_WORD[c], m.boxes.filter((b) => b.col === c).map((b) => `${b.title} ${b.n}${b.tone === 'bad' || b.tone === 'warn' ? ` (${b.tone})` : ''}`).join(', '))),
    n('Traffic', m.wires.length),
    n('Needs an admin', m.needs.length),
    n('Changed by people', m.changes.length),
  ];
}
