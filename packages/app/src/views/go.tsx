/**
 * The front door's page (VAN-5076): an act from outside the hub, carried
 * out once as the page opens. The conversation the act names asks, in the
 * dock, whether to send what the link points at, or the create form opens
 * filled in; then the page steps aside for the Inbox, so Back never runs it
 * twice. Nothing is sent or made until the person says yes or presses Create.
 */
import { useEffect, useRef } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { dock, NEW_CHAT } from '../frame/dock-store.ts';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';

export function GoView({ view }: { readonly view: ViewOf<'go'> }) {
  const acts = useActs();
  const done = useRef(false);
  const plan = view.plan;
  useEffect(() => {
    if (!plan || done.current) return;
    done.current = true;
    if (plan.to === 'chat') {
      if (plan.say || plan.points) dock.offer({ to: plan.chat, say: plan.say, points: plan.points });
      else dock.open(plan.chat === 'today' ? null : NEW_CHAT);
    } else acts.create({ form: 'item', ...(plan.space ? { space: plan.space } : {}), ...(plan.kind ? { kind: plan.kind } : {}), title: plan.title, desc: plan.desc });
    navigate('/', { replace: true });
  }, [plan, acts]);
  if (plan) return null;
  return (
    <div className="empty-state" role="alert">
      <div>
        <div className="title">This link starts no act</div>
        <p>{view.refused ? `${view.refused.charAt(0).toUpperCase()}${view.refused.slice(1)}.` : null} A link here reads /go/ and one of these:</p>
        <ul>
          {view.acts.map((a) => (
            <li key={a.act}>
              <code>{a.act}</code>: {a.says} It takes {a.inputs.map((i) => i.name).join(', ')}.
            </li>
          ))}
        </ul>
      </div>
      <div className="empty-acts">
        <a className="btn" href="/">
          Go to your Inbox
        </a>
      </div>
    </div>
  );
}
