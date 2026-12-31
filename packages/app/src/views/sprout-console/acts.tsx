/**
 * The acts of the Sprout section: links, one-call buttons, switches, picks,
 * pills, values, chips, and the buttons that open something under the part
 * they sit in: a short form, or what is new beside what was there.
 */
import { usePhone } from '../../frame/page-bar.ts';
import { InBar } from '../../kit/marks.tsx';
import { useState, type ReactNode } from 'react';
import type { Act, Roster, Tone } from '../../../../hub/src/web/sprout-console/blocks.ts';
import { dock, NEW_CHAT } from '../../frame/dock-store.ts';
import { Segmented, Switch } from '../../kit/controls.tsx';
import { Icon } from '../../kit/icon.tsx';
import { useDo, useReads, type Doing } from './do.ts';
import { ConsoleForm } from './form.tsx';

const TONE: Readonly<Record<Tone, string>> = { ok: ' k', warn: ' w', bad: ' x', quiet: ' n', info: '' };
export const Pill = ({ text, tone }: { readonly text: string; readonly tone: Tone }) => <span className={`ys-pill${TONE[tone]}`}>{text}</span>;

export interface Opening {
  /** The acts themselves, to draw where the part keeps them. */
  readonly acts: ReactNode;
  /** What the open one shows, to draw under the part. */
  readonly under: ReactNode;
  /** Several of them, or a wide one: on a phone they go under the words. */
  readonly wide: boolean;
}

/** The acts of one part, and what the open one shows. `big` is a page's own head, whose buttons are full size. */
export function useOpening(list: readonly Act[] | undefined, roster: Roster, big = false): Opening {
  const [at, setAt] = useState<number | null>(null);
  const acts = list ?? [];
  const open = at === null ? undefined : acts[at];
  const close = (): void => setAt(null);
  const form = open?.kind === 'form' ? open.form : open?.kind === 'value' ? open.form : open?.kind === 'chips' ? open.add?.form : undefined;
  return {
    acts: acts.length ? acts.map((a, i) => <ActView key={i} a={a} big={big} open={at === i} onOpen={() => setAt(at === i ? null : i)} />) : null,
    under: form ? <ConsoleForm form={form} roster={roster} onClose={close} /> : open?.kind === 'details' ? <Details rows={open.rows} /> : null,
    wide: acts.length > 1 || acts.some((a) => a.kind === 'chips' || a.kind === 'pick'),
  };
}

function Details({ rows }: { readonly rows: Extract<Act, { kind: 'details' }>['rows'] }) {
  return (
    <div className="ys-df">
      {rows.map((r) => (
        <div key={r.label} className="l">
          <b>{r.label}</b>
          {r.was ? <del>{r.was}</del> : null}
          <ins>{r.now}</ins>
        </div>
      ))}
    </div>
  );
}

function CallAct({ a, cls }: { readonly a: Extract<Act, { kind: 'call' }>; readonly cls: string }) {
  const { busy, run } = useDo();
  const reads = useReads();
  return (
    <button type="button" className={cls} disabled={busy || reads} onClick={() => void run(a)}>
      {a.label}
    </button>
  );
}

function SwitchAct({ a }: { readonly a: Extract<Act, { kind: 'switch' }> }) {
  const { busy, run } = useDo();
  const reads = useReads();
  return <Switch on={a.on} label={a.label} disabled={busy || reads || a.fixed === true} onFlip={(on) => void run({ method: a.method, url: a.url, body: on ? a.bodyOn : a.bodyOff, ...(a.confirm ? { confirm: a.confirm } : {}) })} />;
}

function PickAct({ a }: { readonly a: Extract<Act, { kind: 'pick' }> }) {
  const { busy, run } = useDo();
  const reads = useReads();
  return <Segmented label={a.label} options={a.options.map((o, i) => ({ label: o.label, pressed: o.on, ...(o.href ? { href: o.href } : { value: String(i), disabled: busy || reads }) }))} onPick={(i) => (a.options[Number(i)]?.on ? undefined : void takes(a.options[Number(i)]?.call, run))} />;
}
const takes = (c: Doing | undefined, run: (c: Doing) => Promise<boolean>): Promise<boolean> | undefined => (c ? run(c) : undefined);

function ChipsAct({ a, open, onOpen }: { readonly a: Extract<Act, { kind: 'chips' }>; readonly open: boolean; readonly onOpen: () => void }) {
  const { busy, run } = useDo();
  const reads = useReads();
  return (
    <span className="ys-chips">
      {a.chips.map((c) => (
        <span key={c.text} className="ys-chip">
          {c.text}
          {c.take && !reads ? (
            <button type="button" disabled={busy} aria-label={`Take away ${c.text}`} onClick={() => void takes(c.take, run)}>
              <Icon name="close" size={11} />
            </button>
          ) : null}
        </span>
      ))}
      {a.add && !reads ? (
        <button type="button" className="ys-chip add" aria-expanded={open} onClick={onOpen}>
          {a.add.label}
        </button>
      ) : null}
    </span>
  );
}

function ActView({ a, big, open, onOpen }: { readonly a: Act; readonly big: boolean; readonly open: boolean; readonly onOpen: () => void }) {
  const reads = useReads();
  const phone = usePhone();
  const cls = `btn${big ? '' : ' sm'}${'main' in a && a.main ? ' primary' : ''}${'quiet' in a && a.quiet ? ' ghost' : ''}`;
  switch (a.kind) {
    case 'pill': return <Pill text={a.text} tone={a.tone} />;
    case 'words': return a.strong ? <b className="scn-strong">{a.text}</b> : <span className="scn-quiet">{a.text}</span>;
    case 'link': return <a className={cls} href={a.href} {...(a.href.startsWith('/api/') ? { download: true, 'data-full': true } : {})}>{a.label}</a>;
    case 'call': return <CallAct a={a} cls={cls} />;
    case 'switch': return <SwitchAct a={a} />;
    case 'pick': return <PickAct a={a} />;
    case 'chips': return <ChipsAct a={a} open={open} onOpen={onOpen} />;
    case 'ask': return <button type="button" className={cls} onClick={() => dock.handOver(a.prompt, NEW_CHAT)}>{a.label}</button>;
    case 'value': return a.form && !reads ? <button type="button" className="scn-value" aria-label={`${a.label}: ${a.text}. Change it`} aria-expanded={open} onClick={onOpen}>{a.text}</button> : <span className="scn-value">{a.text}</span>;
    case 'form':
    case 'details': {
      const main = big && a.kind === 'form' && a.main === true;
      const button = (
        <button type="button" className={cls} disabled={a.kind === 'form' && reads} aria-expanded={open} onClick={onOpen}>
          {main && phone ? <Icon name="plus" size={18} /> : null}
          {a.label}
        </button>
      );
      return main ? <InBar>{button}</InBar> : button;
    }
  }
}
