/**
 * The day's cards from agents, read by the cold reader (VAN-0014 point 5).
 * The daily eval run calls it after it judged main: it asks the hub this
 * machine is signed in to for the open cards agents wrote that no run has
 * read, judges each in one call on the runner's Claude credential, and
 * sends each verdict back. The hub keeps a card that fails as a miss
 * against whoever wrote it. A card the machinery could not judge is left
 * for the next run.
 *
 *   bun scripts/cold-cards.ts          reads them now, by hand
 */
import type { DayCard } from '../packages/hub/src/desk/cold-cards.ts';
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
  const done = await readCards({ rest: restOf(link), judge: (text) => coldJudge(ask, JUDGE_MODEL, 'card', text) });
  console.log(`cold cards: read ${done.read}, ${done.failed} failed${done.faults ? `, ${done.faults} left for the next run` : ''}`);
  return done;
}

if (import.meta.main) {
  await readDayCards();
  process.exit(0);
}
