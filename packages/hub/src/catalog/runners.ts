/**
 * What runs on its own in one organization, as catalog inventory (VAN-3021,
 * ORC-0062): each named agent, routine, job install, connector, and
 * publication, keyed as `inventory.ts` keys the workspaces, documents,
 * kinds, items, and delegations they relate to. A job install in a
 * personal workspace travels; a connector or a publication there does
 * not, since it is what the workspace holds. A thing of another system
 * (a person, an agent template, a model) is a field holding its key, which
 * the estate's relation rules join.
 */
import type { Db } from '../db/db.ts';
import type { Trigger } from '../tracking/routine.ts';
import { triggerText } from '../tracking/routine-text.ts';
import type { InstallPerson, JobTrigger } from '../jobs/install.ts';
import type { InstallBudget } from '../jobs/budget.ts';
import { PREFIX } from './kinds.ts';
import { kept, withIds, type Entity } from './inventory.ts';


function jobTrigger(t: JobTrigger): string {
  if (t.on === 'live') return "nothing: Sprout calls its tools";
  if (t.on === 'stale') return 'stale work, once for each change';
  if (t.on === 'plan') return "a plan's graph, once for each set of work in a draft and once when a running plan stops";
  if (t.on === 'released') return 'released work nobody closed, once for each release';
  if (t.on === 'intake') return 'requests from another hub that no item here answers, once for each';
  if (t.on === 'showcase') return 'a done item owed its showcase, once the work under it rests';
  if (t.on === 'triage') return t.itself ? 'each new request, by itself' : 'each request a person sends it';
  if (t.on === 'review') return 'a sampled run of a job Vantage ships, to grade';
  if (t.on === 'turns') return 'finished turns, once a conversation goes quiet';
  if (t.on === 'journal') return 'a journal day saved';
  if (t.on === 'schedule') return `schedule ${t.cron}`;
  if (t.on === 'nightly') return `each night at ${t.at}, its person's time${t.each ? '' : ', when their journal changed'}`;
  if (t.on === 'times') return t.each ? 'each time its person picked' : 'the times its person picked, when something changed';
  return `item events ${t.events.join(', ')}${t.kinds?.length ? ` on ${t.kinds.join(', ')}` : ''}`;
}

/** Every agent, routine, install, connector, and publication one organization holds, in a stable order. */
export async function runnersOf(db: Db, orgId: string, hub: string): Promise<Entity[]> {
  const org = (await db.query<{ slug: string }>('select slug from orgs where id = $1', [orgId]))[0]?.slug;
  if (!org) return [];
  const k = (...parts: (string | number)[]): string => [org, ...parts].join('/');
  const at = (path: string): string => `${hub}${path}`;
  const out: Entity[] = [];
  const email = new Map((await db.query<{ id: string; email: string | null }>('select id, email from users where org_id = $1', [orgId])).map((u) => [u.id, u.email ?? u.id]));
  const who = (id: string | null): string | null => (id ? (email.get(id) ?? id) : null);

  const installs = await db.query<{ id: string; slug: string; template: string; mode: string; acts: string; model: string | null; budget: InstallBudget | null; guidance: string; trigger: JobTrigger; on_by: string | null; people: InstallPerson[]; request: string | null; installed_by: string; request_open: boolean }>(
    `select i.id, w.slug, i.template, i.mode, i.acts, i.model, i.budget, i.guidance, i.trigger, i.on_by, i.people, i.request, i.installed_by,
            exists (select 1 from item_keys rk join items r on r.id = rk.item_id join workspaces rw on rw.id = r.workspace_id where rk.org_id = i.org_id and rk.key = i.request and rw.kind = 'team' and rw.disabled_at is null) as request_open
       from job_installs i join workspaces w on w.id = i.workspace_id
      where i.org_id = $1 and i.removed_at is null and w.disabled_at is null order by i.id`,
    [orgId],
  );
  const templates = new Set(installs.map((i) => i.template));

  const agents = await db.query<{ id: string; name: string; user_id: string; client: string; host: string | null }>('select id, name, user_id, client, host from agents where org_id = $1 and revoked_at is null order by name, id', [orgId]);
  for (const a of agents) {
    out.push({ blueprint: `${PREFIX}agent`, key: k('agent', a.id), title: a.name, fields: kept({ person: who(a.user_id), client: a.client, host: a.host, template: templates.has(a.name) ? a.name : null, url: at('/settings/tokens') }), relations: {} });
  }

  // A routine names its kind by its address or by a code that was its prefix; the catalog keys a kind by its id, which no rename moves.
  const kinds = new Map<string, string>();
  for (const x of await db.query<{ id: string; address: string; code: string | null }>("select ik.id, ik.address, kc.code from item_kinds ik join workspaces w on w.id = ik.workspace_id left join key_codes kc on kc.kind_id = ik.id where ik.org_id = $1 and w.kind = 'team' and w.disabled_at is null", [orgId])) {
    kinds.set(x.address, x.id);
    if (x.code) kinds.set(x.code, x.id);
  }
  const routines = await db.query<{ number: number; name: string; delegation: number; trigger: Trigger; handout: string; pack: number; paused: boolean; ended: boolean; made_by: string }>(
    'select r.number, r.name, d.number as delegation, r.trigger, r.handout, r.pack, r.paused, r.ended_at is not null as ended, r.made_by from routines r join standing_delegations d on d.id = r.delegation_id where r.org_id = $1 order by r.number',
    [orgId],
  );
  for (const r of routines) {
    const named = r.trigger.on === 'moved' ? (kinds.get(r.trigger.kind) ?? kinds.get(r.trigger.kind.toUpperCase())) : undefined;
    const kind = named ? k('kind', named) : null;
    out.push({
      blueprint: `${PREFIX}routine`,
      key: k('routine', r.number),
      title: `routines/${r.number}: ${r.name}`,
      fields: kept({ number: r.number, on: r.trigger.on, trigger: triggerText({ trigger: r.trigger }), handout: r.handout === 'pack' ? `a pack of ${r.pack}` : 'one item a run', state: r.ended ? 'ended' : r.paused ? 'paused' : 'on', made_by: who(r.made_by), url: at('/settings/tokens#delegations') }),
      relations: { delegation: k('delegation', r.delegation), kind },
    });
  }

  for (const i of installs) {
    const on = i.mode === 'personal' ? i.people.some((x) => x.on) : i.on_by !== null;
    const turnedOn = i.mode === 'personal' ? i.people.filter((x) => x.on).map((x) => who(x.by)) : [who(i.on_by)];
    out.push({
      blueprint: `${PREFIX}install`,
      key: k('install', i.id),
      title: `${i.template} in ${i.slug}`,
      fields: kept({
        template: i.template,
        mode: i.mode,
        acts: i.acts,
        model: i.model,
        budget: i.budget?.amount ?? null,
        budget_per: i.budget?.per ?? null,
        guidance: i.guidance,
        trigger: jobTrigger(i.trigger),
        on,
        installed_by: who(i.installed_by),
        people: i.people.map((x) => who(x.user)),
        on_for: i.people.filter((x) => x.on).map((x) => who(x.user)),
        turned_on_by: [...new Set(turnedOn.flatMap((x) => (x ? [x] : [])))].sort(),
        url: at('/settings/jobs'),
      }),
      relations: { workspace: k(i.slug), request: i.request && i.request_open ? k(i.request) : null },
    });
  }

  const sources = await db.query<{ slug: string; name: string; connector: string; wslug: string; every_minutes: number | null; enabled: boolean; approval: string }>(
    "select s.slug, s.name, s.connector, w.slug as wslug, s.every_minutes, s.enabled, s.approval from sources s join workspaces w on w.id = s.workspace_id where s.org_id = $1 and w.kind = 'team' and w.disabled_at is null order by w.slug, s.slug",
    [orgId],
  );
  for (const s of sources) {
    out.push({
      blueprint: `${PREFIX}connector`,
      key: k(s.wslug, 'connector', s.slug),
      title: s.name,
      fields: kept({ slug: s.slug, system: s.connector, schedule: s.every_minutes ? `every ${s.every_minutes} minutes` : null, enabled: s.enabled, approval: s.approval, url: at(`/w/${encodeURIComponent(s.wslug)}`) }),
      relations: { workspace: k(s.wslug) },
    });
  }

  const publications = await db.query<{ id: string; name: string; wslug: string; dslug: string | null; target: string; formats: string[]; trigger: { kind?: string }; audience: string; enabled: boolean; approval: string }>(
    "select p.id, p.name, w.slug as wslug, d.slug as dslug, p.target, p.formats, p.trigger, p.audience, p.enabled, p.approval from publications p join workspaces w on w.id = p.workspace_id left join documents d on d.id = p.document_id where p.org_id = $1 and w.kind = 'team' and w.disabled_at is null order by w.slug, p.id",
    [orgId],
  );
  for (const p of publications) {
    out.push({
      blueprint: `${PREFIX}publication`,
      key: k(p.wslug, 'publication', p.id),
      title: p.name,
      // A bundle's site names no document; it is listed under its workspace.
      fields: kept({ system: p.target, formats: p.formats, on: p.trigger.kind ?? null, audience: p.audience, enabled: p.enabled, approval: p.approval, url: at(`/w/${encodeURIComponent(p.wslug)}${p.dslug ? `/${encodeURIComponent(p.dslug)}` : ''}`) }),
      relations: { workspace: k(p.wslug), ...(p.dslug ? { document: k(p.wslug, p.dslug) } : {}) },
    });
  }
  return out.map(withIds);
}
