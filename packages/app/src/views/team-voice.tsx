/**
 * The voice a team publishes in, and the organization's (VAN-5097): how it
 * sounds, what it never does, and what each kind of page adds. The team's
 * owners change it and everyone in the space reads it; the organization's
 * part holds for every team and is shown under the team's own.
 */
import { useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { TeamVoiceModel } from '../../../hub/src/web/your-sprout.ts';
import { isBlankTeam, KIND_WORDS, KINDS, type TeamVoice } from '../../../hub/src/voice/model.ts';
import { WriteError } from '../kit/controls.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { Sec } from '../kit/settings.tsx';
import { useWrite } from '../lib/write.ts';
import { Words } from './sprout-card.tsx';
import { Bring, EditRow, StudyButton, StudyLine, Styles, Suggestions, useVoiceSave, Versions } from './voice-kit.tsx';

/** One half of the voice on a card; whoever may change it presses the card. */
function Half({ title, text, none, mine, busy, onSave }: { readonly title: string; readonly text: string; readonly none: string; readonly mine: boolean; readonly busy: boolean; readonly onSave: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  if (open)
    return (
      <div className="ys-card">
        <b>{title}</b>
        <Words
          label={title}
          kept={text}
          rows={5}
          max={60_000}
          busy={busy}
          onCancel={() => setOpen(false)}
          onSave={(x) => {
            onSave(x);
            setOpen(false);
          }}
        />
      </div>
    );
  const body = (
    <>
      <b>{title}</b>
      <p className={text ? 'ys-prose' : 'blank'}>{text || none}</p>
    </>
  );
  return mine ? (
    <button type="button" className="ys-card" title="Press to change it" onClick={() => setOpen(true)}>
      {body}
    </button>
  ) : (
    <div className="ys-card">{body}</div>
  );
}

const NONE = { docs: 'Nothing more than the above.', blog: 'Nothing more than the above.', news: 'Nothing more than the above.' } as const;
const HINT = { docs: 'Like: Steps first. One job a page.', blog: 'Like: The result in the title. A little warmth.', news: 'Like: What changed, who it is for, what to do.' } as const;

const orgText = (v: TeamVoice): string => [v.sound.trim(), v.never.trim() && `Never: ${v.never.trim()}`, ...KINDS.map((k) => v.kinds[k].trim() && `${KIND_WORDS[k]}: ${v.kinds[k].trim()}`)].filter(Boolean).join('\n');

/** The whole of a publishing voice under its page's own heading. */
export function TeamVoiceBody({ m, whose }: { readonly m: TeamVoiceModel; readonly whose: 'team' | 'organization' }) {
  const w = useWrite();
  const save = useVoiceSave(m, w);
  const [old, setOld] = useState(false);
  const v = m.voice;
  const set = (change: Partial<TeamVoice>): void => void save({ ...v, ...change });
  const none = m.mine ? 'Nothing yet. Press to write it.' : 'Nothing yet.';
  return (
    <>
      <WriteError text={w.error} />
      <StudyLine study={m.study} />
      <div className="ys-grid">
        <Half title="How we sound" text={v.sound} none={none} mine={m.mine} busy={w.busy} onSave={(sound) => set({ sound })} />
        <Half title="Never" text={v.never} none={none} mine={m.mine} busy={w.busy} onSave={(never) => set({ never })} />
      </div>
      {m.mine && isBlankTeam(v) ? (
        <Sec id="bring" title={`Already wrote down how the ${whose} sounds?`}>
          <Bring api={m.api} as="profile" line="Bring it in whole, from a page or a file. It becomes version 1." />
        </Sec>
      ) : null}
      <Sec id="kinds" className="ys-rule" title="What each kind adds">
        {KINDS.map((k) => (
          <EditRow key={k} label={KIND_WORDS[k]} text={v.kinds[k]} none={NONE[k]} hint={HINT[k]} mine={m.mine} busy={w.busy} onSave={(x) => set({ kinds: { ...v.kinds, [k]: x } })} />
        ))}
      </Sec>
      {m.org && !isBlankTeam(m.org) ? (
        <Sec id="org" title="From the organization" act={<span className="ys-pill n">Holds for every team</span>}>
          <p className="ys-prose all ys-in">{orgText(m.org)}</p>
        </Sec>
      ) : null}
      {m.mine ? <Suggestions m={m} team /> : null}
      <Styles list={v.styles} mine={m.mine} busy={w.busy} onChange={(styles) => set({ styles })} />
      {m.mine ? (
        <Sec
          id="versions"
          title="Versions"
          act={
            <button type="button" className="btn sm" aria-expanded={old} onClick={() => setOld(!old)}>
              {old ? 'Hide' : 'Show'}
            </button>
          }
        >
          {old ? <Versions m={m} /> : <p className="ys-none ys-in">Every save is kept. You can put any of them back.</p>}
        </Sec>
      ) : null}
    </>
  );
}

export function TeamVoiceView({ view: m }: { readonly view: ViewOf<'team-voice'> }) {
  const w = useWrite();
  return (
    <div className="ys">
      <PageHeader title="Publishing voice" sub={['For anything this team puts out for many people to read.']} {...(m.mine ? { actions: <StudyButton m={m} label="Study our pages" w={w} /> } : {})} />
      <WriteError text={w.error} />
      <TeamVoiceBody m={m} whose="team" />
    </div>
  );
}

/** The organization's part, on the admin Writing page, where its writing rules live. */
export function OrgVoice({ m }: { readonly m: TeamVoiceModel }) {
  const w = useWrite();
  return (
    <section className="ys ys-org" aria-labelledby="h-org-voice">
      <div className="ys-orgh">
        <div>
          <h2 id="h-org-voice">Publishing voice</h2>
          <p>Holds for every team, in anything put out for many people to read. Each team adds to it in its own space.</p>
        </div>
        {m.mine ? <StudyButton m={m} label="Study our pages" w={w} /> : null}
      </div>
      <WriteError text={w.error} />
      <TeamVoiceBody m={m} whose="organization" />
    </section>
  );
}
