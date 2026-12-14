/**
 * The Welcome a first run meets (VAN-5017): the mission in one line and the
 * starting moves, until the reader skips it (their `welcome.seen`
 * preference) or has a team space. Every move is a real page or act.
 */
import type { ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { markSvg } from '../../../render/src/kit.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { useFrame } from '../lib/frame.ts';
import { navigate } from '../lib/router.ts';

const MARK = markSvg(64, 'wel');

function Move({ icon, title, text, note, lead, children }: { readonly icon: IconName; readonly title: string; readonly text: string; readonly note?: ReactNode; readonly lead?: boolean; readonly children?: ReactNode }) {
  return (
    <div className={`st-move${lead ? ' lead' : ''}`}>
      <span className="st-ic">
        <Icon name={icon} size={14} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
      <div className="ft">
        {children}
        {note ? <small>{note}</small> : null}
      </div>
    </div>
  );
}

export function WelcomeView({ view: m }: { readonly view: ViewOf<'welcome'> }) {
  const { act, refresh } = useActs();
  const frame = useFrame();
  const into = m.own ? `?in=${encodeURIComponent(m.own)}` : '';
  const skip = (): void => {
    send('PUT', '/api/v1/me/prefs', { 'welcome.seen': true })
      .catch(() => undefined)
      .then(() => refresh())
      .then(() => navigate('/'));
  };
  return (
    <div className="st-wel">
      <div className="st-hero">
        <span dangerouslySetInnerHTML={{ __html: MARK }} />
        <div>
          <h1>Welcome to Vantage</h1>
          <p>Where your team records decisions, plans work, and draws its systems.</p>
        </div>
      </div>
      <div className="st-moves">
        <Move icon="floor" title="Connect an agent" text="Your coding agent works here for you. It drafts diagrams and decisions from your code. You approve them." note="One command" lead>
          <a className="btn primary" href="/settings/tokens#connect">
            Connect
          </a>
        </Move>
        <Move icon="import" title="Bring your work in" text="Import drawings from draw.io, Visio, Lucidchart, or Mermaid. You see what came in before it is saved. Your agent can bring in Jira or YouTrack work too." note="You check it first">
          {m.own ? (
            <a className="btn" href={`/import/${encodeURIComponent(m.own)}`}>
              Import a drawing
            </a>
          ) : null}
        </Move>
        <Move icon="layers" title="Start a project" text="Name it and pick how it starts: a task list, or a plan with initiatives and the tasks under them. Vantage sets up the rest.">
          <button type="button" className="btn" onClick={() => act('create:project')}>
            New project
          </button>
        </Move>
        <Move
          icon="diagram"
          title="Start a diagram"
          text="Describe it to your agent, or write it yourself. Vantage lays it out for you."
          note={
            <span className="st-hint">
              Or press <kbd>C</kbd>
            </span>
          }
        >
          <a className="btn" href={`/new${into}`}>
            New diagram
          </a>
        </Move>
      </div>
      <p className="st-note">
        {frame.user.makesWorkspaces ? 'To work with a team, make a team space from the Spaces panel. Then invite people from its settings. ' : ''}
        <button type="button" className="btn sm" onClick={skip}>
          Skip to an empty Inbox
        </button>
      </p>
    </div>
  );
}
