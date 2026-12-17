/**
 * The day's cards from agents, read by the cold reader (VAN-0014 point 5).
 * The daily eval run calls it after it judged main: it asks the hub this
 * machine is signed in to for the open cards agents wrote that no run has
 * read, judges each in one call on the runner's Claude credential, and
 * sends each verdict back. The hub keeps a card that fails as a miss
 * against whoever wrote it. A card the machinery could not judge is left
 * for the next run.
 *
 * It reads the week's titles from agents the same way (VAN-0023): a title
 * a person new to the program cannot read is a miss against its writer,
 * and the hub takes the title the reader wrote in its place.
 *
 *   bun scripts/cold-cards.ts          reads them now, by hand
 *   bun scripts/cold-cards.ts --all    reads every open item's title and every record that waits on a ruling, once
 */
import type { DayCard } from '../packages/hub/src/desk/cold-cards.ts';
import type { DayTitle } from '../packages/hub/src/desk/cold-titles.ts';
import type { TitleToJudge, TitleVerdict } from '../packages/hub/src/desk/cold-judge.ts';
import type { Rest } from '../packages/mcp/src/hub-http.ts';

export interface CardsRead {
  readonly read: number;
  readonly failed: number;
  /** Cards the machinery could not judge or the hub would not keep. */
  readonly faults: number;
}

export interface CardsDeps {
  readonly rest: Rest;
  /** The cold reader's verdict on one card. */
  readonly judge: (text: string) => Promise<{ readonly pass: boolean; readonly why: string }>;
  readonly log?: (line: string) => void;
}

/** Reads every card the hub hands over, and sends each verdict back. */
export async function readCards(deps: CardsDeps): Promise<CardsRead> {
  const log = deps.log ?? ((line) => console.log(line));
  const { cards } = (await (await deps.rest('GET', '/cards/unread')).json()) as { cards: DayCard[] };
  let failed = 0;
  let faults = 0;
  for (const card of cards) {
    try {
      const verdict = await deps.judge(card.text);
      await deps.rest('POST', `/cards/${encodeURIComponent(card.item)}/read`, { card: card.card, pass: verdict.pass, why: verdict.why });
      if (!verdict.pass) failed++;
      log(`cold cards: ${card.item} ${verdict.pass ? 'passed' : `failed: ${verdict.why}`}`);
    } catch (e) {
      faults++;
      log(`cold cards: ${card.item} was not read: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { read: cards.length - faults, failed, faults };
}

/** How many titles one judge call reads. */
const TITLES_A_CALL = 8;

export interface TitlesRead {
  readonly read: number;
  readonly failed: number;
  readonly mended: number;
  readonly faults: number;
}

export interface TitlesDeps {
  readonly rest: Rest;
  readonly judge: (titles: readonly TitleToJudge[]) => Promise<readonly TitleVerdict[]>;
  readonly all?: boolean;
  readonly log?: (line: string) => void;
}

/** How many times one run reads a title whose rewrite the hub would not take. */
const TRIES = 3;

/** Reads every title the hub hands over, a few to a call, and sends each verdict back, until the hub hands over none it has not tried enough. */
export async function readTitles(deps: TitlesDeps): Promise<TitlesRead> {
  const log = deps.log ?? ((line) => console.log(line));
  const tried = new Map<string, number>();
  const refusals = new Map<string, string>();
  let read = 0, failed = 0, mended = 0, faults = 0;
  for (;;) {
    const { titles } = (await (await deps.rest('GET', `/titles/unread${deps.all ? '?all=true' : ''}`)).json()) as { titles: DayTitle[] };
    const fresh = titles.filter((t) => (tried.get(`${t.ref}\n${t.title}`) ?? 0) < TRIES);
    if (!fresh.length) break;
    for (let i = 0; i < fresh.length; i += TITLES_A_CALL) {
      const batch = fresh.slice(i, i + TITLES_A_CALL).map((t) => ({ ...t, refused: refusals.get(`${t.ref}\n${t.title}`) }));
      for (const t of batch) tried.set(`${t.ref}\n${t.title}`, (tried.get(`${t.ref}\n${t.title}`) ?? 0) + 1);
      let verdicts: readonly TitleVerdict[];
      try {
        verdicts = await deps.judge(batch);
      } catch (e) {
        faults += batch.length;
        log(`cold titles: ${batch.length} were not read: ${e instanceof Error ? e.message : String(e)}`);
        continue;
      }
      for (const [n, t] of batch.entries()) {
        const v = verdicts[n]!;
        try {
          const res = await deps.rest('POST', '/titles/read', { what: t.what, ref: t.ref, title: t.title, pass: v.pass, why: v.why, ...(v.rewrite ? { rewrite: v.rewrite } : {}) });
          if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
          const { done, refused } = (await res.json()) as { done: string; refused?: string };
          if (refused) refusals.set(`${t.ref}\n${t.title}`, refused);
          if (done !== 'read before') read++;
          if (!v.pass && done !== 'read before') failed++;
          if (done === 'mended') mended++;
          log(`cold titles: ${t.ref} ${v.pass ? 'passed' : `failed (${v.why})${done === 'mended' ? `; now "${v.rewrite}"` : refused ? `; not rewritten, ${refused}: "${v.rewrite}"` : ''}`}: "${t.title}"`);
        } catch (e) {
          faults++;
          log(`cold titles: ${t.ref} was not kept: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
  }
  return { read, failed, mended, faults };
}

/** Reads the day's cards on the hub this machine is signed in to; nothing where it is signed in to none, or holds no Claude credential. */
export async function readDayCards(): Promise<CardsRead | undefined> {
  const { readHubLink } = await import('../packages/mcp/src/hub.ts');
  const { restOf } = await import('../packages/mcp/src/hub-http.ts');
  const { landerCredential } = await import('./sprout-eval.ts');
  const link = readHubLink();
  const credential = landerCredential(process.env);
  if (!link || !credential) {
    console.log(`cold cards: ${link ? 'this machine holds no Claude credential' : 'no hub is linked here'}, so no card was read`);
    return undefined;
  }
  const { loadConfig } = await import('../packages/hub/src/config.ts');
  const { TEST_ENV } = await import('../packages/hub/src/testing.ts');
  const { sdkAsk } = await import('../packages/hub/src/sprout/desk-read-run.ts');
  const { coldJudge } = await import('../packages/hub/src/desk/cold-judge.ts');
  const { JUDGE_MODEL } = await import('./cold-eval.ts');
  // The judge needs only the credential; the rest of a hub's settings are a scratch hub's.
  const ask = sdkAsk({ config: loadConfig({ ...TEST_ENV, ...credential }) });
  const { titleJudge } = await import('../packages/hub/src/desk/cold-judge.ts');
  const all = process.argv.includes('--all');
  const done = all ? { read: 0, failed: 0, faults: 0 } : await readCards({ rest: restOf(link), judge: (text) => coldJudge(ask, JUDGE_MODEL, 'card', text) });
  if (!all) console.log(`cold cards: read ${done.read}, ${done.failed} failed${done.faults ? `, ${done.faults} left for the next run` : ''}`);
  const titles = await readTitles({ rest: restOf(link), all, judge: async (batch) => (await titleJudge(ask, JUDGE_MODEL, batch)).verdicts });
  console.log(`cold titles: read ${titles.read}, ${titles.failed} failed, ${titles.mended} rewritten${titles.faults ? `, ${titles.faults} left for the next run` : ''}`);
  return done;
}

if (import.meta.main) {
  await readDayCards();
  process.exit(0);
}
