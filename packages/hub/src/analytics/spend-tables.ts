/**
 * What AI cost, as tables for an estate's Orrery: building beside talking,
 * by workspace and person a week, and in all a day, with what an AI
 * gateway counted that no agent reported. Building stands on the
 * workspace that pays for it and the rest on none, so what stands on none
 * is only for a reader of the whole estate, and it names its person where
 * the organization as a whole shares its numbers by person.
 */
import { timeZone } from '../day.ts';
import { AI_SPEND } from '../money/ai-spend.ts';
import type { TableDef } from './tables.ts';

/** What stands on no workspace, as `f.workspace_id` reads it here. */
export const NO_SPACE = '';

/** SQL: what was spent in the shape every table's condition reads, on the estate's days, kept to the days from `from` to before `to` before they are joined. */
export const spendFacts = (from: string, to: string): string => `(select s.org_id, s.user_id, s.kind, s.usd, s.run, s.by_token, 'spend' as fact, coalesce(s.workspace_id, '${NO_SPACE}') as workspace_id, w.name as space,
    (s.at at time zone '${timeZone().replaceAll("'", "''")}')::date as day, coalesce(w.scope, (select r.id from scopes r where r.org_id = s.org_id and r.parent is null order by r.id limit 1)) as scope
  from ${AI_SPEND} s left join workspaces w on w.id = s.workspace_id
  where s.at >= ${from}::date - 1 and s.at < ${to}::date + 2) f`;

const usd = (when = ''): string => `coalesce(round(sum(f.usd)${when ? ` filter (where ${when})` : ''}, 2), 0)`;

export const SPEND_TABLES: readonly TableDef[] = [
  {
    id: 'vantage_spend_weekly',
    byPerson: true,
    noSpace: true,
    title: 'AI spend by week, space, and person',
    about: 'What AI cost a week, in US dollars at list price, by the space that pays for building, the person, and whether it was building or talking: what of it was paid by the token, and how many agent runs. Talking is chats and planning. Not reported is what the AI gateway counted that no agent said the use of. Neither stands on a space.',
    columns: [
      { id: 'week', title: 'Week', type: 'datetime' },
      { id: 'kind', title: 'Building or talking', type: 'string' },
      { id: 'space', title: 'Space', type: 'string' },
      { id: 'person', title: 'Person', type: 'string' },
      { id: 'usd', title: 'US dollars', type: 'number' },
      { id: 'usd_by_token', title: 'Paid by the token, US dollars', type: 'number' },
      { id: 'runs', title: 'Runs', type: 'number' },
      { id: 'name', title: 'Name', type: 'string' },
      { id: 'building', title: 'Building, US dollars', type: 'number' },
      { id: 'talking', title: 'Talking, US dollars', type: 'number' },
      { id: 'unreported', title: 'Not reported, US dollars', type: 'number' },
    ],
    sql: (where, person) => `select to_char(date_trunc('week', f.day::timestamp), 'YYYY-MM-DD') as week, f.kind, coalesce(f.space, case f.kind when 'building' then 'In no space' when 'talking' then 'Talking' else 'Not reported' end) as space,
        case when ${person} then coalesce(u.email, u.display_name, u.subject) end as person, ${usd()} as usd, ${usd("f.by_token")} as usd_by_token, count(distinct f.run) as runs,
        case when ${person} then coalesce(u.display_name, u.email, u.subject) else 'Not shown by name' end as name, ${usd("f.kind = 'building'")} as building, ${usd("f.kind = 'talking'")} as talking, ${usd("f.kind = 'unreported'")} as unreported
      from ${spendFacts('$1', '$2')} left join users u on u.id = f.user_id
      where f.day >= $1::date and f.day < $2::date and ${where} group by 1, 2, 3, 4, 8 having sum(f.usd) > 0 order by 1 desc, 5 desc, 3, 4`,
  },
  {
    id: 'vantage_spend_totals',
    noSpace: true,
    title: 'AI spend by week',
    about: 'What AI cost each week, in US dollars at list price: building, talking, what no agent reported, all of it, and what part of it was talking.',
    columns: [
      { id: 'week', title: 'Week', type: 'datetime' },
      { id: 'building', title: 'Building, US dollars', type: 'number' },
      { id: 'talking', title: 'Talking, US dollars', type: 'number' },
      { id: 'usd', title: 'US dollars', type: 'number' },
      { id: 'talking_part', title: 'Talking, percent of all', type: 'number' },
      { id: 'unreported', title: 'Not reported, US dollars', type: 'number' },
    ],
    sql: (where) => `select to_char(date_trunc('week', f.day::timestamp), 'YYYY-MM-DD') as week, ${usd("f.kind = 'building'")} as building, ${usd("f.kind = 'talking'")} as talking, ${usd()} as usd,
        round(100 * coalesce(sum(f.usd) filter (where f.kind = 'talking'), 0) / sum(f.usd), 1) as talking_part, ${usd("f.kind = 'unreported'")} as unreported
      from ${spendFacts('$1', '$2')} where f.day >= $1::date and f.day < $2::date and ${where} group by 1 having sum(f.usd) > 0 order by 1 desc`,
  },
  {
    id: 'vantage_spend_daily',
    noSpace: true,
    title: 'AI spend by day',
    about: 'What AI cost each day, in US dollars at list price: building, talking, what no agent reported, and all of it.',
    columns: [
      { id: 'day', title: 'Day', type: 'datetime' },
      { id: 'building', title: 'Building, US dollars', type: 'number' },
      { id: 'talking', title: 'Talking, US dollars', type: 'number' },
      { id: 'usd', title: 'US dollars', type: 'number' },
      { id: 'unreported', title: 'Not reported, US dollars', type: 'number' },
    ],
    sql: (where) => `select to_char(f.day, 'YYYY-MM-DD') as day, ${usd("f.kind = 'building'")} as building, ${usd("f.kind = 'talking'")} as talking, ${usd()} as usd, ${usd("f.kind = 'unreported'")} as unreported
      from ${spendFacts('$1', '$2')} where f.day >= $1::date and f.day < $2::date and ${where} group by 1 order by 1 desc`,
  },
];
