/** What stops a mistake before it reaches someone, what is kept of a conversation, and who changed what here. */
import { dayOf } from '../../day.ts';
import { memberNames } from '../../sprout/members.ts';
import { recordsSettings, recordsText, type RecordsText } from '../../sprout/records.ts';
import { retentionDays } from '../../sprout/retention.ts';
import { dayWords } from '../../sprout/rollout.ts';
import { webRoute } from '../../sprout/web.ts';
import { WEB_APP } from '../../sprout/watch/act-name.ts';
import { link, pill, row, section, when, type Act, type Block } from './blocks.ts';
import { changesOf } from './changes.ts';
import { draftsIn, settled } from './drafts.ts';
import { appTitles, count, lastDays, share } from './facts.ts';
import { API, roster, SETTINGS, setting, toggle, type Page } from './page-kit.ts';
import { startOf } from './trouble.ts';

/** What must not be deleted, whatever the days say: each hold, whose it is, and the matter it is for. Only a Platform admin sees whose. */
function holdsSection(holds: RecordsText['holds'], platform: boolean, name: ReadonlyMap<string, string>): Block {
  const span = (h: RecordsText['holds'][number]): string => (h.from && h.to ? `, from ${dayWords(h.from)} to ${dayWords(h.to)}` : h.from ? `, since ${dayWords(h.from)}` : h.to ? `, begun by ${dayWords(h.to)}` : '');
  const rows = platform
    ? holds.map((h, i) => row(`${h.person ? (name.get(h.person) ?? h.person) : 'Everyone'}${span(h)}`, h.why, { kind: 'call', label: 'Take it off', method: 'PATCH', url: SETTINGS, body: setting('records.holds', holds.filter((_, x) => x !== i)), confirm: 'Take this hold off? What it kept is deleted when its days are over.' }))
    : [];
  return section('holds', 'Holds', rows.length ? rows : [{ kind: 'words', text: holds.length ? `${count(holds.length)} ${holds.length === 1 ? 'hold' : 'holds'}. Only a Platform admin sees whose.` : 'None. A hold keeps conversations from being deleted, for a matter you name.', quiet: true }], {
    says: 'Nothing a hold covers is deleted until you take the hold off.',
    acts: when<Act>(platform, {
      kind: 'form',
      label: 'Add a hold',
      form: { says: 'It covers the conversations kept as records. With nobody picked, it covers everyone.', method: 'POST', url: `${API}/holds`, fields: [{ kind: 'who', id: 'who', label: 'Whose conversations', value: [], from: ['person'], none: "Everyone's" }, { kind: 'date', id: 'from', label: 'From the day' }, { kind: 'date', id: 'to', label: 'To the day' }, { kind: 'text', id: 'why', label: 'What it is for', needed: true, max: 300 }], save: 'Hold them' },
    }),
  });
}

export const safetyPage: Page = async (a) => {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const week = lastDays(7);
  const [drafts, stopped, records, keep, title] = await Promise.all([
    draftsIn(db, p.orgId, week),
    db.query<{ sites: number; access: number }>("select count(*) filter (where app = $3)::int as sites, count(*) filter (where app <> $3)::int as access from sprout_tool_fails where org_id = $1 and at >= $2 and kind = 'denied'", [p.orgId, startOf(week.from), WEB_APP]).then((r) => r[0]!),
    recordsSettings(db, p.orgId),
    retentionDays({ db }, p.orgId),
    appTitles(db, p.orgId),
  ]);
  const changes = await changesOf(ctx, p, title);
  const named = await memberNames(db, p.orgId, [...new Set([...records.readers, ...records.holds.flatMap((h) => (h.user_id ? [h.user_id] : []))])].map((id) => ({ kind: 'user' as const, id })));
  const readers = named.filter((m) => records.readers.includes(m.member.id));
  const done = settled(drafts);
  const kept = records.mode === 'records';
  const { holds } = await recordsText(db, p.orgId, records);
  const noWeb = webRoute(ctx.config);
  const sites = (list: 'allow' | 'block', o: { readonly says: string; readonly save: string; readonly take: (site: string, last: boolean) => string }): Act => ({
    kind: 'chips',
    chips: s.web[list].map((site) => ({ text: site, ...(a.acts ? { take: { method: 'PATCH' as const, url: SETTINGS, body: setting(`web.${list}`, s.web[list].filter((x) => x !== site)), confirm: o.take(site, s.web[list].length === 1) } } : {}) })),
    ...(a.acts ? { add: { label: 'Add a site', form: { says: o.says, method: 'POST', url: `${API}/sites`, base: { list }, fields: [{ kind: 'text', id: 'site', label: 'Site', needed: true, max: 253 }], save: o.save } } } : {}),
  });
  const only = sites('allow', {
    says: `A site by its host, such as example.com. Its subdomains go with it.${s.web.allow.length ? '' : ' From the first one on, Sprout opens the sites listed here and no other.'}`,
    save: 'Add it',
    take: (site, last) => (last ? `Take ${site} away? It is the last one, so Sprout may then open any site you did not block.` : `Take ${site} away? Sprout opens it no more.`),
  });
  const never = sites('block', { says: 'A site by its host, such as example.com. Its subdomains go with it.', save: 'Block it', take: (site) => `Let Sprout open ${site} again?` });
  const days = (n: number): string => `${count(n)} ${n === 1 ? 'day' : 'days'}`;
  const blocks: Block[] = [
    {
      kind: 'stats',
      stats: [
        { label: 'Waited for a yes', value: count(drafts.held), says: 'This week' },
        { label: 'Person said no', value: count(drafts.thrown), says: done ? `${share(drafts.thrown, done)} of them` : 'None settled yet' },
        { label: 'Blocked sites', value: count(stopped.sites), says: 'Tried and stopped' },
        { label: 'Past their access', value: count(stopped.access), says: 'Tried and stopped' },
      ],
    },
    section('before', 'Before it reaches someone else', [row('Send mail, post a message, invite people', 'The person always presses Send.', pill('Always on', 'ok')), row('After it reads the web', 'Anything it sends waits, even inside a job.', pill('Always on', 'ok'))]),
    section('web', 'The web', [
      row('Search and read the web', noWeb ? `Off, and it stays off: ${noWeb}.` : s.web.on ? 'On for everyone who may use the web in Sprout.' : 'Off for everyone.', noWeb ? pill('Off', 'quiet') : toggle('Search and read the web', 'web.on', s.web.on, { fixed: !a.acts })),
      row('Opens only these', s.web.allow.length ? undefined : 'No list, so it may open any site that is not blocked.', only),
      row('Never opens', s.web.block.length ? undefined : 'No site is blocked yet.', never),
    ]),
    section('kept', 'Conversations', [
      row(kept ? 'Kept as records' : 'Private to each person', kept ? 'Named readers may look, and say why. Every look is logged.' : 'Nobody else can open one. Not an admin, not you.', {
        kind: 'pick',
        label: 'How conversations are kept',
        options: ([['private', 'Private', 'Make conversations private again? What is kept as a record already stays as one until its days are over.'], ['records', 'Kept as records', 'Keep conversations as records from now on? Everyone is told. One begun before stays private.']] as const).map(([mode, label, confirm]) => ({ label, on: records.mode === mode, ...(a.platform ? { call: { method: 'PATCH' as const, url: SETTINGS, body: setting('records.mode', mode), confirm } } : {}) })),
      }),
      ...when(kept, row('Who may read them', records.readers.length ? `${count(records.readers.length)} ${records.readers.length === 1 ? 'person' : 'people'}, each named by a Platform admin.` : 'Nobody is named yet, so nobody can.', ...when<Act>(a.platform, { kind: 'form', label: 'Change', form: { says: 'Being an admin is not enough to read one.', method: 'PATCH', url: SETTINGS, into: 'set', fields: [{ kind: 'who', id: 'records.readers', label: 'Readers', value: readers.map((m) => ({ ref: m.ref, name: m.name })), from: ['person'], none: 'Nobody' }], save: 'Save' } }))),
      row('Kept for', 'Then deleted, with their history', { kind: 'value', label: 'Days a conversation is kept', text: days(keep), ...(a.platform ? { form: { says: 'Counted from the last time its person touched it.', method: 'PATCH' as const, url: SETTINGS, into: 'set', fields: [{ kind: 'number' as const, id: 'keep_days', label: 'Days', value: keep, min: 1, max: 3650, step: 1, unit: 'days' }], save: 'Save' } } : {}) }),
      ...when(kept, row('Kept at least', records.floor_days ? 'Also when the person deletes it, or the days above are fewer.' : 'No floor yet, so a person may delete one at any time.', { kind: 'value', label: 'The fewest days a conversation is kept', text: days(records.floor_days), ...(a.platform ? { form: { says: 'Counted from the last time its person touched it. With 0 days, a person may delete one at any time.', method: 'PATCH' as const, url: SETTINGS, into: 'set', fields: [{ kind: 'number' as const, id: 'records.floor_days', label: 'Days', value: records.floor_days, min: 0, max: 36_500, step: 1, unit: 'days' }], save: 'Save' } } : {}) })),
      ...when(!kept, row('Kept as records means', 'A named reader may look, says why, and every look is logged. Only a Platform admin turns this on.', pill('Platform admin', 'quiet'))),
    ]),
    ...when(kept, holdsSection(holds, a.platform, new Map(named.map((m) => [m.ref, m.name])))),
    section(
      'changes',
      'Who changed what here',
      changes.length ? changes.map((c) => row(`${c.who} ${c.did}`, dayWords(dayOf(c.at)), ...when<Act>(c.undo, { kind: 'call', label: 'Undo', method: 'POST', url: `${API}/changes/${encodeURIComponent(c.id)}/undo`, confirm: 'Put back what was there before this change?' }))) : [{ kind: 'words', text: 'Nothing was changed yet.', quiet: true }],
      { acts: [link('All changes', '/admin/changes')] },
    ),
  ];
  return { title: 'Safety and records', says: 'What stops a mistake, and what is kept.', acts: [], blocks, ...(kept && a.platform ? await roster(a, 'person') : {}) };
};
