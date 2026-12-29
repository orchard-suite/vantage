/**
 * The Send card (ORC-0068): an act of Sprout's that reaches other people or deletes,
 * held until the person sends it themself. It says what will go and to
 * whom, exactly as the hub will send it, with Send and Cancel. Once
 * settled it says how it ended and keeps what it showed. T3 Code has no
 * such row: its approvals ask before any tool call, and Sprout asks
 * before none, so this card is the chat's own. A run's Send card on its
 * item is this same card (views/item-run-waits.tsx).
 */
import { createContext, use, useState, type ReactNode } from 'react';
import type { ActOutcome, HeldAct } from '../../../../hub/src/sprout/contract.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import type { TimelineRowOf } from './rows.ts';
import { VoiceLine } from './voice-line.tsx';

/** The person's click on a card, taken to the hub: Send or Cancel. It settles when the hub has answered, and refuses with the hub's words. */
export type OnAct = (act: string, send: boolean) => Promise<unknown>;

export const HeldActCtx = createContext<OnAct | null>(null);

/** What the person does about how Sprout is tuned, from the chat: write a draft again in another voice, or put back a card Sprout changed. */
export interface OnTune {
  readonly voice: (act: string, to: string) => Promise<unknown>;
  readonly undo: (version: number) => Promise<unknown>;
}
export const TuneCtx = createContext<OnTune | null>(null);

const ENDED: Readonly<Record<ActOutcome, string>> = { sent: 'You sent this', cancelled: 'You cancelled this', failed: 'You pressed Send, and it did not go' };
const TONE: Readonly<Record<ActOutcome, string>> = { sent: 'text-ok-ink', cancelled: 'text-muted', failed: 'text-bad-ink' };

const LINK = /(https?:\/\/[^\s]+[^\s.,;:)])/;

/** Words from the hub, with any address in them as a link: where to sign in, for one. */
function withLinks(text: string): ReactNode[] {
  return text.split(LINK).map((part, index) =>
    index % 2 === 1 ? (
      <a key={index} href={part} target="_blank" rel="noreferrer" className="text-accent-ink underline underline-offset-2">
        {part}
      </a>
    ) : (
      part
    ),
  );
}

export function HeldActRow({ row }: { readonly row: TimelineRowOf<'act'> }) {
  return <HeldActCard id={row.id} body={row.entry.body} settled={row.entry.settled} onAct={use(HeldActCtx)} onVoice={use(TuneCtx)?.voice} />;
}

export function HeldActCard({ id, body, settled, onAct, onVoice }: { readonly id: string; readonly body: HeldAct; readonly settled?: { readonly outcome: ActOutcome; readonly text: string } | undefined; readonly onAct: OnAct | null; readonly onVoice?: OnTune['voice'] | undefined }) {
  const [busy, setBusy] = useState<'send' | 'cancel' | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const waits = settled === undefined;

  const click = (send: boolean): void => {
    if (!onAct || busy !== null) return;
    setBusy(send ? 'send' : 'cancel');
    setRefused(null);
    onAct(id, send).then(
      () => setBusy(null),
      (error: unknown) => {
        setBusy(null);
        setRefused(error instanceof Error && error.message ? error.message : 'That did not work.');
      },
    );
  };

  return (
    <section className={cn('rounded-m border bg-raise px-3 py-2.5', waits ? 'border-line2' : 'border-line')} data-row="act" data-act-state={settled?.outcome ?? 'waiting'} aria-label={waits ? `Waits for your Send: ${body.title}` : `${ENDED[settled.outcome]}: ${body.title}`}>
      <p className={cn('m-0 text-xs', waits ? 'text-muted' : TONE[settled.outcome])}>{waits ? 'This waits for your Send' : ENDED[settled.outcome]}</p>
      <p className="m-0 pt-0.5 font-medium text-ink text-m">{body.title}</p>
      {body.to.length > 0 ? (
        <p className="m-0 pt-1 text-muted text-s">
          To <span className="text-ink [overflow-wrap:anywhere]">{body.to.join(', ')}</span>
        </p>
      ) : null}
      {body.voice ? <VoiceLine line={body.voice} onChange={waits && onVoice ? (to) => onVoice(id, to) : undefined} /> : null}
      {body.lines.length > 0 ? <pre className="m-0 mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-s border border-line bg-panel px-2.5 py-2 font-mono text-ink text-xs leading-relaxed [overflow-wrap:anywhere]">{body.lines.join('\n')}</pre> : null}
      {waits ? (
        <div className="flex items-center gap-2 pt-2.5">
          <Button size="sm" disabled={busy !== null || !onAct} onClick={() => click(true)}>
            {busy === 'send' ? 'Sending' : 'Send'}
          </Button>
          <Button size="sm" variant="outline" disabled={busy !== null || !onAct} onClick={() => click(false)}>
            Cancel
          </Button>
        </div>
      ) : settled.text ? (
        <p className="m-0 pt-2 text-muted text-s whitespace-pre-wrap [overflow-wrap:anywhere]">{withLinks(settled.text)}</p>
      ) : null}
      {refused !== null && waits ? (
        <p className="m-0 pt-2 text-bad-ink text-s [overflow-wrap:anywhere]" role="alert">
          {withLinks(refused)}
        </p>
      ) : null}
    </section>
  );
}
