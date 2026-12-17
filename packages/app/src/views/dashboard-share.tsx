/**
 * Share, on a space's dashboard, for its owner (VAN-5079): who reads it
 * from outside the space, each a press from taking off, and a field that
 * names more: a person by email, a team as `team:<slug>`, or `org` for
 * everyone. Each reader opens this dashboard beside their Today and
 * nothing else of the space.
 */
import { useState, type FormEvent } from 'react';
import type { DashboardShare } from '../../../hub/src/dashboards/share.ts';
import { send } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';

export function ShareDashboard({ workspace, slug, space }: { readonly workspace: string; readonly slug: string; readonly space: string }) {
  const w = useWrite();
  const [share, setShare] = useState<DashboardShare | undefined>(undefined);
  const api = `/api/v1/dashboards/${encodeURIComponent(workspace)}/${encodeURIComponent(slug)}/share`;
  const open = (now: boolean): void => {
    if (now) void send<DashboardShare>('GET', api).then(setShare, (e: Error) => w.fail(e.message || 'That did not load.'));
  };
  const add = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const form = e.currentTarget;
    const names = String(new FormData(form).get('who') ?? '').split(/[,\s]+/).filter(Boolean);
    if (names.length) void w.run<DashboardShare>('POST', api, { add: names }, (s) => (setShare(s), form.reset()));
  };
  const readers = share?.readers ?? [];
  return (
    <details className="hb-new db-share" onToggle={(e) => open(e.currentTarget.open)}>
      <summary className="btn" aria-label="Share outside the space">
        <Icon name="users" size={13} />
        Share
      </summary>
      <div className="menu hb-menu" role="dialog" aria-label="Share outside the space">
        <form onSubmit={add}>
          <label>
            {`Share with people outside ${space}`}
            <input className="field" name="who" required placeholder="An email, team:slug, or org" autoComplete="off" />
          </label>
          <button className="btn sm primary" disabled={w.busy}>
            Share
          </button>
        </form>
        <div className="hb-hid">
          <p>{readers.length ? 'They see this dashboard beside Today, and nothing else here.' : `Only members of ${space} see it now.`}</p>
          {readers.map((r) => (
            <button key={r.key} type="button" className="btn sm" disabled={w.busy} aria-label={`Stop sharing with ${r.name}`} onClick={() => void w.run<DashboardShare>('POST', api, { remove: [r.key] }, setShare)}>
              <Icon name="close" size={12} />
              {r.name}
            </button>
          ))}
        </div>
        <WriteError text={w.error} />
      </div>
    </details>
  );
}
