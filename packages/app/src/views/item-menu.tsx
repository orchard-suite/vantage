/**
 * The menu at the end of an item's card (VAN-5084). The road the work is on
 * comes first, then every act the card does not put on its bar: the other
 * ways to start it, the moves the hub placed here, taking the work or
 * letting it go, watching it, snoozing it, pinning it, the reader's other
 * Sprout conversations on it, the buttons its kind's rules put here
 * (VAN-3176), the lesser tools, what is wrong
 * with shipped work (VAN-3135), and on a phone Rename and Remove, which the
 * header holds on a wider screen. Start is here when the
 * card leads with another act, so a person's start is never out of reach
 * (VAN-3211). A move that takes the work by hand is last.
 */
import { useState, type ReactNode } from 'react';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { CardBtn } from '../../../hub/src/web/item-acts.ts';
import type { TrackStep } from '../../../hub/src/web/item-track.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { dock } from '../frame/dock-store.ts';
import { SproutStart } from '../frame/sprout-start.tsx';
import { STEP_SAYS } from './desk-stage-ends.tsx';
import { SnoozeChoices } from './snooze-menu.tsx';
import type { Panel, Starts } from './item-card.tsx';
import type { Title } from './item-title.tsx';

/** The work type's road to done: what it passed, where it stands, what is ahead. */
function Road({ steps, flow }: { readonly steps: readonly TrackStep[] | undefined; readonly flow: ItemModel['flow'] }) {
  return (
    <div className="nw-way-on">
      {steps ? (
        <ol className="nw-road" aria-label="The road it is on">
          {steps.map((s) => (
            <li key={s.text} className={s.at} {...(s.at === 'now' ? { 'aria-current': 'step' as const } : {})}>
              {s.text}
            </li>
          ))}
        </ol>
      ) : null}
      {flow ? <a href={flow.href}>{flow.text}</a> : null}
    </div>
  );
}

export function CardMenu({ m, press, starts, open, title }: { readonly m: ItemModel; readonly press: (to: string) => void; readonly starts: Starts; readonly open: (p: Panel) => void; readonly title?: Title }) {
  const w = useWrite();
  const [shown, setShown] = useState(false);
  const [snoozing, setSnoozing] = useState(false);
  const c = m.card;
  const shut = (): void => {
    setShown(false);
    setSnoozing(false);
  };
  const item = (label: string, act: () => void, hint?: string, cls?: string): ReactNode => (
    <button key={label} role="menuitem" type="button" {...(cls ? { className: cls } : {})} {...(hint ? { title: hint } : {})} onClick={() => { shut(); act(); }}>
      {label}
    </button>
  );
  const post = (path: 'hold' | 'release', body: unknown) => (): void => void w.run('POST', `${m.api}/${path}`, body);
  const move = (to: string): ReactNode => {
    const o = m.state.moves.find((x) => x.to === to);
    return o ? item(o.button, () => press(to), o.label) : null;
  };
  const extra = (b: CardBtn): ReactNode => {
    switch (b.kind) {
      case 'start':
        return item(b.label, b.own ? starts.again : b.now ? starts.now : b.more ? starts.more : starts.press);
      case 'chain':
        return item(b.label, () => starts.chain(b.goals), `Starts ${b.goals.join(', then ')}`);
      case 'later':
        return item(b.label, starts.later, 'It goes on by itself once what it waits on is done');
      case 'first':
        return item(b.label, starts.first);
      case 'resume':
        return item(b.label, () => void w.run('POST', `/api/v1/runs/${encodeURIComponent(b.run)}/resume`, {}));
      case 'sprout':
        return <SproutStart key="sprout" about={{ item: m.key, step: true }} label={b.label} says={STEP_SAYS} menu={shut} opens={m.sprout?.open?.id} />;
      case 'talk':
        return item(b.label, () => dock.open(b.id));
      case 'link':
        return (
          <a key={b.label} role="menuitem" href={b.href}>
            {b.label}
          </a>
        );
      default:
        return null;
    }
  };
  const onBar = (kind: string): boolean => c.bar.some((b) => b.kind === kind);
  const floor = m.agents?.floor;
  const talks = (m.start?.runs ?? []).filter((r) => r.id !== m.sprout?.open?.id);
  return (
    <details className="item-more nw-menu" open={shown} onToggle={(e) => (e.currentTarget.open ? setShown(true) : shut())}>
      <summary className="btn ghost sm" aria-label="More acts">
        <Icon name="more" size={15} />
      </summary>
      <div className="menu" role="menu">
        {snoozing && m.snooze ? (
          <SnoozeChoices items={[m.key]} choices={m.snooze.choices} onDone={shut} />
        ) : (
          <>
            {m.flow || (m.track && !m.got) ? <Road steps={m.got ? undefined : m.track} flow={m.flow} /> : null}
            {m.locked ? null : c.more.map(extra)}
            {c.menuStart && !m.locked && (m.builds || m.start?.default) ? item(m.ahead?.ask ? 'Ask to start' : 'Start', starts.menu, 'Start it: it says what to know first, and you decide') : null}
            {c.menuPlaces && !m.locked ? starts.others.map((x) => item(`Start on ${x.title}`, () => starts.on(x))) : null}
            {(m.ahead?.warnings ?? []).flatMap((x) => x.fixes.flatMap((f) => (f.call ? [item(f.label, () => void w.run(f.call!.method, f.call!.url, f.call!.body), 'It runs in the same plan, before this one')] : [])))}
            {m.locked ? null : c.menu.map(move)}
            {m.author && !m.locked && !onBar('let-go') ? item(m.held ? 'Stop working on it' : "I'm working on it", post(m.held ? 'release' : 'hold', { person: 'me' })) : null}
            {onBar('watch') ? null : item(m.watching ? 'Stop watching' : 'Watch', post(m.watching ? 'release' : 'hold', { watch: true }), m.watching ? 'Stop hearing about it' : 'Hear when it moves, without working on it')}
            {m.snooze && !m.snooze.until && !m.snooze.follows ? (
              <button role="menuitem" type="button" title="Take it out of your Inbox until later" onClick={() => setSnoozing(true)}>
                Snooze
              </button>
            ) : null}
            {item('Pin to a dashboard', () => open({ kind: 'pin' }))}
            {floor?.claimed ? item('Steer the agent', () => open({ kind: 'steer' }), 'Tell the agent at work what to do differently') : null}
            {talks.map((r) => item(`Open ${r.title || 'the Sprout conversation'}`, () => dock.open(r.id), r.state === 'working' ? 'It works now: open it to talk to it as it does' : 'Read what Sprout said about it'))}
            {m.chart ? item('Shape this', () => void w.run('POST', '/api/v1/items/batch', m.chart), 'Hand it to your agents to chart: where it ends, what it does not know yet, and what blocks what') : null}
            {m.findProof && !onBar('proof') ? item('Find proof in mail and Teams', () => open({ kind: 'proof' }), 'For work done outside the hub') : null}
            {m.showcaseAsk?.may && !m.locked ? (m.showcaseAsk.asked ? item('Stop asking for a showcase', () => void w.run('POST', `${m.api}/showcase`, { unask: true }), 'Its builder no longer makes or updates the page') : item('Ask for a showcase', () => open({ kind: 'showcase' }), 'Its builder makes one page that shows it off, when it is done')) : null}
            {(m.presses ?? []).map((r) => item(r.words, () => void w.run('POST', `${m.api}/rule`, { rule: r.id }), r.name))}
            {m.stamp ? item('Start one like this', () => open({ kind: 'stamp' }), 'A copy of it and every part under it, as new work') : null}
            {c.hand.map((to) => {
              const o = m.state.moves.find((x) => x.to === to);
              return o ? item(`${o.button} by hand`, () => press(to), `${o.label}: you take it and work it yourself`) : null;
            })}
            {m.epic ? c.ends.map((e) => item(e.label, () => press(e.to), undefined, 'on-phone')) : null}
            {title?.may ? item('Rename', () => title.edit(true), undefined, 'on-phone') : null}
            {title?.may && title.closed ? item('Remove', title.remove, undefined, 'on-phone') : null}
            {m.feedback ? item('Something is wrong', () => open({ kind: 'feedback' }), 'Say what is wrong with the shipped work: one problem opens it again, and several each become new work') : null}
          </>
        )}
      </div>
      <WriteError text={w.error} />
    </details>
  );
}
