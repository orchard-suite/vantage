/** What stops a mistake before it reaches someone, what is kept of a conversation, and who changed what here. */
import { dayOf } from '../../day.ts';
import { memberNames } from '../../sprout/members.ts';
import { recordsSettings } from '../../sprout/records.ts';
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
  const readers = await memberNames(db, p.orgId, records.readers.map((id) => ({ kind: 'user' as const, id })));
  const done = settled(drafts);
  const kept = records.mode === 'records';
  const noWeb = webRoute(ctx.config);
  const chips: Act = {
    kind: 'chips',
    chips: s.web.block.map((site) => ({ text: site, ...(a.acts ? { take: { method: 'PATCH' as const, url: SETTINGS, body: setting('web.block', s.web.block.filter((x) => x !== site)), confirm: `Let Sprout open ${site} again?` } } : {}) })),
    ...(a.acts ? { add: { label: 'Add a site', form: { says: 'A site by its host, such as example.com. Its subdomains go with it.', method: 'POST', url: `${API}/sites`, fields: [{ kind: 'text', id: 'site', label: 'Site', needed: true, max: 253 }], save: 'Block it' } } } : {}),
  };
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
      ...when(noWeb || !s.web.on, row('Search and read the web', noWeb ? `Off, and it stays off: ${noWeb}.` : 'Off for everyone.', ...(noWeb ? [pill('Off', 'quiet')] : [toggle('Search and read the web', 'web.on', s.web.on, { fixed: !a.acts })]))),
      ...when(s.web.allow.length, row('Opens only these', undefined, { kind: 'chips', chips: s.web.allow.map((text) => ({ text })) })),
      row('Never opens', s.web.block.length ? undefined : 'No site is blocked yet.', chips),
    ]),
    section('kept', 'Conversations', [
      row(kept ? 'Kept as records' : 'Private to each person', kept ? 'Named readers may look, and say why. Every look is logged.' : 'Nobody else can open one. Not an admin, not you.', {
        kind: 'pick',
        label: 'How conversations are kept',
        options: ([['private', 'Private', 'Make conversations private again? What is kept as a record already stays as one until its days are over.'], ['records', 'Kept as records', 'Keep conversations as records from now on? Everyone is told. One begun before stays private.']] as const).map(([mode, label, confirm]) => ({ label, on: records.mode === mode, ...(a.platform ? { call: { method: 'PATCH' as const, url: SETTINGS, body: setting('records.mode', mode), confirm } } : {}) })),
      }),
      ...when(kept, row('Who may read them', records.readers.length ? `${count(records.readers.length)} ${records.readers.length === 1 ? 'person' : 'people'}, each named by a Platform admin.` : 'Nobody is named yet, so nobody can.', ...when<Act>(a.platform, { kind: 'form', label: 'Change', form: { says: 'Being an admin is not enough to read one.', method: 'PATCH', url: SETTINGS, into: 'set', fields: [{ kind: 'who', id: 'records.readers', label: 'Readers', value: readers.map((m) => ({ ref: m.ref, name: m.name })), from: ['person'], none: 'Nobody' }], save: 'Save' } }))),
      row('Kept for', 'Then deleted, with their history', { kind: 'value', label: 'Days a conversation is kept', text: days(keep), ...(a.platform ? { form: { says: 'Counted from the last time its person touched it.', method: 'PATCH' as const, url: SETTINGS, into: 'set', fields: [{ kind: 'number' as const, id: 'keep_days', label: 'Days', value: keep, min: 1, max: 3650, step: 1, unit: 'days' }], save: 'Save' } } : {}) }),
      ...when(!kept, row('Kept as records means', 'A named reader may look, says why, and every look is logged. Only a Platform admin turns this on.', pill('Platform admin', 'quiet'))),
    ]),
    section(
      'changes',
      'Who changed what here',
      changes.length ? changes.map((c) => row(`${c.who} ${c.did}`, dayWords(dayOf(c.at)), ...when<Act>(c.undo, { kind: 'call', label: 'Undo', method: 'POST', url: `${API}/changes/${encodeURIComponent(c.id)}/undo`, confirm: 'Put back what was there before this change?' }))) : [{ kind: 'words', text: 'Nothing was changed yet.', quiet: true }],
      { acts: [link('All changes', '/admin/changes')] },
    ),
  ];
  return { title: 'Safety and records', says: 'What stops a mistake, and what is kept.', acts: [], blocks, ...(kept && a.platform ? await roster(a, 'person') : {}) };
};
