/**
 * One note as its page draws it (VAN-5017): a row of one line, its
 * headline, with whose it is or where it stands at its left and when at its
 * right, that opens to every word said under it and to what the reader may
 * do about it. A question that was settled reads as what came of it, under
 * what was asked. Everything a person does to a note happens inside it.
 */
import { FirstSaid } from './first-said.tsx';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { toWho } from '../../../hub/src/auth/address.ts';
import { dayOf, minuteText, nearDay } from '../../../hub/src/day.ts';
import { OUTCOME_MAX } from '../../../hub/src/tracking/note-events.ts';
import type { NoteEdit, NoteRow, NoteSaid, NoteWriter } from '../../../hub/src/web/notes-model.ts';
import { useActs } from '../lib/acts.tsx';
import { agentWords } from '../lib/people.ts';
import { useWrite } from '../lib/write.ts';
import { MenuButton, WriteError, type MenuItem } from './controls.tsx';
import { Icon } from './icon.tsx';
import { AgentMark, PersonFace, PersonName } from './marks.tsx';
import { MailBox } from './note-mail.tsx';
import { DraftActs } from './draft-reply.tsx';
import { EditBox, LineBox, ReplyBox, type NotePlace } from './note-box.tsx';
import { Time } from './time.tsx';

/** When something was said, as every row of notes says it: today, 9:40 AM. */
export const At = ({ at }: { readonly at: string }) => <Time at={at}>{`${nearDay(dayOf(at))}, ${minuteText(at)}`}</Time>;

/** What the notes of a page share: where they are written, and what the page around them adds. */
export interface NoteScene extends NotePlace {
  /** The reader may write here. */
  readonly may: boolean;
  /** The address of a note, to copy. */
  readonly link: (r: NoteRow) => string;
  /** What a row says before its own words under the headline: the boxes it points at. */
  readonly about?: (r: NoteRow) => string | undefined;
  /** Where the part a note is on stands: gone from the page, or how to show it there. */
  readonly part?: (r: NoteRow) => { readonly gone: boolean; readonly show?: (() => void) | undefined };
  /** The reader may accept a change a note proposes. */
  readonly canEdit?: boolean;
  /** The reader rests on a row, or leaves it. */
  readonly peek?: (r: NoteRow | undefined) => void;
}

/** Who wrote it, as a face: a person's, an agent's with whose it is, the tracker's mark, or the hub's own. */
function WriterFace({ w }: { readonly w: NoteWriter }) {
  if (w.by === 'agent') return <AgentMark a={w.shown ?? { label: w.who }} />;
  if (w.by === 'person') return <PersonFace who={toWho(w.who)} size="row" />;
  if (w.by === 'tracker')
    return (
      <span className="src-mark" title={`From ${w.from ?? w.who}`} role="img" aria-label={`From ${w.from ?? w.who}`}>
        <Icon name="jira" size={14} />
      </span>
    );
  return (
    <span className="src-mark" aria-hidden="true">
      <Icon name={w.by === 'rule' ? 'flow' : w.by === 'help' ? 'book' : 'check'} size={14} />
    </span>
  );
}

/** What stands at a row's left: a dot while it waits, filled when it waits on the reader; a tick once settled; else whose note it is. */
function Flag({ r }: { readonly r: NoteRow }) {
  if (r.group === 'open') return <i className={r.yours ? 'nt-dot' : 'nt-dot nt-ring'} aria-hidden="true" />;
  if (r.group === 'settled') return <i className="nt-ok" aria-hidden="true" />;
  return (
    <span className="nt-f">
      <WriterFace w={r.said[0]!.writer} />
    </span>
  );
}

const READS = { public: 'The asker reads this', team: 'The team reads this' } as const;

/** Who said it, from where, and when. The first of a note leaves its face and its time to the row above it. */
function By({ s, first }: { readonly s: NoteSaid; readonly first: boolean }) {
  const w = s.writer;
  const place = w.by === 'agent' ? w.shown?.place?.text : w.by === 'tracker' ? `in ${w.from}` : w.by === 'help' ? 'from the help pages' : undefined;
  return (
    <p className="nt-by">
      {first ? null : <WriterFace w={w} />}
      <b>{w.by === 'person' ? <PersonName who={w.who}>{w.name}</PersonName> : w.by === 'agent' ? agentWords(w.shown ?? { label: w.who }) : w.name}</b>
      {place ? <span>{place}</span> : null}
      {s.did ? <span>{s.did}</span> : null}
      {first ? null : <At at={s.at} />}
      {s.outside ? <span>by email</span> : null}
      {s.draft ? <span>A draft reply</span> : s.sentBy ? <span>{`Sent by ${s.sentBy}`}</span> : null}
      {s.draft ? null : s.mailed ? s.mailed.map((m) => <span key={m}>{m}</span>) : s.audience && !first && !s.outside ? <span>{s.asker ? 'From the asker' : READS[s.audience]}</span> : null}
    </p>
  );
}

/** What the reader is doing in an open note. */
type Doing = { readonly act: 'reply' | 'settle' | 'mail' | 'mail-reply' } | { readonly act: 'edit' | 'drop'; readonly said: NoteSaid };

const enc = encodeURIComponent;

/** Where each change to a note goes, by the store that holds it. */
const CALLS = {
  item: {
    note: (api: string, id: string) => `${api}/notes/${enc(id)}`,
    drop: (at: string, why: string) => ['POST', `${at}/retract`, why ? { reason: why } : {}] as const,
    settle: (at: string, outcome: string) => ['POST', `${at}/settle`, { outcome }] as const,
    reopen: (at: string) => ['POST', `${at}/reopen`, {}] as const,
  },
  comments: {
    note: (api: string, id: string) => `${api}/${enc(id)}`,
    drop: (at: string, why: string) => ['DELETE', `${at}${why ? `?why=${enc(why)}` : ''}`, undefined] as const,
    settle: (at: string, note: string) => ['POST', `${at}/resolve`, { resolved: true, note }] as const,
    reopen: (at: string) => ['POST', `${at}/resolve`, { resolved: false }] as const,
  },
};

/** How much of a passage a closed row quotes. */
const QUOTED = 90;
const goneOf = (r: NoteRow, scene: NoteScene): boolean => scene.part?.(r).gone ?? r.part?.place === 'changed';

/** What a note is on, for the line under its headline. */
function onSays(r: NoteRow, scene: NoteScene): string | undefined {
  const p = r.part;
  if (p && goneOf(r, scene)) return 'The part it was on has changed';
  if (p?.on.kind === 'passage') {
    const words = p.words.replace(/\s+/g, ' ').trim().replace(/\.$/, '');
    return `On \u201c${words.length > QUOTED ? `${words.slice(0, QUOTED).trimEnd()}\u2026` : words}\u201d`;
  }
  return p && p.on.kind !== 'box' ? `About ${p.words.replace(/^Slide /, 'slide ')}` : scene.about?.(r);
}

/** The words of the page a note is on: a press shows them there. Once they are gone, what they said. */
function On({ r, scene }: { readonly r: NoteRow; readonly scene: NoteScene }) {
  const p = r.part;
  if (!p) return null;
  if (goneOf(r, scene))
    return (
      <p className="nt-on nt-gone">
        This part changed since. It was on:
        <span dir="auto">{p.words}</span>
      </p>
    );
  if (p.on.kind !== 'passage' && p.on.kind !== 'slide') return null;
  const show = scene.part?.(r).show;
  return show ? (
    <button type="button" className="nt-on" dir="auto" title="Show it on the page" onClick={show}>
      {p.words}
    </button>
  ) : (
    <p className="nt-on" dir="auto">
      {p.words}
    </p>
  );
}

/** A change to the page's words that a note proposes: what goes, what comes, and the yes it waits for. */
function Proposed({ e, may, busy, rule }: { readonly e: NoteEdit; readonly may: boolean; readonly busy: boolean; readonly rule: (accept: boolean) => void }) {
  const says = e.state === 'accepted' ? 'Accepted. The page says this now.' : e.state === 'declined' ? 'Declined' : may ? 'Proposed edit' : 'Waits for someone who can edit the page';
  return (
    <div className="nt-fix" role="group" aria-label="Proposed edit">
      <div className="nt-was">
        <del dir="auto">{e.old}</del>
        {e.new ? <ins dir="auto">{e.new}</ins> : null}
      </div>
      <p>
        <span>{says}</span>
        {e.state === 'open' && may ? (
          <>
            <button type="button" className="btn sm" disabled={busy} onClick={() => rule(false)}>
              Decline
            </button>
            <button type="button" className="btn sm primary" disabled={busy} onClick={() => rule(true)}>
              Accept
            </button>
          </>
        ) : null}
      </p>
    </div>
  );
}

function Opened({ r, scene }: { readonly r: NoteRow; readonly scene: NoteScene }) {
  const w = useWrite();
  const acts = useActs();
  const [doing, setDoing] = useState<Doing>();
  const calls = CALLS[scene.port];
  const at = (id: string): string => calls.note(scene.api, id);
  const done = (): void => setDoing(undefined);
  const root = r.said[0]!;
  const reply = r.said.findLast((s, i) => i > 0 && !!s.edit);
  const whose = reply?.writer.name === 'You' ? 'your' : `${reply?.writer.name.split(' ')[0]}'s`;
  const more: MenuItem[] = [
    ...(root.edit && !root.mailed ? [{ label: 'Edit', value: 'edit' }] : []),
    ...(reply && !reply.mailed ? [{ label: `Edit ${whose} reply`, value: 'edit-reply' }] : []),
    ...(root.edit && root.audience && !root.mailed && !root.outside && !root.draft ? [{ label: root.audience === 'public' ? 'Keep it for the team' : 'Let the asker read it', value: 'audience' }] : []),
    // A note the team wrote goes out as it stands; one that came back, or has files, does not.
    ...(scene.mails && root.edit && root.audience === 'team' && !root.mailed && !root.outside && !root.files?.length && !r.mailTo ? [{ label: 'Send by email', value: 'mail' }] : []),
    ...(root.drop ? [{ label: 'Take it back', value: 'drop' }] : []),
    ...(reply?.drop ? [{ label: `Take ${whose} reply back`, value: 'drop-reply' }] : []),
    { label: 'Copy its link', value: 'link' },
  ];
  const pick = (v: string): void => {
    if (v === 'edit') setDoing({ act: 'edit', said: root });
    if (v === 'edit-reply') setDoing({ act: 'edit', said: reply! });
    if (v === 'mail') setDoing({ act: 'mail' });
    if (v === 'drop') setDoing({ act: 'drop', said: root });
    if (v === 'drop-reply') setDoing({ act: 'drop', said: reply! });
    if (v === 'audience') void w.run('PATCH', at(root.id), { audience: root.audience === 'public' ? 'team' : 'public' }, scene.after);
    if (v === 'link')
      void navigator.clipboard.writeText(scene.link(r)).then(
        () => acts.say('Copied the link to the note'),
        () => acts.say('The browser did not let the page copy'),
      );
  };
  const reopen = (): void => {
    const [method, url, body] = calls.reopen(at(r.id));
    void w.run(method, url, body, scene.after);
  };
  return (
    <div className="nt-in" id={`${r.anchor}-in`}>
      <On r={r} scene={scene} />
      {r.said.map((s, i) => (
        <div key={s.id} className="nt-one">
          <By s={s} first={i === 0} />
          {doing?.act === 'edit' && doing.said.id === s.id ? <EditBox at={scene} call={['PATCH', at(s.id)]} id={s.id} text={s.edit!.text} names={s.edit!.names} onClose={done} /> : s.html ? <div className="nt-w" dangerouslySetInnerHTML={{ __html: s.html }} /> : null}
          {s.draft ? <DraftActs at={scene} id={s.id} d={s.draft} /> : null}
          {s.proposes ? <Proposed e={s.proposes} may={!!scene.canEdit && r.group === 'open'} busy={w.busy} rule={(accept) => void w.run('POST', `${at(s.id)}/edit`, { accept }, scene.after)} /> : null}
          {s.first ? (
            <FirstSaid text={s.first} />
          ) : null}
          {s.files?.length ? (
            <p className="nt-links">
              {s.files.map((f) => (
                <a key={f.id} href={f.href ?? `${scene.api}/files/${enc(f.id)}`}>
                  {f.name}
                </a>
              ))}
            </p>
          ) : null}
        </div>
      ))}
      {r.chat ? (
        <p className="nt-links">
          <a href={r.chat}>See why in your chat</a>
        </p>
      ) : null}
      {doing?.act === 'reply' ? <ReplyBox at={scene} to={r.id} onClose={done} /> : null}
      {doing?.act === 'mail-reply' ? <MailBox at={scene} note={r.id} answers to={r.mailTo} onClose={done} /> : null}
      {doing?.act === 'mail' ? <MailBox at={scene} note={root.id} answers={false} text={root.edit!.text} names={root.edit!.names} onClose={done} /> : null}
      {doing?.act === 'settle' ? <LineBox after={scene.after} draft={`settle:${scene.api}:${r.id}`} label={root.audience === 'public' ? 'What came of it? The asker reads this line' : 'What came of it? One line stays on the page'} max={OUTCOME_MAX} need button="Settle" callOf={(line) => calls.settle(at(r.id), line)} onClose={done} /> : null}
      {doing?.act === 'drop' ? <LineBox after={scene.after} draft={`drop:${scene.api}:${doing.said.id}`} label="Why it goes (you can leave this empty)" max={300} need={false} button="Take it back" callOf={(line) => calls.drop(at(doing.said.id), line)} onClose={done} /> : null}
      {doing ? null : (
        <div className="nt-acts">
          {scene.may ? (
            <button type="button" className="oi-link" onClick={() => setDoing({ act: 'reply' })}>
              Reply
            </button>
          ) : null}
          {scene.mails && r.mailTo ? (
            <button type="button" className="oi-link" onClick={() => setDoing({ act: 'mail-reply' })}>
              Reply by email
            </button>
          ) : null}
          {!scene.may || r.ask || r.said.some((s) => s.draft) ? null : r.group === 'settled' ? (
            <button type="button" className="oi-link" disabled={w.busy} onClick={reopen}>
              Open again
            </button>
          ) : (
            <button type="button" className="oi-link" onClick={() => setDoing({ act: 'settle' })}>
              Settle
            </button>
          )}
          <MenuButton className="oi-link" align="left" label="More" ariaLabel="More to do with this note" items={more} onPick={pick} />
        </div>
      )}
      <WriteError text={w.error} />
    </div>
  );
}

/** A row that opens: its flag, its words, its time, and what it holds. */
export function OpenRow({ kind, id, flag, over, head, sub, at, on, press, onRest, children }: { readonly kind: 'open' | 'decided' | 'note' | 'quiet'; readonly id: string; readonly flag?: ReactNode; readonly over?: string | undefined; readonly head: ReactNode; readonly sub?: string | undefined; readonly at: string; readonly on: boolean; readonly press: () => void; readonly onRest?: ((here: boolean) => void) | undefined; readonly children: ReactNode }) {
  const rest = onRest ? { onMouseEnter: () => onRest(true), onMouseLeave: () => onRest(false), onFocus: () => onRest(true), onBlur: () => onRest(false) } : {};
  return (
    <li className={`nt-r ${kind}${on ? ' on' : ''}`} id={id} {...rest}>
      <button type="button" className="nt-b" aria-expanded={on} aria-controls={`${id}-in`} onClick={press}>
        <span className="nt-l">{flag}</span>
        <span className="nt-t">
          {over ? <span className="nt-s" dangerouslySetInnerHTML={{ __html: over }} /> : null}
          <span className="nt-h">{head}</span>
          {sub ? <span className="nt-s">{sub}</span> : null}
        </span>
        <span className="nt-at">
          <At at={at} />
        </span>
        <i className="nt-ch" aria-hidden="true" />
      </button>
      {on ? children : null}
    </li>
  );
}

const hear = (changed: () => void): (() => void) => {
  window.addEventListener('hashchange', changed);
  return () => window.removeEventListener('hashchange', changed);
};

/** Whether the address names a place here: `#note-7` on a page, `#view?note=7` beside a diagram, whose address says its view first. */
export function useNamed(): (anchor: string) => boolean {
  const hash = useSyncExternalStore(hear, () => location.hash, () => '');
  const q = hash.indexOf('?');
  const note = q < 0 ? null : new URLSearchParams(hash.slice(q + 1)).get('note');
  const named = note ? `note-${note}` : hash.slice(1);
  return (anchor) => anchor === named;
}

export function NoteItem({ r, scene, fresh, start = false }: { readonly r: NoteRow; readonly scene: NoteScene; /** Someone else wrote in it since the reader was last here. */ readonly fresh: boolean; readonly start?: boolean }) {
  const named = useNamed()(r.anchor);
  const [on, setOn] = useState(start || named);
  useEffect(() => {
    if (!named) return;
    setOn(true);
    document.getElementById(r.anchor)?.scrollIntoView({ block: 'center' });
  }, [named, r.anchor]);
  // Opened, the note shows the part itself.
  const about = on && r.part && (r.part.on.kind === 'passage' || r.part.on.kind === 'slide' || goneOf(r, scene)) ? undefined : onSays(r, scene);
  const sub = [about, r.sub].filter(Boolean).join('. ');
  return (
    <OpenRow
      kind={r.group === 'open' ? 'open' : r.group === 'settled' ? 'decided' : 'note'}
      id={r.anchor}
      flag={<Flag r={r} />}
      over={r.asked}
      head={
        <>
          {fresh ? (
            <>
              <b className="nt-new">New</b>{' '}
            </>
          ) : null}
          <span dangerouslySetInnerHTML={{ __html: r.head }} />
        </>
      }
      sub={sub || undefined}
      at={r.at}
      on={on}
      press={() => setOn(!on)}
      onRest={scene.peek && (r.targets?.length || r.part?.on.kind === 'line') ? (here) => scene.peek!(here ? r : undefined) : undefined}
    >
      <Opened r={r} scene={scene} />
    </OpenRow>
  );
}
