/**
 * The reader's own stream (VAN-3080), opened once for the page however
 * many parts of it listen: `items` when something of theirs moved,
 * `files` when one of their files did (VAN-5028), `badges` when they earned or were given one (VAN-5102), `pulse` with the minutes their agents just worked in (VANW-1378), and `hub` with the whole hub's activity as totals (VAN-5067). It
 * closes when the last listener goes. `hub` is how things are, not news: it is kept from
 * the first word, and a part that listens later is told at once.
 */
import { PERSON_EVENTS_PATH } from '../../../hub/src/web/app-paths.ts';
import { openStream } from './door.ts';
import type { EventStream } from './event-stream.ts';

/** What the stream says. */
export type PersonEvent = 'items' | 'files' | 'pulse' | 'badges' | 'hub';

type Heard = (data: string) => void;

let stream: EventStream | null = null;
let hubNow: string | undefined;
const ears = new Map<PersonEvent, Set<Heard>>();

/** Hears one kind of the reader's events until the returned call; nothing where the page can open no stream. */
export function hearPerson(event: PersonEvent, heard: Heard): () => void {
  if (!stream) {
    stream = openStream(PERSON_EVENTS_PATH);
    hubNow = undefined;
    stream?.addEventListener('hub', (e) => void (hubNow = e.data));
  }
  const s = stream;
  if (!s) return () => undefined;
  let set = ears.get(event);
  if (!set) {
    const fresh = new Set<Heard>();
    ears.set(event, fresh);
    s.addEventListener(event, (e) => {
      for (const h of fresh) h(e.data);
    });
    set = fresh;
  }
  set.add(heard);
  if (event === 'hub' && hubNow !== undefined) heard(hubNow);
  const own = set;
  return () => {
    own.delete(heard);
    if ([...ears.values()].some((x) => x.size > 0)) return;
    s.close();
    if (stream === s) stream = null;
    ears.clear();
  };
}
