/**
 * The Friction room as text (VAN-3196): `friction#hub`, the section a
 * reader of the room gets under their own score. The room's numbers, what
 * to tune first with the call each takes, each kind of card, and what the
 * hub did by itself. Numbers by person are there only for a reader who
 * may see them (VAN-3094).
 */
import { FRICTION_ROOM, type FrictionRoomModel, type RoomAct } from './friction-room.ts';

/** The most rows a table of the section holds; the page lists the rest. */
const ROWS = 20;

const actWords = (a: RoomAct | undefined): string => (!a ? '' : a.kind === 'finder' ? ` To do it: POST /api/v1/admin/finders/${a.finder}/${a.to}.` : ` Its setting: ${a.href}.`);
const rest = (n: number, what: string): string[] => (n > ROWS ? ['', `${n - ROWS} more ${what}: the page ${FRICTION_ROOM} lists every one.`] : []);

export function frictionRoomText(m: FrictionRoomModel): string {
  const L: string[] = ['## Hub', '', `${m.lead} The last ${m.window} days, in ${m.zone}.`, ''];
  for (const t of m.tiles) L.push(`- ${t.n} ${t.what}${t.note ? ` (${t.note})` : ''}.`);
  L.push('', 'Tune these first:', '', ...(m.tune.length ? m.tune.map((t) => `- ${t.title} ${t.line}${actWords(t.act)}`) : ['Nothing stands out in these days.']));
  L.push('', `Friction points, everyone's summed${m.points.some((p) => p.worse) ? '; worse than when named is marked' : ''}:`, '', '| Point | What it costs | Today | A day, last 7 days | Trend | Target | When named |', '|---|---|---|---|---|---|---|');
  for (const p of m.points) L.push(`| ${p.slug} | ${p.costs} | ${p.today} | ${p.week} | ${p.worse ? 'worse than when named' : p.trend} | ${p.target} | ${p.start} on ${p.startDay} |`);
  L.push('', 'Each kind of card, and the setting that makes it:', '');
  if (m.kinds.length) {
    L.push('| Card | Group | Cards | People | Acted on | Middle wait | Setting |', '|---|---|---|---|---|---|---|');
    for (const k of m.kinds.slice(0, ROWS)) L.push(`| ${k.what} | ${k.group} | ${k.open} | ${k.people} | ${k.acted} | ${k.wait} | ${k.setting.words} |`);
    L.push(...rest(m.kinds.length, 'kinds'));
  } else L.push('No cards counted yet.');
  if (m.corrections) {
    L.push('', `What people correct Sprout on: ${m.corrections.line}`, '');
    if (m.corrections.rows.length) {
      L.push('| Kind | Times | The 30 days before | Thumbs down | What was wrong, and what people wanted |', '|---|---|---|---|---|');
      for (const k of m.corrections.rows.slice(0, ROWS)) L.push(`| ${k.what} | ${k.times} | ${k.before} | ${k.downs} | ${k.said.join(' ').replaceAll('|', '/')} |`);
      L.push(...rest(m.corrections.rows.length, 'kinds'));
    }
  }
  if (m.persons) {
    L.push('', 'People, the most cards that are not theirs to do first:', '', '| Person | Teams | Truly need them | Their own move | Not theirs to do | Questions per 100 |', '|---|---|---|---|---|---|');
    for (const p of m.persons.slice(0, ROWS)) L.push(`| ${p.name} | ${p.teams || 'none'} | ${p.real} | ${p.gate} | ${p.upkeep} | ${p.rate} |`);
    L.push(...rest(m.persons.length, 'people'));
  }
  if (m.finders?.length) {
    L.push('', 'Upkeep finders (turn one off or on with POST /api/v1/admin/finders/<id>/off or /on):', '', '| Finder | Id | Made | Acted on | Dismissed | Ignored | Open | Runs |', '|---|---|---|---|---|---|---|---|');
    for (const f of m.finders) L.push(`| ${f.about} | ${f.id} | ${f.made} | ${f.acted} | ${f.dismissed} | ${f.ignored} | ${f.open} | ${f.off ?? 'on'} |`);
  }
  L.push('', 'What the hub did by itself:', '', ...m.did.lines.map(([what, n]) => `- ${what}: ${n}`));
  return `${L.join('\n')}\n`;
}
