/**
 * The preview hub's Your Sprout (VAN-5096, VAN-5097): Ada's cards with
 * answers, a question her organization added, her writing voice with three
 * groups, what a study found and still asks, and the voices the Platform
 * team and the organization publish in.
 */
import { DEFAULT_ORG } from '../packages/hub/src/auth/authenticate.ts';
import { requireWorkspace } from '../packages/hub/src/authz.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import { PERSON_START, TEAM_START, type PersonVoice } from '../packages/hub/src/voice/model.ts';
import { suggest } from '../packages/hub/src/voice/suggestions.ts';

type Call = (method: string, path: string, body?: unknown) => Promise<unknown>;

const ANSWERS = {
  about: { role: 'Leads the Platform team, which runs the store systems.', boss: [{ name: 'Sam Sample', email: 'sam@example.com' }] },
  talk: { length: 'short', first: 'answer', form: 'sentences', next: 'on', push: 'on', humor: 'off', sources: 'on' },
  mail: { people: [{ name: 'Sam Sample', email: 'sam@example.com', note: 'manager' }, { name: 'Bob', email: 'bob@example.com' }, { name: 'Cy', email: 'cy@example.com' }], directors: true, direct: true, newsletters: true, meetings: true, noise: 'Payment reminders. Accounting owns them.' },
  work: { vantage: true, readers: [{ name: 'Sam Sample' }, { name: 'Dee' }] },
  week: { days: { mon: 'home', tue: 'office', wed: 'office', thu: 'office', fri: 'home' } },
};

export async function seedYourSprout(t: TestApp, ada: Principal, call: Call, space: string): Promise<void> {
  await call('PUT', '/admin/sprout-form', { off: [], everyone: ['sources'], questions: [{ id: 'q-orders', card: 'about', kind: 'switch', label: 'I approve purchase orders', writes: 'This person approves purchase orders. They do not create them.' }] });
  for (const [card, answers] of Object.entries(ANSWERS)) await call('PUT', `/me/sprout/cards/${card}`, { answers });
  const people = [[{ name: 'Bob', email: 'bob@example.com' }, { name: 'Cy', email: 'cy@example.com' }], [{ name: 'Dee', email: 'dee@example.com' }], []];
  const voice: PersonVoice = { ...PERSON_START, rules: ['Short sentences', 'Contractions', 'No em dashes', 'No semicolons', 'Never offers my time'], text: 'Always open with a first name.', groups: PERSON_START.groups.map((g, i) => ({ ...g, people: people[i] ?? [] })), styles: [{ id: 'status-report', name: 'Status report', when: 'The weekly status mail', text: 'Three parts: what shipped, what is next, what I need.' }] };
  await call('PUT', '/me/sprout/voice', { voice, base: 0 });
  const db = t.ctx.db;
  const me = { kind: 'person', userId: ada.userId } as const;
  const seen = [1, 2, 3].map((i) => ({ label: `Message ${i}`, url: `https://mail.example.com/${i}` }));
  await suggest(db, DEFAULT_ORG, me, 'study', [
    { kind: 'change', section: 'text', body: { title: 'Greetings', before: 'Always open with a first name.', after: 'Open with a first name to start a thread. Skip it on a quick reply.' }, evidence: { line: 'Seen in 148 of 190 quick replies since June.', seen } },
    { kind: 'shift', section: 'text', body: { title: 'Your voice changed around March', when: 'March 2026', before: 'Write a full paragraph with the background first.', after: 'Write one or two lines and stop.', samples: { before: 'Following on from our talk, I have gone through the plan and set out below where each part stands.', after: 'Plan is good. Two notes below.' } }, evidence: { line: 'Your mail got shorter, and it stayed that way.' } },
    { kind: 'human', section: 'text', body: { before: 'I wanted to reach out regarding the timeline.', after: 'Quick question on the timeline.' }, evidence: { line: 'You sent this kind of line 22 times. All 22 look like AI drafts.' } },
    { kind: 'place', section: 'group:peers', body: { person: { name: 'Robin Vale', email: 'robin@example.com' }, group: 'peers', like: 'You write to Robin the way you write to Bob: short, no greeting, jokes.' }, evidence: { seen } },
    { kind: 'pick', section: 'group:leaders', body: { group: 'leaders', ask: 'Which one sounds like you, to a leader?', options: [{ dials: { formal: 80, guarded: 80, humor: 5 }, text: 'The rollout moves to March 10. Two sites need new wiring first.' }, { dials: { formal: 60, guarded: 60, humor: 10 }, text: "We're moving the rollout to March 10. Two sites need wiring, and I'd rather do it right." }] } },
  ]);
  const found = { since: '2025-03-04T14:00:00Z', mail: 1100, chat: 905, made: { edited: 210, typed: 1320, asis: 305, ai: 170 }, groups: [{ id: 'peers', name: 'Close peers', count: 540, clear: true }, { id: 'leaders', name: 'Leaders', count: 38, clear: false }, { id: 'everyone', name: 'Everyone else', count: 930, clear: true }], asks: 2 };
  await db.query("insert into voice_studies (id, org_id, user_id, asked_by, state, found, ended_at) values ('vst_preview', $1, $2, $2, 'done', $3::jsonb, now())", [DEFAULT_ORG, ada.userId, JSON.stringify(found)]);
  await call('PUT', '/admin/voice', { voice: { ...TEAM_START, sound: 'Company name in lower case. No em dashes. Times in Central.' }, base: 0 });
  await call('PUT', `/workspaces/${space}/voice`, { voice: { ...TEAM_START, sound: 'Plain and sure. "We" means the team. Results first, then how.', never: 'Jokes about people. Sales words. A number with no source.', kinds: { docs: 'Open with the background. Steps first. One job a page.', blog: 'The result in the title. Before and after. A little warmth.', news: 'What changed, who it is for, what to do. Under 150 words.' } }, base: 0 });
  const ws = await requireWorkspace(db, ada, space, 'viewer');
  await suggest(db, DEFAULT_ORG, { kind: 'space', ws }, 'study', [{ kind: 'change', section: 'kind:docs', body: { title: 'How a page opens', before: 'Open with the background.', after: 'Open with what the reader can do now.' }, evidence: { line: 'Three people on the team made this same edit to 5 drafts.' } }]);
}
