/**
 * What your agent can do (VAN-5096): every tool the person's agent holds,
 * under where it comes from, in words that need no explaining. Nothing here
 * asks them to read a count of failures or to mend anything: a tool that
 * gives trouble says so, and one press tells the admins (VAN-3225).
 */
import { useState } from 'react';
import type { ViewTab } from '../../../hub/src/web/view-tabs.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { YourTool } from '../../../hub/src/web/your-tools.ts';
import { Segmented } from '../kit/controls.tsx';
import { PageHeader } from '../kit/marks.tsx';
import { ToolLogo } from '../kit/tool-logo.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';

/** What the person's agent can do, and what it reads, as the two views of one page. */
export const AgentTabs = ({ tabs }: { readonly tabs: readonly ViewTab[] }) => <Segmented label="Your agent" options={tabs.map((t) => ({ label: t.label, href: t.href, pressed: !!t.current }))} />;

interface Sent {
  readonly to: string;
  readonly href: string;
  readonly already?: true;
}
type Tell = (r: { readonly tool?: string; readonly text?: string }) => Promise<boolean>;

/** Sends one report, and keeps the answer to show under the tools. */
function useTell(): { readonly busy: boolean; readonly sent: Sent | undefined; readonly tell: Tell } {
  const { say, refresh } = useActs();
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Sent>();
  const tell: Tell = async (r) => {
    setBusy(true);
    try {
      setSent(await send<Sent>('POST', '/api/v1/me/sprout/problems', r));
      await refresh();
      return true;
    } catch (e) {
      say(e instanceof Error && e.message ? e.message : 'The hub did not answer. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, sent, tell };
}

/** How one tool stands for the person, and the one thing they can do about it. */
function State({ t, signIn, tells, busy, tell }: { readonly t: YourTool; readonly signIn?: string | undefined; readonly tells?: string | undefined; readonly busy: boolean; readonly tell: Tell }) {
  if (t.state === 'connect')
    return (
      <>
        <span>Not connected</span>
        {signIn ? (
          <a className="yt-go" href={signIn} target="_blank" rel="noreferrer">
            Connect
          </a>
        ) : null}
      </>
    );
  if (t.told)
    return (
      <>
        <span>An admin has been told</span>
        <a className="yt-go" href={t.told}>
          See your request
        </a>
      </>
    );
  if (t.state === 'trouble')
    return (
      <>
        <span className="yt-w">May have a problem</span>
        {tells ? (
          <button type="button" className="btn sm" disabled={busy} onClick={() => void tell({ tool: t.id })}>
            Tell an admin
          </button>
        ) : null}
      </>
    );
  return t.uses === undefined ? null : <span>{t.uses ? `Used ${t.uses === 1 ? 'once' : `${t.uses.toLocaleString('en-US')} times`} in 30 days` : 'Not used in 30 days'}</span>;
}

/** Anything else that is wrong, in the person's own words. */
function Else({ busy, tell }: { readonly busy: boolean; readonly tell: Tell }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  if (!open)
    return (
      <p className="yt-else">
        Is something else wrong?{' '}
        <button type="button" className="yt-go" onClick={() => setOpen(true)}>
          Tell an admin
        </button>
      </p>
    );
  return (
    <form
      className="yt-form"
      onSubmit={(e) => {
        e.preventDefault();
        void tell({ text }).then((ok) => {
          if (!ok) return;
          setOpen(false);
          setText('');
        });
      }}
    >
      <label htmlFor="yt-text">What is wrong?</label>
      <textarea id="yt-text" className="field" rows={3} maxLength={2000} autoFocus value={text} onChange={(e) => setText(e.target.value)} />
      <span>
        <button type="submit" className="btn primary sm" disabled={busy || !text.trim()}>
          Send
        </button>
        <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </span>
    </form>
  );
}

export function SproutToolsView({ view: m }: { readonly view: ViewOf<'sprout-tools'> }) {
  const { busy, sent, tell } = useTell();
  return (
    <div className="yt">
      <PageHeader title="What your agent can do" actions={<AgentTabs tabs={m.tabs} />} />
      {m.partly ? <p className="yt-else">Some of your tools could not be read just now, so this list may be short. Open the page again in a minute.</p> : null}
      {m.groups.map((g) => (
        <section key={g.id} aria-labelledby={`yt-${g.id}`}>
          <h3 id={`yt-${g.id}`}>
            <i className={g.everyone ? 'all' : undefined} aria-hidden="true" />
            {g.title}
          </h3>
          <ul>
            {g.tools.map((t) => (
              <li key={t.id}>
                <ToolLogo app={t.app} size={24} />
                <div className="yt-n">
                  <b>{t.name}</b>
                  {t.about ? <small>{t.about}</small> : null}
                </div>
                <div className="yt-s">
                  <State t={t} signIn={m.signIn} tells={m.tells} busy={busy} tell={tell} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {m.groups.length || m.partly ? null : <p className="yt-else">Your agent has no tools yet.</p>}
      {sent ? (
        <p className="yt-sent" role="status">
          {sent.already ? `You told ${sent.to} about this already.` : `Sent to ${sent.to}.`} You will hear back here and by email.{' '}
          <a className="yt-go" href={sent.href}>
            See your request
          </a>
        </p>
      ) : null}
      {m.tells ? <Else busy={busy} tell={tell} /> : null}
    </div>
  );
}
