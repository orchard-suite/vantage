/**
 * How to talk to me (VAN-5096): six quick picks between two real answers,
 * then a switch for each, with one made-up exchange that changes as they
 * do. Each side of a pick writes one fixed line, which the page shows. What
 * the organization sets for everyone is there, and always on.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { TALK, TALK_ASK, TALK_START, talkLines, talkOf, talkSample, type TalkChoice } from '../../../hub/src/cards/fields.ts';
import { Segmented, Switch, WriteError } from '../kit/controls.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { Sec } from '../kit/settings.tsx';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { Line } from './sprout-card.tsx';
import { Leaf } from './your-sprout.tsx';

const named = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function SproutTalkView({ view: m }: { readonly view: ViewOf<'sprout-talk'> }) {
  const w = useWrite();
  const { say } = useActs();
  const kept = talkOf(m.answers);
  const saved = Object.keys(kept).length > 0;
  const [t, setT] = useState<Readonly<Record<string, string>>>({ ...TALK_START, ...kept });
  const [at, setAt] = useState(0);
  const [words, setWords] = useState(false);
  const picks = TALK.filter((c): c is TalkChoice & { readonly pick: readonly [string, string] } => c.pick !== undefined && !m.everyone.includes(c.id));
  const now = picks[Math.min(at, picks.length - 1)];
  const set = (id: string, v: string): void => setT((x) => ({ ...x, [id]: v }));
  const shown = { ...t, ...Object.fromEntries(m.everyone.map((id) => [id, TALK.find((c) => c.id === id)?.a.value ?? ''])) };
  const moved = !saved || TALK.some((c) => !m.everyone.includes(c.id) && t[c.id] !== (kept[c.id] ?? TALK_START[c.id]));
  const save = (answers: Readonly<Record<string, string>>, word: string): void => void w.run('PUT', '/api/v1/me/sprout/cards/talk', { answers }).then((ok) => ok && say(word));
  return (
    <div className="ys">
      <PageHeader
        title="How to talk to me"
        sub={['Which answer would you rather get?']}
        {...(now
          ? {
              actions: (
                <span className="ys-steps">
                  {picks.map((c, i) => (
                    <button key={c.id} type="button" className={i <= at ? 'd' : undefined} aria-label={`Pick ${i + 1}: ${c.label}`} aria-current={i === at ? 'step' : undefined} onClick={() => setAt(i)} />
                  ))}
                  <span>
                    {at + 1} of {picks.length}
                  </span>
                </span>
              ),
            }
          : {})}
      />
      <WriteError text={w.error} />
      {now ? (
        <div className="ys-ab" role="group" aria-label={now.label}>
          {([now.a, now.b] as const).map((side, i) => (
            <button
              key={side.value}
              type="button"
              aria-pressed={t[now.id] === side.value}
              onClick={() => {
                set(now.id, side.value);
                if (at < picks.length - 1) setAt(at + 1);
              }}
            >
              <b>{i ? 'B' : 'A'}</b>
              <span>{now.pick[i]}</span>
            </button>
          ))}
        </div>
      ) : null}
      <Sec
        id="tune"
        className="ys-rule"
        title="Fine tuning"
        {...(m.persona
          ? {
              act: (
                <a className="ys-pill n" href="/settings/sprout/engine">
                  Starts from: {named(m.persona)} style
                </a>
              ),
            }
          : {})}
      >
        {TALK.map((c) =>
          m.everyone.includes(c.id) ? (
            <Line key={c.id} label={c.label} small="Your organization already asks for this, so it is always on.">
              <span className="ys-pill n">Set for everyone</span>
            </Line>
          ) : (
            <Line key={c.id} label={c.label}>
              {c.switch ? <Switch on={t[c.id] === c.a.value} label={c.label} onFlip={(on) => set(c.id, on ? c.a.value : c.b.value)} /> : <Segmented label={c.label} options={[c.a, c.b].map((x) => ({ label: x.label, value: x.value, pressed: t[c.id] === x.value }))} onPick={(v) => set(c.id, v)} />}
            </Line>
          ),
        )}
      </Sec>
      <div className="ys-say" aria-live="polite">
        <small>You ask: "{TALK_ASK}"</small>
        <span>
          <Leaf size={20} />
          <span>{talkSample(shown)}</span>
        </span>
      </div>
      {words ? (
        <ul className="ys-lines">
          {talkLines(t, m.everyone).map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
      <div className="ys-acts">
        <button type="button" className="btn primary" disabled={w.busy || !moved} onClick={() => save(t, 'Saved. New conversations follow it.')}>
          Save
        </button>
        <button type="button" className="btn ghost" aria-expanded={words} onClick={() => setWords(!words)}>
          {words ? 'Hide the words' : 'See the words this writes'}
        </button>
        {saved ? (
          <button type="button" className="btn ghost" disabled={w.busy} onClick={() => save({}, 'Cleared. Sprout talks to you in your organization\'s style.')}>
            Clear
          </button>
        ) : null}
      </div>
    </div>
  );
}
