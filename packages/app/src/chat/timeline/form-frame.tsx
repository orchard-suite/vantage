/**
 * Orrery's own page in a frame of the chat (VAN-5109): an action's form, or
 * the run it asked for. The two talk in messages marked `orrery-embed`,
 * whose shapes Orrery owns. Vantage says what to fill in and which look it
 * wears, and hears what the form holds and what came of it; nothing said
 * here sends the form. What a run gives back shows in the frame alone.
 */
import { useEffect, useRef, useState } from 'react';
import { isFormFill, isFormHolds, isFormStand, type FormFill, type FormMove } from '../../../../hub/src/sprout/form-shape.ts';
import { usePageTheme } from '../media/page-theme.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';

const MARK = 'orrery-embed';
/** How long the page may take to say it is there. A person who is not signed in to Orrery gets a page the frame may not show, which says nothing. */
const QUIET_MS = 8000;
const ROOM_MIN = 24;
const ROOM_MAX = 4000;

/** What the framed page says, as the chat reads it. */
export type Heard = { readonly type: 'ready' } | { readonly type: 'missing'; readonly why: string } | { readonly type: 'height'; readonly height: number } | { readonly type: 'signin' } | { readonly type: 'move'; readonly move: FormMove };

const isObject = (v: unknown): v is Readonly<Record<string, unknown>> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One message of the framed page; undefined for anything else a window hears. */
export function heardFrom(data: unknown): Heard | undefined {
  if (!isObject(data) || data['from'] !== MARK) return undefined;
  const { type } = data;
  if (type === 'ready' || type === 'signin') return { type };
  if (type === 'missing') return { type, why: typeof data['why'] === 'string' ? data['why'] : 'Orrery has no such form.' };
  if (type === 'height') return typeof data['height'] === 'number' && Number.isFinite(data['height']) ? { type, height: Math.min(Math.max(data['height'], ROOM_MIN), ROOM_MAX) } : undefined;
  if (type === 'discard') return { type: 'move', move: { kind: 'discarded' } };
  if (type === 'holds') {
    const holds = { entity: data['entity'], inputs: data['inputs'], missing: data['missing'], wrong: data['wrong'] };
    return isFormHolds(holds) ? { type: 'move', move: { kind: 'holds', holds } } : undefined;
  }
  const stand = type === 'run' ? { kind: 'run', run: data['run'], state: data['state'], word: data['word'], over: data['over'], on: data['on'] } : type === 'scheduled' ? { kind: 'scheduled', title: data['title'], href: data['href'] } : undefined;
  return isFormStand(stand) ? { type: 'move', move: stand } : undefined;
}

export interface FormFrameProps {
  /** Orrery's pages. */
  readonly web: string;
  /** The page shown, from there: the action's form, or a run. */
  readonly path: string;
  readonly title: string;
  /** What a form opens with, read each time its page says it is there; absent for a run. */
  readonly start?: (() => Promise<FormFill>) | undefined;
  /** What Sprout added since, and the place of the event that said so: a new one goes into the form as it stands. */
  readonly added?: { readonly seq: number; readonly fill: FormFill } | undefined;
  readonly onMove: (move: FormMove) => void;
}

/** What keeps the page from showing: its person is not signed in to Orrery, or it has nothing to show them. */
type Blocked = { readonly why: 'signin' } | { readonly why: 'missing'; readonly text: string };

export function FormFrame({ web, path, title, start, added, onMove }: FormFrameProps) {
  const look = usePageTheme().appearance;
  // The look goes in the address once; a change of it is a message, since a new address would lose what the page holds.
  const [firstLook] = useState(look);
  const frame = useRef<HTMLIFrameElement>(null);
  const [there, setThere] = useState(false);
  const [height, setHeight] = useState(ROOM_MIN);
  const [blocked, setBlocked] = useState<Blocked | null>(null);
  const [tries, setTries] = useState(0);
  const given = useRef(added?.seq ?? 0);
  const base = web.replace(/\/+$/, '');
  const origin = new URL(base).origin;

  const say = (message: Readonly<Record<string, unknown>>): void => frame.current?.contentWindow?.postMessage({ from: MARK, ...message }, origin);
  const fill = (into: FormFill): void => say({ type: 'fill', ...(into.entity === undefined ? {} : { entity: into.entity }), inputs: into.inputs });

  const begin = async (): Promise<void> => {
    say({ type: 'look', look });
    if (!start) return;
    const late = added && added.seq > given.current ? added : undefined;
    try {
      const was = await start();
      // What Sprout said while the page was loading may not be in what was kept yet.
      fill(late ? { entity: late.fill.entity === undefined ? was.entity : late.fill.entity, inputs: { ...was.inputs, ...late.fill.inputs } } : was);
      if (late) given.current = Math.max(given.current, late.seq);
    } catch (error) {
      setBlocked({ why: 'missing', text: error instanceof Error && error.message ? error.message : 'This form did not open.' });
    }
  };

  const hear = (event: MessageEvent): void => {
    if (event.source !== frame.current?.contentWindow) return;
    const heard = heardFrom(event.data);
    if (!heard) return;
    if (heard.type === 'height') return setHeight(heard.height);
    if (heard.type === 'signin') return setBlocked({ why: 'signin' });
    if (heard.type === 'missing') return setBlocked({ why: 'missing', text: heard.why });
    if (heard.type === 'move') return onMove(heard.move);
    setThere(true);
    setBlocked(null);
    void begin();
  };
  const latest = useRef(hear);
  useEffect(() => {
    latest.current = hear;
  });
  useEffect(() => {
    const listen = (event: MessageEvent): void => {
      if (event.origin !== origin) return;
      latest.current(event);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [origin]);

  useEffect(() => {
    if (there) say({ type: 'look', look });
  }, [look]);

  useEffect(() => {
    if (!there || !added || added.seq <= given.current) return;
    given.current = added.seq;
    if (isFormFill(added.fill)) fill(added.fill);
  }, [there, added?.seq]);

  // A page that never says it is there is a sign-in page no frame may show.
  useEffect(() => {
    if (there || blocked) return;
    const timer = setTimeout(() => setBlocked({ why: 'signin' }), QUIET_MS);
    return () => clearTimeout(timer);
  }, [there, blocked, tries]);

  // Back from signing in, the page is asked for again. One that was there keeps what it holds.
  const waitsForSignIn = blocked?.why === 'signin' && !there;
  useEffect(() => {
    if (!waitsForSignIn) return;
    const again = (): void => {
      setBlocked(null);
      setTries((n) => n + 1);
    };
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [waitsForSignIn]);

  return (
    <>
      {blocked ? (
        <div className="grid gap-2 pt-2" data-form-blocked={blocked.why}>
          <p className="m-0 text-ink2 text-s [overflow-wrap:anywhere]">{blocked.why === 'signin' ? 'Sign in to Orrery once in this browser, and the form opens here.' : blocked.text}</p>
          <div className="flex flex-wrap gap-2">
            {blocked.why === 'signin' ? <Button size="sm" render={<a href={`${base}/embed/signed-in`} target="_blank" rel="noopener">Sign in to Orrery</a>} /> : null}
            <Button size="sm" variant="outline" render={<a href={`${base}${path.replace(/^\/embed/, '')}`} target="_blank" rel="noopener">Open it in Orrery</a>} />
          </div>
        </div>
      ) : !there ? (
        <p className="m-0 pt-2 text-muted text-s" role="status">
          Opening the form.
        </p>
      ) : null}
      <iframe
        key={tries}
        ref={frame}
        title={title}
        src={`${base}${path}?look=${firstLook}`}
        allow="clipboard-write"
        className={cn('block w-full border-0 bg-transparent', there && blocked?.why !== 'missing' ? 'mt-2.5' : 'h-0')}
        style={there && blocked?.why !== 'missing' ? { height, colorScheme: look } : { height: 0, colorScheme: look }}
        {...(there ? {} : { 'aria-hidden': true, tabIndex: -1 })}
      />
    </>
  );
}
