/**
 * What Sprout found (VAN-5097): how many messages it read for each group,
 * how each was written, and what it could not tell by itself: whether a
 * person belongs in a group, and which of a few messages sounds right
 * where it read too little to say. It shows counts and links, never a
 * message it kept, for it keeps none.
 */
import { useState } from 'react';
import type { PersonVoice } from '../../../hub/src/voice/model.ts';
import type { Suggestion } from '../../../hub/src/voice/suggestions.ts';
import type { Found } from '../../../hub/src/voice/study.ts';
import { Alert } from '../kit/alert.tsx';
import { WriteError } from '../kit/controls.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { Sec } from '../kit/settings.tsx';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { asksOf, Bring, changesOf, running, SeenList, StudyButton, StudyLine, type VoiceAt } from './voice-kit.tsx';

const n = (v: number): string => v.toLocaleString('en-US');
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const month = (at: string): string => new Date(at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

/** One of a group, as a question says it: Close peers, a close peer. */
export function oneOf(group: string): string {
  const one = group.toLowerCase().replace(/ies$/, 'y').replace(/([^s])s$/, '$1');
  return `${/^[aeiou]/.test(one) ? 'an' : 'a'} ${one}`;
}

function Bar({ label, value, most, words, tone }: { readonly label: string; readonly value: number; readonly most: number; readonly words: string; readonly tone?: 'warn' | 'dim' }) {
  return (
    <div className="ys-bar">
      <span>{label}</span>
      <span aria-hidden="true">
        <i className={tone} style={{ width: `${most ? Math.max(value ? 1 : 0, (value / most) * 100) : 0}%` }} />
      </span>
      <span>
        {n(value)}, {words}
      </span>
    </div>
  );
}

function Ask({ s, m }: { readonly s: Suggestion; readonly m: VoiceAt<PersonVoice> }) {
  const w = useWrite();
  const { say } = useActs();
  const [open, setOpen] = useState(false);
  const settle = (body: Record<string, unknown>, word: string): void => void w.run('POST', `${m.api}/suggestions/${encodeURIComponent(s.id)}`, body).then((ok) => ok && say(word));
  const see = s.evidence.seen.length ? (
    <button type="button" className="btn sm ghost" aria-expanded={open} onClick={() => setOpen(!open)}>
      See {s.evidence.seen.length} {s.evidence.seen.length === 1 ? 'message' : 'messages'}
    </button>
  ) : null;
  if (s.kind === 'place') {
    const group = m.voice.groups.find((g) => g.id === s.body.group)?.name ?? s.body.group;
    const one = oneOf(group);
    return (
      <div className="ys-df">
        <div className="l">
          <b>
            Is {s.body.person.name} {one}?
          </b>
          <span>{s.body.like}</span>
        </div>
        <div className="ys-acts">
          <button type="button" className="btn sm primary" disabled={w.busy} onClick={() => settle({ take: true }, `${s.body.person.name} is in ${group}.`)}>
            Yes, {one.replace(/^an? /, '')}
          </button>
          <button type="button" className="btn sm" disabled={w.busy} onClick={() => settle({ take: false }, 'They stay with everyone else.')}>
            No, everyone else
          </button>
          {see}
        </div>
        {open ? <SeenList e={s.evidence} /> : null}
        <WriteError text={w.error} />
      </div>
    );
  }
  if (s.kind !== 'pick') return null;
  return (
    <div className="ys-df">
      <div className="l">
        <b>{s.body.ask}</b>
      </div>
      <div className="ys-picks">
        {s.body.options.map((o, i) => (
          <button key={o.text} type="button" disabled={w.busy} onClick={() => settle({ take: true, pick: i }, 'Got it. That is how it writes to them.')}>
            {o.text}
          </button>
        ))}
      </div>
      <div className="ys-acts">
        <button type="button" className="btn sm ghost" disabled={w.busy} onClick={() => settle({ take: false }, 'Fine. Tune that group by hand when you like.')}>
          None of these
        </button>
      </div>
      <WriteError text={w.error} />
    </div>
  );
}

function Ways({ f }: { readonly f: Found }) {
  const thin = f.groups.filter((g) => !g.clear);
  const most = Math.max(...f.groups.map((g) => g.count), 0);
  return f.groups.length ? (
        <Sec id="ways" title={`You write in ${NUMBERS[f.groups.length] ?? f.groups.length} ${f.groups.length === 1 ? 'way' : 'ways'}`}>
          <div className="ys-bars">
            {f.groups.map((g) => (
              <Bar key={g.id} label={g.name} value={g.count} most={most} words={g.clear ? 'clear' : 'thin'} {...(g.clear ? {} : { tone: 'warn' as const })} />
            ))}
          </div>
          {thin.length ? (
            <Alert tone="warn" closable={false} className="ys-inset" more="Sprout will not guess from that. It asks you to pick between a few samples.">
              {thin[0]!.count ? `Only ${n(thin[0]!.count)} ${thin[0]!.count === 1 ? 'message' : 'messages'} went to ${thin[0]!.name}.` : `No message went to ${thin[0]!.name}.`}
            </Alert>
          ) : null}
          {f.noTitles ? <p className="ys-note">The company directory would not give Sprout anyone's title, so only the people you placed by name are in a group.</p> : null}
        </Sec>
  ) : null;
}

function Sorted({ f }: { readonly f: Found }) {
  const made = f.made;
  const top = made ? Math.max(made.edited, made.typed, made.asis, made.ai) : 0;
  return made ? (
        <Sec id="read" title="What Sprout read" lead={`Sent mail and Teams${f.since ? `, back to ${month(f.since)}` : ''}. No message is kept.`}>
          <h3 className="ys-h3">How each message was written</h3>
          <div className="ys-bars">
            <Bar label="You edited a draft" value={made.edited} most={top} words="most weight" />
            <Bar label="You typed it" value={made.typed} most={top} words="full" />
            <Bar label="Draft, sent as is" value={made.asis} most={top} words="a little" tone="dim" />
            <Bar label="Looks like Copilot" value={made.ai} most={top} words={f.mostlyAi ? 'your voice now' : 'left out'} tone="warn" />
          </div>
          {f.mostlyAi ? (
            <Alert tone="warn" closable={false} className="ys-inset" more="It suggests ways to sound more human on your voice page.">
              Most of what you send is AI written, so Sprout took that as your voice.
            </Alert>
          ) : (
            <Alert closable={false} className="ys-inset" more="It then offers ways to sound more human.">
              If most of what you send is AI written, Sprout says so and takes that as your voice.
            </Alert>
          )}
        </Sec>
  ) : null;
}

export function VoiceFound({ m }: { readonly m: VoiceAt<PersonVoice> }) {
  const w = useWrite();
  const asks = asksOf(m);
  const changes = changesOf(m).length;
  const found = m.study?.state === 'done' ? m.study.found : undefined;
  return (
    <div className="ys">
      <PageHeader title="What Sprout found" sub={[found ? 'It read your sent mail and Teams, and who each one went to.' : 'Nothing yet. It reads your sent mail and Teams, and who each one went to.']} actions={found ? <span className="ys-pill k">Done in the background</span> : <StudyButton m={m} label="Study my writing" w={w} />} />
      <WriteError text={w.error} />
      <StudyLine study={running(m.study) || m.study?.state === 'failed' ? m.study : undefined} />
      {changes ? (
        <p className="ys-line">
          {changes === 1 ? '1 suggestion waits' : `${changes} suggestions wait`} on your voice. <a href="/settings/sprout/voice">Look at {changes === 1 ? 'it' : 'them'}</a>
        </p>
      ) : null}
      {found ? <Ways f={found} /> : null}
      {asks.length ? (
        <Sec id="asks" title={asks.length === 1 ? 'It has a question' : `It has ${NUMBERS[asks.length] ?? asks.length} questions`}>
          {asks.map((s) => (
            <Ask key={s.id} s={s} m={m} />
          ))}
        </Sec>
      ) : null}
      {found ? <Sorted f={found} /> : null}
      <Sec id="more" title="Want to add more?" act={<span className="ys-pill n">Optional</span>}>
        <Bring api={m.api} as="like" line="Point at writing you like, even if you did not write it." />
      </Sec>
      {found ? (
        <div className="ys-acts">
          <StudyButton m={m} label="Study my writing again" w={w} />
        </div>
      ) : null}
    </div>
  );
}
