/**
 * The page's comments on its header line (VAN-5068 point 5, VAN-5067): a
 * count, and a tray that lists every comment not sent, with its words, its
 * pictures, Edit and Remove; a note for the whole batch; which conversation
 * it goes to; and Send, which hands them all to Sprout as one message. Below
 * them, what came of the batches lately sent from the page.
 */
import { useMemo, useState } from 'react';
import { anchorLabel, batchTally, type SentComment } from '../../../../hub/src/page-comments/contract.ts';
import { dayOf } from '../../../../hub/src/day.ts';
import { useConversationList } from '../../chat/list/use-list.ts';
import { Button } from '../../chat/ui/button.tsx';
import { Popover, PopoverPopup, PopoverTrigger } from '../../chat/ui/popover.tsx';
import { Icon } from '../../kit/icon.tsx';
import { todayOf } from '../../chat/list/sections.ts';
import { NEW_CHAT, useDock } from '../dock-store.ts';
import { dock } from '../dock-store.ts';
import { CommentCard } from './comment-card.tsx';
import { SentView, type Placed } from './marks.tsx';
import { useComments } from './model.ts';
import { CommentRows } from './rows.tsx';
import { useOpenToAll } from './shared.ts';

/** Where Send puts the comments: the dock's conversation, today's unless the reader picks another. */
function Destination() {
  const state = useDock();
  const { conversations } = useConversationList();
  const today = useMemo(() => todayOf(conversations, dayOf())?.id, [conversations]);
  const listed = conversations.filter((c) => !c.side && c.settledAt === undefined && c.id !== today).slice(0, 8);
  const value = state.conversation ?? '';
  return (
    <label className="flex items-center gap-2 text-s text-muted">
      Goes to
      <select className="field min-w-0 flex-1" value={value} onChange={(e) => dock.show(e.currentTarget.value || null)}>
        <option value="">Chief of staff</option>
        <option value={NEW_CHAT}>A new conversation</option>
        {listed.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
        {value && value !== NEW_CHAT && !listed.some((c) => c.id === value) ? <option value={value}>The conversation in the dock</option> : null}
      </select>
    </label>
  );
}

/** Under a comment not sent: its part's words when they changed since, Edit, and Remove. */
function DraftActs({ p }: { readonly p: Placed }) {
  const [editing, setEditing] = useState(false);
  const comments = useComments();
  const openToAll = useOpenToAll();
  const c = p.comment;
  if (editing)
    return (
      <div className="mt-1.5 rounded-m border border-line bg-panel p-1">
        <CommentCard
          quote={anchorLabel(c.anchor)}
          start={{ body: c.body, pictures: c.pictures }}
          saveLabel="Save"
          everyone={openToAll(p, () => void comments.remove(c))}
          onSave={(w) => {
            const { id: _id, createdAt: _c, updatedAt: _u, ...draft } = c;
            void comments.save(c.id, { ...draft, body: w.body, pictures: w.pictures });
            setEditing(false);
          }}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  return (
    <>
      {c.anchor.kind === 'passage' && !p.range ? <p className="m-0 mt-1 text-xs text-warn-ink">These words changed since. The comment still goes with what it said.</p> : null}
      <div className="-ms-2 mt-0.5 flex gap-1">
        <Button size="xs" variant="ghost-muted" onClick={() => setEditing(true)}>
          Edit
        </Button>
        <Button size="xs" variant="ghost-destructive" onClick={() => void comments.remove(c)}>
          Remove
        </Button>
      </div>
    </>
  );
}

/** The tray's own body, also drawn by the leave dialog's Send. */
export function CommentsTray({ page, placed, onSent }: { readonly page: string; readonly placed: readonly Placed[]; readonly onSent?: () => void }) {
  const comments = useComments();
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const drafts = placed.filter((p) => !p.batch);
  const sent = placed.filter((p) => p.batch);
  const batches = [...new Map(sent.map((p) => [p.batch!.id, p.batch!])).values()];
  const send = async (): Promise<void> => {
    setSending(true);
    setProblem(null);
    try {
      await comments.send(page, note);
      setNote('');
      onSent?.();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The comments did not send.');
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="grid max-h-[min(70vh,640px)] gap-3 overflow-y-auto p-1">
      {drafts.length ? (
        <>
          <div role="group" aria-label="Comments not sent">
            <CommentRows rows={drafts} page={page} under={(r) => <DraftActs p={drafts.find((p) => p.key === r.key)!} />} />
          </div>
          <textarea aria-label="A note for all of them" rows={2} className="block w-full resize-none rounded-s border border-line bg-raise px-2 py-1.5 font-sans text-m text-ink outline-none placeholder:text-faint focus:border-accent" placeholder="A note for all of them (optional)" value={note} onChange={(e) => setNote(e.currentTarget.value)} />
          <Destination />
          {problem ? (
            <p role="status" className="m-0 text-xs text-bad-ink">
              {problem}
            </p>
          ) : null}
          <Button disabled={sending} onClick={() => void send()}>
            <Icon name="send" size={14} />
            {sending ? 'Sending' : `Send ${drafts.length === 1 ? 'the comment' : `all ${drafts.length}`} to Sprout`}
          </Button>
        </>
      ) : (
        <p className="m-0 text-s text-muted">Select words on the page and press C to comment. Comments wait here until you send them all at once.</p>
      )}
      {batches.map((b) => (
        <details key={b.id} className="rounded-m border border-line px-2 py-1.5" open={b.comments.some((c) => c.result === 'needs-you')}>
          <summary className="cursor-pointer text-s">
            Sent {new Date(b.sentAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}: {batchTally(b.comments)}
          </summary>
          <div className="grid gap-2 pt-2">
            {sent
              .filter((p) => p.batch!.id === b.id)
              .map((p) => (
                <SentView key={p.key} p={p} />
              ))}
          </div>
        </details>
      ))}
    </div>
  );
}

/** The count on the page's header line, which opens the tray. Shown while the page holds comments, or a batch lately sent from it. */
export function CommentsButton({ page, placed }: { readonly page: string; readonly placed: readonly Placed[] }) {
  const [open, setOpen] = useState(false);
  const drafts = placed.filter((p) => !p.batch).length;
  const waiting = placed.filter((p) => p.batch && (p.comment as SentComment).result === 'needs-you').length;
  if (!placed.length) return null;
  const label = drafts ? `${drafts} ${drafts === 1 ? 'comment' : 'comments'} not sent` : waiting ? `${waiting} ${waiting === 1 ? 'comment needs' : 'comments need'} you` : 'Comments sent from this page';
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className="btn ctray-btn" aria-label={label} title={label} {...(drafts ? {} : { 'data-sent': '' })}>
        <Icon name="pen" size={14} />
        <span>Comments</span>
        <span className="n">{drafts || waiting || placed.length}</span>
      </PopoverTrigger>
      {open ? (
        <PopoverPopup side="bottom" align="end" width="lg" padding="compact" aria-label="Your comments on this page">
          <CommentsTray page={page} placed={placed} onSent={() => setOpen(false)} />
        </PopoverPopup>
      ) : null}
    </Popover>
  );
}
