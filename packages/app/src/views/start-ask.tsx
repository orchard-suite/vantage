/**
 * A person's start (VAN-3211), which wins: what they should know first is
 * said, and they pick. An item's own page says it on its card before the
 * press (VAN-5084), so there a press starts. A row has no room to, so its
 * press opens the start ask under it: what to know, and each way to start
 * once. The row's own button is Cancel while the ask is open, so no two
 * buttons do one thing. Every ask draws the one start answer
 * (tracking/start.ts).
 */
import type { StartAhead, StartAnswer, StartFix, StartWarning } from '../../../hub/src/tracking/start.ts';
import type { StartFirst } from '../../../hub/src/tracking/start-first.ts';
import { chainLabel, WORDS } from '../../../hub/src/web/item-card-words.ts';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { useActs } from '../lib/acts.tsx';
import { readStart, useStarted } from '../lib/started.ts';
import { isMovedOn, seenOnScreen, useSeen } from '../lib/seen.ts';
import { useWrite, type Write } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { useChain } from './item-run.tsx';
import { NeedSheet } from './need-sheet.tsx';

export { readStart };

/** Runs one way to start, or one fix: its call, or its page. `after` runs once the call is saved, in place of reading the page again. */
export async function runFix(w: Write, f: StartFix, after?: () => Promise<void>): Promise<boolean> {
  if (f.href) {
    location.assign(f.href);
    return true;
  }
  return f.call ? w.run(f.call.method, f.call.url, f.call.body, after) : false;
}

/** Whether a start says something first, so a row asks. */
export const asksFirst = (a: StartAhead): boolean => a.warnings.length > 0 || !!a.first || !!a.chain || !!a.queue || !!a.ask;

const why = (e: unknown): string => (e instanceof Error ? e.message : 'The start could not be read.');
const cannot = (a: StartAnswer): string => `${a.not ?? `${a.item} cannot start now`}.`;

/** The start ask, under the row it asks about. `cancel` draws its own Cancel, where no row button is there to be it. */
export function StartAsk({ a, close, cancel }: { readonly a: StartAnswer; readonly close: () => void; readonly cancel?: boolean }) {
  const w = useWrite();
  const started = useStarted();
  const act = async (f: StartFix): Promise<void> => {
    if (await runFix(w, f, () => started(a.item))) close();
  };
  const all = useChain();
  const fixes = a.warnings.flatMap((x) => x.fixes);
  const { chain } = a;
  return (
    <div className="pr-ask" role="group" aria-label={`Start ${a.item}`} onKeyDown={(e: KeyboardEvent) => e.key === 'Escape' && close()}>
      {a.first ? <NeedsFirst f={a.first} go={a.go} act={act} close={close} busy={w.busy} /> : null}
      {a.ask ? <p>You do not start builders in {a.ask.space}. {a.ask.who} can say yes, and it starts then.</p> : null}
      {a.queue ? <p>{a.queue.why}</p> : null}
      {a.warnings.map((x) => (
        <p key={x.id + x.about.key}>
          <b>{x.head}:</b> <About x={x} />.{x.id === 'over' && x.says ? ` ${x.says}` : null}
        </p>
      ))}
      <div className="pr-acts">
        {chain ? (
          <button type="button" className="btn primary sm" disabled={w.busy || all.busy} title={`Starts ${chain.join(', then ')}`} onClick={() => void all.start(chain, a.warnings).then((ok) => (ok ? close() : undefined))}>
            <Icon name="play" size={12} />
            {chainLabel(chain.length, chain.includes(a.item))}
          </button>
        ) : null}
        {a.first ? null : (
          <button type="button" className={chain ? 'btn sm' : 'btn primary sm'} disabled={w.busy || all.busy} onClick={() => void act(a.go)}>
            {chain ? null : <Icon name="play" size={12} />}
            {chain && a.warnings.some((x) => x.id === 'waits') ? WORDS.anyway : a.go.label}
          </button>
        )}
        {a.after ? (
          <button type="button" className="btn sm" disabled={w.busy} onClick={() => void act(a.after!)}>
            {a.after.label}
          </button>
        ) : null}
        {fixes.map((f) => (
          <button key={f.label} type="button" className="btn sm" disabled={w.busy} onClick={() => void act(f)}>
            {f.label}
          </button>
        ))}
        {cancel ? (
          <button type="button" className="btn sm ghost" onClick={close}>
            Cancel
          </button>
        ) : null}
      </div>
      <WriteError text={w.error ?? all.error} />
    </div>
  );
}

/** An epic that needs other work first: what, and the press that starts all of it in order beside the one that starts only its own. */
function NeedsFirst({ f, go, act, close, busy }: { readonly f: StartFirst; readonly go: StartFix; readonly act: (f: StartFix) => Promise<void>; readonly close: () => void; readonly busy: boolean }) {
  const all = useChain();
  const { goals } = f;
  const n = f.parts + f.own;
  return (
    <>
      <NeedSheet
        need={{ parts: f.parts, epics: f.epics, loose: f.loose, ...(f.begins ? { begins: f.begins } : {}) }}
        own={f.own}
        free={f.free}
        busy={busy || all.busy}
        {...(goals ? { all: { label: `Start all ${n}, in order`, go: () => void all.start(goals).then((ok) => (ok ? close() : undefined)) } } : {})}
        only={{ go: () => void act(go) }}
        play
      />
      <WriteError text={all.error} />
    </>
  );
}

function About({ x }: { readonly x: StartWarning }) {
  const text = x.id === 'over' ? (x.about.title ?? x.about.key) : x.about.title ? `${x.about.key} (${x.about.title})` : x.about.key;
  return x.about.href ? <a href={x.about.href}>{text}</a> : <>{text}</>;
}

/** Where the page a start is pressed on was read: its control's own, or the oldest on screen. */
function useStartSeen(): () => Readonly<Record<string, string>> {
  const own = useSeen();
  return () => ({ ...seenOnScreen(), ...own });
}

/**
 * A start from a row. A press reads the start answer: with nothing to know
 * first it starts, and with anything it opens the ask; a press while the
 * ask is open closes it, so the row's button reads Cancel then. Work no
 * builder takes has no answer, and starts as `plain` says. `asks` is what
 * the row says is worth asking about, where its page already says the rest.
 */
export function useStart(item: string, plain?: () => void, cancel?: boolean, asks: (a: StartAhead) => boolean = asksFirst): { readonly press: () => Promise<void>; readonly busy: boolean; readonly error: string | null; readonly open: boolean; readonly ask: ReactNode } {
  const w = useWrite();
  const started = useStarted();
  const { refresh } = useActs();
  const seen = useStartSeen();
  const [asked, setAsked] = useState<StartAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const press = async (): Promise<void> => {
    setError(null);
    if (asked) return setAsked(null);
    try {
      const a = await readStart(item, seen());
      if (!a) return plain?.();
      if (!a.can) return setError(cannot(a));
      if (asks(a)) return setAsked(a);
      await runFix(w, a.go, () => started(item));
    } catch (e) {
      setError(why(e));
      if (isMovedOn(why(e))) void refresh().catch(() => undefined);
    }
  };
  return { press, busy: w.busy, error: error ?? w.error, open: !!asked, ask: asked ? <StartAsk a={asked} close={() => setAsked(null)} {...(cancel ? { cancel } : {})} /> : null };
}

/** What a start should know that the card did not say when it was drawn. */
export const unsaid = (a: StartAhead, said: StartAhead | undefined): StartWarning | undefined => a.warnings.find((x) => !said?.warnings.some((s) => s.id === x.id && s.about.key === x.about.key));

/**
 * A start from an item's own page, whose card says what to know first. A
 * press starts it. Something new since the page was read is put on the
 * card and said, and the next press starts past it. `later` starts it
 * after the builders beside it, or at once when they are done by now. An
 * epic that needs other work first opens the ask, and a second press shuts it.
 */
export function useCardStart(item: string, said: StartAhead | undefined, plain?: () => void): { readonly press: (later?: boolean) => Promise<void>; readonly busy: boolean; readonly error: string | null; readonly ask: ReactNode } {
  const w = useWrite();
  const started = useStarted();
  const { refresh } = useActs();
  const seen = useStartSeen();
  const [asked, setAsked] = useState<StartAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const press = async (later = false): Promise<void> => {
    setError(null);
    if (asked) return setAsked(null);
    try {
      const a = await readStart(item, seen());
      if (!a) return plain?.();
      if (!a.can) return setError(cannot(a));
      const news = unsaid(a, said);
      if (news) {
        setError(`It has not started. ${news.why} Press Start to start it anyway.`);
        return void (await refresh());
      }
      if (a.first) return setAsked(a);
      await runFix(w, later && a.after ? a.after : a.go, () => started(item));
    } catch (e) {
      setError(why(e));
      if (isMovedOn(why(e))) void refresh().catch(() => undefined);
    }
  };
  return { press, busy: w.busy, error: error ?? w.error, ask: asked ? <StartAsk a={asked} close={() => setAsked(null)} cancel /> : null };
}
