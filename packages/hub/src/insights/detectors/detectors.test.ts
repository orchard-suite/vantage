/** Each detector on fixture facts (VAN-3032): what it finds, what it leaves, and the facts it fingerprints. */
import { describe, expect, test } from 'bun:test';
// The list loads first, as the hub loads it: a detector reaches the write path, which reaches back to the list.
import { DETECTORS } from './index.ts';
import { fingerprint, type Facts } from '../detector.ts';
import { ticketHold } from './ticket-hold.ts';
import { runTrouble, tallyRuns } from './run-trouble.ts';
import { spendRise } from './spend-rise.ts';
import { cameBack } from './came-back.ts';
import { waitRise } from './wait-rise.ts';
import { milestoneLate } from './milestone-late.ts';
import { standardDeparture } from './standard-departure.ts';
import { staleReference } from './stale-reference.ts';
import { doubleKind } from './double-kind.ts';
import { sizeOverrun } from './size-overrun.ts';
import { estimateHigh } from './estimate-high.ts';
import { unusedSetup } from './unused-setup.ts';
import { cardMisses } from './card-misses.ts';
import { gradeLow } from './grade-low.ts';
import { sproutCorrections } from './sprout-corrections.ts';
import { agingWork } from './aging-work.ts';
import { undefinedAcronym } from './undefined-acronym.ts';
import { samePage } from './same-page.ts';
import { darkSpot, SPOTS_EACH } from './dark-spot.ts';
import type { Thing } from '../../estate/measure.ts';

const NONE: Facts = { today: '2026-12-01', stalePages: [], darkSpots: [], undefinedWords: [], sameTexts: [], ticketWaits: [], runs: [], scopeNames: new Map(), spend: [], cameBack: [], waits: [], milestones: [], departures: [], lostStewards: [], stale: [], doubles: [], unused: [], sizes: [], estimates: [], cardMisses: [], health: { roadmaps: [], seamless: [] }, grades: [], frictionWorse: [], corrections: [], codeGaps: [], aging: [], searchMisses: [], helpGaps: [] };
const facts = (x: Partial<Facts>): Facts => ({ ...NONE, ...x });

describe('detectors', () => {
  test('every detector finds nothing in an estate with nothing wrong, and each has its own id', () => {
    for (const d of DETECTORS) expect(d.detect(NONE)).toEqual([]);
    expect(new Set(DETECTORS.map((d) => d.id)).size).toBe(DETECTORS.length);
    expect(DETECTORS.length).toBe(29);
    // A person's load is a fact shown to them, never an insight (VAN-3088).
    expect(DETECTORS.map((d) => d.id)).not.toContain('owner-load');
  });

  test('aging-work: one finding for a scope and kind names each item past the line with its number, and one set aside comes back once twice as many are past it', () => {
    const items = (n: number) => Array.from({ length: n }, (_, i) => ({ key: `SW-${i + 1}`, began: '2026-11-01', passed: '2026-11-10' }));
    const found = (n: number) => agingWork.detect(facts({ aging: [{ scope: 'payments', kind: 'ada/shop-work', name: 'Shop work', parts: false, days: 9, items: items(n) }] }))[0]!;
    expect(found(1)).toMatchObject({ scope: 'payments', title: 'SW-1 has been under way longer than most finished work like it took', evidence: [{ line: 'SW-1 began 2026-11-01 and passed 9 days on 2026-11-10', address: 'SW-1#history' }] });
    expect(found(1).lead).toContain('85 percent took 9 days or less');
    expect(found(2).title).toBe('2 items in Shop work have been under way longer than most finished ones took');
    expect(found(3).facts).toEqual(found(2).facts);
    expect(found(4).facts).not.toEqual(found(2).facts);
    expect(found(31).evidence.at(-1)!.line).toBe('1 more, newer than these');
  });

  test('undefined-acronym and same-page: one finding a space, with where to read each, that ends by itself and comes back only once it has doubled', () => {
    const words = (n: number) => Array.from({ length: n }, (_, i) => ({ word: `CP${i}`, pages: [{ address: 'quay/guide/pages/guide.md', title: 'Guide' }] }));
    const found = (n: number) => undefinedAcronym.detect(facts({ undefinedWords: [{ workspace: 'quay', name: 'Quay', scope: 'payments', words: words(n) }] }))[0]!;
    expect(found(1)).toMatchObject({ subject: 'quay#acronyms', scope: 'payments', title: 'Quay uses a short form it never explains: CP0', evidence: [{ line: 'CP0 is used on Guide', address: 'quay/guide/pages/guide.md' }] });
    expect(found(5).title).toBe('Quay uses 5 short forms it never explains: CP0, CP1, CP2, and more');
    expect(found(5).facts).toEqual(found(4).facts);
    expect(found(25).evidence.at(-1)!.line).toBe('5 more, used on fewer pages');
    const same = samePage.detect(facts({ sameTexts: [{ workspace: 'quay', name: 'Quay', scope: null, groups: [[{ address: 'quay/a/pages/a.md', title: 'Night' }, { address: 'quay/b/pages/b.md', title: 'Night shift' }]] }] }))[0]!;
    expect(same).toMatchObject({ title: 'Quay has 2 pages that say the same thing: Night', evidence: [{ line: 'Night and Night shift' }] });
  });

  test('ticket-hold: one finding per open ticket that held its chain past two weeks', () => {
    const f = facts({
      ticketWaits: [
        { item: 'SW-2', scope: 'payments', ticket: 'OPS-12', unreadable: false, since: '2026-11-01' },
        { item: 'SW-1', scope: 'payments', ticket: 'OPS-12', unreadable: false, since: '2026-11-10' },
        { item: 'SW-3', scope: 'payments', ticket: 'OPS-13', unreadable: false, since: '2026-11-25' },
      ],
    });
    const found = ticketHold.detect(f);
    expect(found.length).toBe(1);
    expect(found[0]).toMatchObject({ subject: 'OPS-12', severity: 'medium', facts: { since: '2026-11-01', items: 'SW-1,SW-2' } });
    expect(found[0]!.title).toBe('2 items have waited 30 days on the ticket OPS-12, still open');
  });

  test('ticket-hold: a ticket the connector cannot read is named as such, never as open', () => {
    const found = ticketHold.detect(facts({ ticketWaits: [{ item: 'SW-4', scope: 'payments', ticket: 'OPS-40', unreadable: true, since: '2026-11-01' }] }));
    expect(found[0]!.title).toBe('1 item has waited 30 days on OPS-40, which the connector cannot read');
    expect(found[0]!.evidence[0]!.line).toBe('Vantage cannot read OPS-40');
  });

  test('run-trouble: lapsed claims and runs with no proof since the item last moved', () => {
    const e = (type: 'claimed' | 'ran' | 'released' | 'moved', at: string, x: object = {}) => ({ type, at, agent: 'agent:a', ...x });
    const tally = tallyRuns(
      [
        e('claimed', '2026-11-01', { run: 'r0', until: '2026-11-01T00:20' }),
        e('moved', '2026-11-02'),
        e('claimed', '2026-11-03', { run: 'r1', until: '2026-11-03T00:20' }),
        e('claimed', '2026-11-04', { run: 'r2', until: '2026-11-04T00:20' }),
        e('ran', '2026-11-04T00:10', { proof: 0 }),
        e('released', '2026-11-04T00:11'),
        e('claimed', '2026-11-05', { run: 'r3', until: '2026-11-05T00:20' }),
        e('released', '2026-11-05T00:05'),
        e('claimed', '2026-11-06', { run: 'r4', until: '2026-11-06T00:20' }),
        e('ran', '2026-11-06T00:10', { proof: 2 }),
        e('claimed', '2026-11-07', { run: 'r5', until: '2026-11-07T00:20' }),
      ],
      '2026-12-01',
    );
    // r1 was taken over, r2 proved nothing, r3 let go with no record, r5 lapsed; r0 came before the move, r4 proved its work.
    expect(tally.get('agent:a')).toEqual({ lapsed: 3, failed: 1 });
    const found = runTrouble.detect(facts({ runs: [{ item: 'SW-9', scope: 'payments', agent: 'vantage on laptop-1', lapsed: 3, failed: 1 }, { item: 'SW-8', scope: null, agent: 'x', lapsed: 1, failed: 1 }] }));
    expect(found.map((x) => [x.subject, x.facts['runs']])).toEqual([['SW-9:vantage on laptop-1', 4]]);
  });

  test('spend-rise: the week under way past half again the mean of the weeks before it, and past each of them', () => {
    const spend = (amounts: number[]) => ({ scope: 'payments', currency: 'USD', weeks: amounts.map((_, i) => `2026-11-${String(2 + 7 * i).padStart(2, '0')}`), amounts, top: [{ key: 'SW-4', amount: 30 }] });
    const found = spendRise.detect(facts({ spend: [spend([10, 12, 8, 10, 31]), spend([10, 12, 8, 10, 14]), spend([0, 0, 0, 0, 5]), spend([10, 40, 10, 10, 30])] }));
    expect(found.length).toBe(1);
    expect(found[0]).toMatchObject({ subject: 'payments:USD', severity: 'high', facts: { week: '2026-11-30', rise: '3x', currency: 'USD' } });
    expect(found[0]!.evidence[1]).toEqual({ line: 'SW-4: 30.00 USD this week', address: 'SW-4#history' });
  });

  test('grade-low: a grade under half, or a fifth under its own weeks before, once three runs are graded; never one bad run', () => {
    const g = (template: string, graded: number, grade: number, before: number | null) => ({ template, since: '2026-11-25', graded, grade, before, beforeGraded: before === null ? 0 : 12 });
    const found = gradeLow.detect(facts({ grades: [g('triage', 4, 0.4, null), g('intake', 5, 0.6, 0.9), g('recheck', 5, 0.75, 0.9), g('goals', 1, 0.1, 0.9)] }));
    expect(found.map((f) => [f.subject, f.severity, f.facts.grade])).toEqual([['job:triage', 'high', 0.4], ['job:intake', 'medium', 0.6]]);
  });

  test('came-back: an item that left done for an open state in the last two weeks; again only when it comes back again', () => {
    const found = cameBack.detect(facts({ cameBack: [{ item: 'SW-4', scope: 'payments', times: 1, last: '2026-11-28', agent: 'vantage on laptop-1' }, { item: 'SW-5', scope: null, times: 2, last: '2026-11-29', agent: null }] }));
    expect(found.map((x) => [x.subject, x.severity, x.facts['times']])).toEqual([['SW-4', 'low', 1], ['SW-5', 'medium', 2]]);
    expect(found[0]!.evidence[0]!.line).toBe('reopened on 2026-11-28; vantage on laptop-1 worked on it last');
    expect(found[0]!.title).toBe('SW-4 was reopened after it was done');
    expect(found[1]!.title).toBe('SW-5 was reopened after it was done, 2 times in two weeks');
  });

  test('wait-rise: asks and approvals wait twice as long at the median as the four weeks before, with enough waits to tell', () => {
    const w = (now: number, waits: number, before: number) => ({ scope: 'payments', week: '2026-11-30', now, waits, before, waitsBefore: 12 });
    const H = 3_600_000;
    const found = waitRise.detect(facts({ waits: [w(5 * H, 4, H), w(1.5 * H, 4, H), w(9 * H, 2, H)] }));
    expect(found.map((x) => [x.subject, x.severity, x.facts['rise']])).toEqual([['payments:waits', 'high', '5x or more']]);
    expect(found[0]!.evidence[0]!.address).toBe('analytics/payments#week:2026-11-30');
    // A scope's id can be a number, which names nobody.
    const byName = waitRise.detect(facts({ scopeNames: new Map([['team:7', 'Payments']]), waits: [{ ...w(5 * H, 4, H), scope: 'team:7' }] }));
    expect(byName[0]!.title).toBe('Questions and approvals in the Payments team wait twice as long now');
  });

  test("milestone-late: a milestone whose forecast's 85th percentile passes its date", () => {
    const found = milestoneLate.detect(facts({ milestones: [{ key: 'PLANM-1', scope: 'payments', date: '2026-12-10', p85: '2026-12-20' }, { key: 'PLANM-2', scope: null, date: '2026-12-31', p85: '2026-12-20' }] }));
    expect(found.map((x) => [x.subject, x.facts])).toEqual([['PLANM-1', { date: '2026-12-10', p85: '2026-12-20' }]]);
    expect(found[0]!.evidence[0]!.address).toBe('PLANM-1#forecast');
  });

  test('standard-departure: a refused edition whose line departs with no exception', () => {
    const found = standardDeparture.detect(facts({ departures: [{ scope: 'checkout', version: 3, problems: ['CHK-1: departs from PAY-1 with no exception in force (VAN-3020); grant one or change the record'] }] }));
    expect(found[0]).toMatchObject({ subject: 'standard/checkout', scope: 'checkout', severity: 'high', facts: { version: 3 } });
  });

  test('a fingerprint changes with the facts and nothing else', async () => {
    const a = await fingerprint('ticket-hold', { subject: 'SW-1', facts: { last: '2026-11-10' } });
    expect(await fingerprint('ticket-hold', { subject: 'SW-1', facts: { last: '2026-11-10' } })).toBe(a);
    expect(await fingerprint('ticket-hold', { subject: 'SW-1', facts: { last: '2026-11-11' } })).not.toBe(a);
    expect(await fingerprint('ticket-hold', { subject: 'SW-2', facts: { last: '2026-11-10' } })).not.toBe(a);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });

  test('stale-reference: each citation of a superseded record, withdrawn related record, and retired name, with its fix', () => {
    const found = staleReference.detect(
      facts({
        stale: [
          { record: 'SHOP-3005', recordId: 'a', scope: 'payments', why: 'superseded', cited: 'SHOP-3008', by: 'SHOP-3010', use: 'SHOP-3010', where: 'decision' },
          { record: 'SHOP-2005', recordId: 'b', scope: null, why: 'withdrawn', cited: 'SHOP-2004', where: 'related' },
          { record: 'SHOP-2009', recordId: 'c', scope: null, why: 'retired', cited: 'people: true', by: 'SHOP-3063', use: 'who: [people]', where: 'context' },
          { record: 'SHOP-2011', recordId: 'd', scope: null, why: 'retired', cited: 'Desk', by: 'SHOP-3063', use: 'Inbox', where: 'title' },
        ],
      }),
    );
    expect(found.map((x) => x.subject)).toEqual(['SHOP-3005 cites SHOP-3008', 'SHOP-2005 cites SHOP-2004', 'SHOP-2009 says people: true', 'SHOP-2011 says Desk']);
    expect(found[0]!.title).toBe('SHOP-3005 still points to a decision that was replaced');
    expect(found[0]!.lead).toBe('Point it to the decision that took its place, or keep it if it only tells what happened.');
    expect(found[1]!.title).toBe('SHOP-2005 still lists a related decision that no longer holds');
    expect(found[0]!.fix).toMatchObject({ address: 'SHOP-3005', old: 'SHOP-3008', new: 'SHOP-3010', all: true });
    expect(found[1]!.fix).toMatchObject({ address: 'SHOP-2005', old: '  - SHOP-2004\n', new: '' });
    expect(found[2]!.title).toBe('SHOP-2009 still says "people: true", a name dropped for "who: [people]"');
    expect(found[2]!.fix).toMatchObject({ old: 'people: true', new: 'who: [people]' });
    // A word of prose is rewritten by meaning, never swapped: "outcome" may be an initiative or a result.
    expect(found[3]!.fix).toBeUndefined();
    expect(staleReference.endsWhenGone).toBe('record');
  });

  test('a space with two kinds of one job raises one finding for its scope, saying which hold nothing', () => {
    const found = doubleKind.detect({
      ...NONE,
      doubles: [{ workspace: 'web', name: 'Web', scope: 'platform', job: 'request', kinds: [{ address: 'web/requests', name: 'Web requests', items: 3, document: 'web/requests' }, { address: 'web/asks', name: 'Web asks', items: 0, document: 'web/asks' }] }],
    });
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ subject: 'web#request', scope: 'platform', title: 'Web has 2 request lists where it should have one: web/requests, web/asks' });
    expect(found[0]!.lead).toContain('web/asks holds no items.');
    expect(found[0]!.evidence.map((e) => e.address)).toEqual(['web/requests', 'web/asks']);
    expect(doubleKind.endsWhenGone).toBe('reason');
  });

  test('size-overrun: most items of one size, on enough of them, took more than one run; a tenth of the share is what changes it', async () => {
    const fit = (size: string, finished: number, over: number) => ({ scope: 'payments', kind: 'SW', name: 'Shop work', size, finished, over, worst: [{ key: 'SW-7', runs: 4 }] });
    const found = sizeOverrun.detect(facts({ sizes: [fit('small', 6, 4), fit('medium', 6, 3), fit('large', 4, 4)] }));
    expect(found.map((x) => [x.subject, x.severity, x.facts['share']])).toEqual([['payments:SW:small', 'low', 6]]);
    expect(found[0]!.title).toBe('4 of 6 items in Shop work sized small took an agent more than one try');
    expect(found[0]!.lead).toContain('Split it into smaller pieces, or change what small means here.');
    expect(found[0]!.evidence.map((e) => e.address)).toEqual(['SW#sizes', 'SW-7#runs']);
    expect(await fingerprint('size-overrun', found[0]!)).toBe(await fingerprint('size-overrun', sizeOverrun.detect(facts({ sizes: [fit('small', 8, 5)] }))[0]!));
    expect(sizeOverrun.detect(facts({ sizes: [fit('small', 8, 7)] }))[0]!.severity).toBe('medium');
  });

  test('estimate-high: a kind whose scored estimates ran past twice the real time, on enough items; a whole multiple is what changes it', async () => {
    const fit = (kind: string, scored: number, ratio: number) => ({ scope: 'payments', kind, name: 'Shop work', scored, ratio, worst: [{ key: `${kind}-7`, ratio: 6.25 }] });
    const found = estimateHigh.detect(facts({ estimates: [fit('SW', 6, 2.6), fit('OPS', 6, 1.8), fit('WEB', 4, 5)] }));
    expect(found.map((x) => [x.subject, x.severity, x.facts['ratio']])).toEqual([['payments:SW', 'low', 2]]);
    expect(found[0]!.title).toBe('Estimates in Shop work ran 2.6 times the time the work really took');
    expect(found[0]!.lead).toContain('Read SW#sizes and quote the agent time measured for the size');
    expect(found[0]!.evidence.map((e) => e.line)).toEqual(['the median of 6 scored items finished in the last 90 days', 'SW-7 was estimated at 6.3 times its real time']);
    expect(await fingerprint('estimate-high', found[0]!)).toBe(await fingerprint('estimate-high', estimateHigh.detect(facts({ estimates: [fit('SW', 9, 2.9)] }))[0]!));
    expect(estimateHigh.detect(facts({ estimates: [fit('SW', 6, 4.5)] }))[0]!.severity).toBe('medium');
  });

  test('unused-setup: one finding per space, and the same pieces in another order never raise a second one', async () => {
    const lines = [
      { what: 'board view', name: 'Flow', href: '/w/shop?kind=SHOP&view=board&bv=flow', remove: { boardView: 'flow', place: 'shop/shop-work' } },
      { what: 'stage', name: 'In review in Shop work', href: '/w/shop/flow/shop-work', kind: 'shop/shop-work', last: '2026-08-01', remove: { stage: 'review', kind: 'shop/shop-work' } },
    ];
    const found = unusedSetup.detect(facts({ unused: [{ workspace: 'shop', name: 'Shop', scope: 'payments', days: 90, lines }] }));
    expect(found.map((f) => [f.subject, f.evidence.length])).toEqual([['shop#unused', 2]]);
    const again = unusedSetup.detect(facts({ unused: [{ workspace: 'shop', name: 'Shop', scope: 'payments', days: 90, lines: [...lines].reverse() }] }));
    expect(await fingerprint('unused-setup', again[0]!)).toBe(await fingerprint('unused-setup', found[0]!));
    const fewer = unusedSetup.detect(facts({ unused: [{ workspace: 'shop', name: 'Shop', scope: 'payments', days: 90, lines: lines.slice(1) }] }));
    expect(await fingerprint('unused-setup', fewer[0]!)).not.toBe(await fingerprint('unused-setup', found[0]!));
  });


  test('card-misses: one writer at the same step never raises a second finding, and one miss alone raises none', async () => {
    const one = (name: string, misses: number) => facts({ cardMisses: [{ writer: { kind: 'agent', name }, questions: 20, misses, by: { explain: misses, 'question-back': 0, 'refused-ask': 0, 'cold-read': 0, 'cold-title': 0, 'cold-write': 0 }, items: [] }] });
    expect(cardMisses.detect(one('a', 1))).toEqual([]);
    const fp = async (name: string, misses: number) => fingerprint('card-misses', cardMisses.detect(one(name, misses))[0]!);
    expect(await fp('a', 2)).toBe(await fp('a', 4));
    expect(await fp('a', 2)).not.toBe(await fp('a', 5));
    expect(await fp('a', 2)).not.toBe(await fp('b', 2));
  });

  test('sprout-corrections: one card for the heaviest kind alone, back when it climbs a step, and passed over while its fix is open', () => {
    const kind = (id: string, times: number, x: object = {}) => ({ id, label: 'Answers longer than the question needs', times, before: 0, downs: 0, dealt: null, since: times, working: false, said: ['It wrote a page where one line was wanted.'], ...x });
    const found = (...corrections: ReturnType<typeof kind>[]) => sproutCorrections.detect({ ...NONE, corrections });
    expect(found(kind('a', 1))).toEqual([]);
    expect(found(kind('a', 9, { working: true }), kind('b', 2))).toMatchObject([{ subject: 'sprout:b' }]);
    expect(found(kind('a', 9, { dealt: '2026-11-20', since: 1 }))).toEqual([]);
    expect(found(kind('a', 9, { downs: 2 }), kind('b', 8))).toMatchObject([{ subject: 'sprout:a', title: 'People keep correcting Sprout: Answers longer than the question needs', severity: 'medium' }]);
    expect(found(kind('a', 9))[0]!.facts).toEqual(found(kind('a', 6))[0]!.facts);
    expect(found(kind('a', 10))[0]!.facts).not.toEqual(found(kind('a', 9))[0]!.facts);
  });

  test('dark-spot: a diagram names each box and what it lacks, a repository and an area say it of themselves, a person holds a few, and one set aside comes back only once far more is missing', () => {
    const spot = (thing: Thing) => ({ thing, workspaceId: 'ws1', workspace: 'shop', scope: 'payments', apart: false });
    const ada = { kind: 'user' as const, id: 'ada' };
    const map = (n: number): Thing => ({ kind: 'diagram', key: 'd1', name: 'Shop map', address: 'shop/map', owner: ada, boxes: 40, repository: 'github.com/acme/shop', gaps: Array.from({ length: n }, (_, i) => ({ id: `b${i}`, name: `Box ${i}`, page: true as const, ...(i ? {} : { evidence: true as const, one: 'Grace' }) })) });
    const one = (thing: Thing) => darkSpot.detect(facts({ darkSpots: [spot(thing)] }))[0]!;
    expect(one(map(12))).toMatchObject({ subject: 'diagram:d1', title: '12 boxes in Shop map have no page', owner: 'ada', scope: 'payments', lead: 'Have an agent draft the page from the code, or say why it is fine.', evidence: [{ line: 'Box 0 has no page and no evidence, and every commit Vantage has seen on it is from Grace', address: 'shop/map#b0' }, ...Array.from({ length: 9 }, () => ({})), { line: '2 more', address: 'shop#coverage' }] });
    expect(one(map(12)).facts).toEqual(one(map(8)).facts);
    expect(one(map(16)).facts).not.toEqual(one(map(8)).facts);
    const repository = one({ kind: 'repository', key: 'github.com/acme/shop', name: 'acme/shop', owner: null, commits: 60 });
    expect(repository).toMatchObject({ title: 'Nobody owns acme/shop', lead: 'Name an owner, or say why it is fine.' });
    expect(repository.owner).toBeUndefined();
    expect(one({ kind: 'area', key: 'payments', name: 'Payments', owner: null, page: true })).toMatchObject({ title: 'No page explains Payments', evidence: [{ address: 'scopes/payments' }] });
    expect(darkSpot.detect(facts({ darkSpots: Array.from({ length: SPOTS_EACH + 3 }, (_, i) => spot({ ...map(1), key: `d${i}` } as Thing)) }))).toHaveLength(SPOTS_EACH);
  });
});
