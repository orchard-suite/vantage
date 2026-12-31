/**
 * One thread of comments everyone reads (VAN-3048), drawn the same over the
 * words it is on, in a document's Comments panel, and on a record's page:
 * the part it is on, or what that part said before it changed; the talk;
 * an edit somebody proposed, with Accept for whoever may write the page;
 * a reply; and Settle. Settled, it folds behind the line on what came of it.
 */
import { useState, type ReactNode } from 'react';
import { agentShort, type AgentShown } from '../../../../hub/src/auth/agent-shown.ts';
import { userWho, type Who } from '../../../../hub/src/auth/address.ts';
import { clockOf } from '../../../../hub/src/day.ts';
import type { SharedComment } from '../../../../hub/src/page-comments/threads.ts';
import { ago } from '../../../../viewer/src/hub.ts';
import { ChatMarkdown } from '../../chat/markdown/chat-markdown.tsx';
import { Button } from '../../chat/ui/button.tsx';
import { cn } from '../../chat/ui/cn.ts';
import { Icon } from '../../kit/icon.tsx';
import { SproutFace } from '../sprout-face.tsx';
import { AgentMark, PersonFace, PersonName } from '../../kit/marks.tsx';
import { Time } from '../../kit/time.tsx';
import { MentionBox, NOTHING_WRITTEN, written } from './mention-box.tsx';
import { cameOf, partOf, pieces, plain, sproutOn, useSharedActs, type SharedOn, type SharedThread } from './shared.ts';

/** Runs one act at a time and keeps the words of the one that failed. */
function useAct(): { readonly busy: boolean; readonly problem: string | null; readonly run: (f: () => Promise<void>) => Promise<boolean> } {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return {
    busy,
    problem,
    run: async (f) => {
      setBusy(true);
      setProblem(null);
      try {
        await f();
        return true;
      } catch (e) {
        setProblem(e instanceof Error ? e.message : 'That did not go through.');
        return false;
      } finally {
        setBusy(false);
      }
    },
  };
}

const Problem = ({ text }: { readonly text: string | null }) =>
  text ? (
    <p role="status" className="m-0 mt-1 text-xs text-bad-ink">
      {text}
    </p>
  ) : null;

/** What the thread is on: its words as they stand, or as they were, once they changed. */
function On({ t, gone, onShow }: { readonly t: SharedThread; readonly gone: boolean; readonly onShow?: (() => void) | undefined }) {
  const part = partOf(t.root);
  if (!part) return null;
  const words = t.root.anchor?.kind === 'slide' && !t.root.anchor.whole && gone ? t.root.anchor.words || part : part;
  if (gone)
    return (
      <div className="mb-2 rounded-s bg-warn-bg px-2 py-1.5 text-s text-warn-ink">
        This part changed since. It was on:
        <span className="mt-0.5 line-clamp-4 text-ink" dir="auto">
          {words}
        </span>
      </div>
    );
  const quote = 'm-0 mb-2 line-clamp-2 border-0 border-l-2 border-solid border-accent bg-transparent p-0 ps-2 text-start font-sans text-s text-muted';
  return onShow ? (
    <button type="button" className={cn(quote, 'cursor-pointer hover:text-ink')} dir="auto" title="Show it on the page" onClick={onShow}>
      {words}
    </button>
  ) : (
    <p className={quote} dir="auto">
      {words}
    </p>
  );
}

function EditCard({ on, c, canEdit }: { readonly on: SharedOn; readonly c: SharedComment; readonly canEdit: boolean }) {
  const acts = useSharedActs(on);
  const { busy, problem, run } = useAct();
  const e = c.edit;
  if (!e) return null;
  return (
    <div className="mt-2 overflow-hidden rounded-m border border-line" role="group" aria-label="Proposed edit">
      <div className="max-h-56 overflow-y-auto text-s leading-normal whitespace-pre-wrap wrap-anywhere">
        <del className="block bg-bad-bg px-2 py-1.5 text-bad-ink no-underline" dir="auto">
          {e.old}
        </del>
        {e.new ? (
          <ins className="block bg-ok-bg px-2 py-1.5 text-ok-ink no-underline" dir="auto">
            {e.new}
          </ins>
        ) : null}
      </div>
      <div className="flex items-center gap-1.5 border-0 border-t border-solid border-line px-2 py-1.5 text-s text-muted">
        <span className="flex-1">{e.state === 'accepted' ? 'Accepted. The page says this now.' : e.state === 'declined' ? 'Declined' : canEdit ? 'Proposed edit' : 'Waits for someone who can edit the page'}</span>
        {e.state === 'open' && canEdit ? (
          <>
            <Button size="xs" variant="outline" disabled={busy} onClick={() => void run(() => acts.rule(c.id, false))}>
              Decline
            </Button>
            <Button size="xs" disabled={busy} onClick={() => void run(() => acts.rule(c.id, true))}>
              {busy ? 'Saving' : 'Accept'}
            </Button>
          </>
        ) : null}
      </div>
      {problem ? (
        <div className="px-2 pb-1.5">
          <Problem text={problem} />
        </div>
      ) : null}
    </div>
  );
}

/** The name Sprout's comments carry beside the person it wrote for. */
const SPROUT = 'sprout';

const shownAgent = (c: SharedComment, who: Who): AgentShown => ({ label: 'an agent', ...(typeof who === 'string' ? {} : { person: who }), ...c.by });

function Said({ on, c, canEdit }: { readonly on: SharedOn; readonly c: SharedComment; readonly canEdit: boolean }) {
  const who = userWho(c.author, c.authorLabel ?? 'Someone');
  return (
    <div className="grid grid-cols-[24px_minmax(0,1fr)] gap-x-2" id={`c-${c.id}`}>
      {!c.agent ? <PersonFace who={who} size="sm" /> : c.agent === SPROUT ? <SproutFace state="resting" size={22} /> : <AgentMark a={shownAgent(c, who)} size="sm" />}
      <div className="min-w-0">
        <div className="flex min-h-6 flex-wrap items-center gap-x-1.5 text-s text-muted">
          <b className="font-medium text-ink">{!c.agent ? <PersonName who={who} /> : c.agent === SPROUT ? 'Sprout' : agentShort(shownAgent(c, who))}</b>
          {c.agent ? <span>for {c.authorLabel ?? 'someone'}</span> : null}
          <Time at={c.createdAt} title={clockOf(new Date(c.createdAt))}>
            {ago(c.createdAt)}
          </Time>
        </div>
        {c.agent ? (
          <div className="wrap-anywhere">
            <ChatMarkdown text={plain(c)} />
          </div>
        ) : (
          <p className="m-0 text-m leading-normal whitespace-pre-wrap wrap-anywhere" dir="auto">
            {pieces(c).map((p, i) =>
              p.mention ? (
                <span key={i} className="font-medium text-accent-ink">
                  {p.text}
                </span>
              ) : (
                p.text
              ),
            )}
          </p>
        )}
        <EditCard on={on} c={c} canEdit={canEdit} />
      </div>
    </div>
  );
}

/** The reply, and Settle, which asks in passing what came of it. */
function Foot({ on, t }: { readonly on: SharedOn; readonly t: SharedThread }) {
  const acts = useSharedActs(on);
  const { busy, problem, run } = useAct();
  const [reply, setReply] = useState(NOTHING_WRITTEN);
  const [settling, setSettling] = useState(false);
  const [note, setNote] = useState('');
  const post = (): void => {
    if (busy || !reply.text.trim()) return;
    void run(() => acts.post({ text: written(reply), replyTo: t.root.id })).then((ok) => ok && setReply(NOTHING_WRITTEN));
  };
  const settle = (): void => void run(() => acts.settle(t.root.id, true, note.trim()));
  return (
    <div className="mt-2">
      {settling ? (
        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            settle();
          }}
        >
          <input
            autoFocus
            aria-label="What came of it"
            maxLength={300}
            placeholder="What came of it? (optional)"
            className="h-7 min-w-0 flex-1 rounded-s border border-line bg-raise px-2 font-sans text-m text-ink outline-none placeholder:text-faint focus:border-accent"
            value={note}
            onChange={(e) => setNote(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.stopPropagation();
              setSettling(false);
            }}
          />
          <Button type="submit" size="xs" disabled={busy}>
            Settle
          </Button>
        </form>
      ) : (
        <>
          <MentionBox on={on} value={reply} onChange={setReply} onEnter={post} label="Reply" placeholder="Reply. @ asks Sprout or a person." rows={1} />
          <div className="mt-1.5 flex items-center justify-end gap-1.5">
            <Button size="xs" variant="ghost-muted" onClick={() => setSettling(true)}>
              <Icon name="check" size={14} />
              Settle
            </Button>
            <Button size="xs" variant="outline" disabled={busy || !reply.text.trim()} onClick={post}>
              Reply
            </Button>
          </div>
        </>
      )}
      <Problem text={problem} />
    </div>
  );
}

/** Sprout was called and has not answered here: it is on its way, or it stopped, and the person who asked can open its chat. */
function SproutStands({ s }: { readonly s: SharedComment['sprout'] }) {
  if (!s) return null;
  return (
    <p className="m-0 mt-2 text-s text-muted">
      {s.coming ? 'Sprout is reading. Its answer comes here.' : 'Sprout stopped without an answer here.'}
      {!s.coming && s.chat ? (
        <>
          {' '}
          <a href={s.chat} className="text-accent-ink">
            See why in your chat
          </a>
        </>
      ) : null}
    </p>
  );
}

/** A thread, open. `gone` says the part it is on is no longer there. */
export function Thread({ on, t, canEdit, gone = t.root.place === 'changed', onShow }: { readonly on: SharedOn; readonly t: SharedThread; readonly canEdit: boolean; readonly gone?: boolean; readonly onShow?: (() => void) | undefined }) {
  return (
    <div data-comment-talk="" data-thread={t.root.id}>
      <On t={t} gone={gone} onShow={onShow} />
      <div className="grid gap-3">
        {[t.root, ...t.replies].map((c) => (
          <Said key={c.id} on={on} c={c} canEdit={canEdit && !t.root.resolvedAt} />
        ))}
      </div>
      <SproutStands s={sproutOn(t)} />
      {t.root.resolvedAt ? <Reopen on={on} t={t} /> : <Foot on={on} t={t} />}
    </div>
  );
}

function Reopen({ on, t }: { readonly on: SharedOn; readonly t: SharedThread }) {
  const acts = useSharedActs(on);
  const { busy, problem, run } = useAct();
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-s text-muted">
      <span className="flex-1">
        Settled{t.root.resolvedLabel ? ` by ${t.root.resolvedLabel}` : ''}, {ago(t.root.resolvedAt!)}
      </span>
      <Button size="xs" variant="ghost-muted" disabled={busy} onClick={() => void run(() => acts.settle(t.root.id, false))}>
        Open again
      </Button>
      <Problem text={problem} />
    </div>
  );
}

/** A settled thread: what came of it, and the talk folded behind that. */
export function SettledRow({ on, t, canEdit }: { readonly on: SharedOn; readonly t: SharedThread; readonly canEdit: boolean }) {
  return (
    <details className="border-0 border-t border-solid border-line py-2 first:border-t-0" data-settled={t.root.id}>
      <summary className="flex cursor-pointer list-none items-baseline gap-2 text-m">
        <Icon name="check" size={14} className="translate-y-0.5 text-ok-ink" />
        <span className="min-w-0 flex-1 wrap-anywhere" dir="auto">
          {cameOf(t)}
        </span>
        <span className="shrink-0 text-s text-muted">{1 + t.replies.length === 1 ? '1 comment' : `${1 + t.replies.length} comments`}</span>
      </summary>
      <div className="ps-5.5 pt-2">
        <Thread on={on} t={t} canEdit={canEdit} />
      </div>
    </details>
  );
}

/** Threads as a list: the open ones, then what came of the settled ones. */
export function ThreadList({ on, threads, canEdit, gone, onShow, onOver, none }: { readonly on: SharedOn; readonly threads: readonly SharedThread[]; readonly canEdit: boolean; readonly gone?: (t: SharedThread) => boolean; readonly onShow?: (t: SharedThread) => (() => void) | undefined; /** The pointer is on a thread, or on none. */ readonly onOver?: (t: SharedThread | undefined) => void; readonly none: ReactNode }) {
  const open = threads.filter((t) => !t.root.resolvedAt);
  const settled = threads.filter((t) => t.root.resolvedAt);
  return (
    <div data-comment-talk="">
      {open.length ? (
        open.map((t) => (
          <div key={t.root.id} className="border-0 border-t border-solid border-line py-3 first:border-t-0 first:pt-1" onPointerEnter={() => onOver?.(t)} onPointerLeave={() => onOver?.(undefined)}>
            <Thread on={on} t={t} canEdit={canEdit} gone={gone?.(t) ?? t.root.place === 'changed'} onShow={onShow?.(t)} />
          </div>
        ))
      ) : (
        <p className="m-0 my-2 text-s text-muted">{none}</p>
      )}
      {settled.length ? (
        <section className="mt-3" aria-label="Settled">
          <span className="caps">Settled</span>
          {settled.map((t) => (
            <SettledRow key={t.root.id} on={on} t={t} canEdit={canEdit} />
          ))}
        </section>
      ) : null}
    </div>
  );
}
