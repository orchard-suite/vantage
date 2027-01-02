/**
 * The one line that goes out with a change to the Playbook (VAN-3223), and
 * the same line as the people on the desk read it: under their queue and on
 * top of the Playbook, until they press Got it.
 */
import { useState, type FormEvent } from 'react';
import { NEWS_MAX } from '../../../hub/src/service-desk/playbook/words.ts';
import type { NewsCard } from '../../../hub/src/web/playbook-page.ts';
import type { ServiceDeskPage } from '../../../hub/src/web/service-desk-page.ts';
import { WriteError } from '../kit/controls.tsx';
import { useWrite } from '../lib/write.ts';

/** What a change says to the team, as the hub takes it. */
export interface Told {
  readonly new: string;
  readonly why?: string;
}

/** Asks for the line before a change goes out. */
export function TellTeam({ start, busy, error, send, back }: { readonly start: string; readonly busy: boolean; readonly error: string | null; readonly send: (t: Told) => void; readonly back: () => void }) {
  const [line, setLine] = useState(start);
  const [why, setWhy] = useState('');
  const go = (e: FormEvent): void => {
    e.preventDefault();
    send({ new: line.trim(), ...(why.trim() ? { why: why.trim() } : {}) });
  };
  return (
    <form className="pbk-card pbk-form pbk-tell" aria-label="Tell the team" onSubmit={go}>
      <label>
        What is new, in one line?
        <input className="field" value={line} maxLength={NEWS_MAX.line} required autoFocus placeholder="Call backs are due in 2 hours" onChange={(e) => setLine(e.target.value)} />
      </label>
      <label>
        Why? You changed it because…
        <input className="field" value={why} maxLength={NEWS_MAX.why} placeholder="one caller in three called again" onChange={(e) => setWhy(e.target.value)} />
      </label>
      <p>Each person on the desk sees the line with their queue until they press Got it.</p>
      <WriteError text={error} />
      <div className="pbk-foot">
        <button type="button" className="btn" onClick={back}>
          Not yet
        </button>
        <button className="btn primary apart" disabled={busy || !line.trim()}>
          Tell the team
        </button>
      </div>
    </form>
  );
}

function GotIt({ slug, id, look }: { readonly slug: string; readonly id: string; readonly look: string }) {
  const { run, busy, error } = useWrite();
  return (
    <>
      <button type="button" className={look} disabled={busy} onClick={() => void run('POST', `/api/v1/playbook/${encodeURIComponent(slug)}/read`, { ids: [id] })}>
        Got it
      </button>
      <WriteError text={error} />
    </>
  );
}

/** What is new, under someone's queue: one line at a time. */
export function DeskNews({ news }: { readonly news: ServiceDeskPage['news'] }) {
  const [n] = news;
  if (!n) return null;
  return (
    <section className="qd-new" aria-label="What is new">
      <p>
        <b>How we work changed</b>
        {n.desk ? `${n.desk}: ` : ''}
        {n.line}.{news.length > 1 ? ` ${news.length - 1} more after this.` : ''}
      </p>
      <a className="btn sm" href={`/playbook/${encodeURIComponent(n.slug)}?as=team`}>
        Read it
      </a>
      <GotIt key={n.id} slug={n.slug} id={n.id} look="btn sm" />
    </section>
  );
}

/** What is new, on top of the Playbook itself: with what held before, and why it changed. */
export function NewsCards({ slug, news, since }: { readonly slug: string; readonly news: readonly NewsCard[]; readonly since: string | undefined }) {
  if (!news.length) return null;
  return (
    <>
      <h2 className="pbk-head">New since {since}</h2>
      {news.map((n) => (
        <section key={n.id} className="pbk-card pbk-news">
          <h3>{n.line}</h3>
          <p>{n.says}</p>
          <GotIt slug={slug} id={n.id} look="btn sm primary" />
        </section>
      ))}
    </>
  );
}
