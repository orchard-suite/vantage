/**
 * A space that holds nothing yet (room-page.ts): what it can hold, each
 * with the way to start it, and who is in it. An area holds
 * documents its readers open (VAN-2025, VAN-2033), so it offers only those.
 */
import { WriteError } from '../kit/controls.tsx';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { Icon } from '../kit/icon.tsx';
import { PersonLine } from '../kit/marks.tsx';
import { ViewTabs } from '../kit/view-tabs.tsx';
import { Scopes, SpaceBadges, SpaceHeader } from './space-head.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';

const settingsHref = (slug: string): string => `/settings/spaces/${encodeURIComponent(slug)}`;

function Offer({ icon, title, text, children }: { readonly icon: ReactNode; readonly title: string; readonly text: string; readonly children?: ReactNode }) {
  return (
    <div className="st-form">
      <span className="st-ic">{icon}</span>
      <div>
        <b>{title}</b>
        <p>{text}</p>
      </div>
      <div className="go">{children}</div>
    </div>
  );
}

/** Makes the space's first decision list: a prefix and a name. */
function MakeRegistry({ slug }: { readonly slug: string }) {
  const { refresh } = useActs();
  const prefix = useRef<HTMLInputElement>(null);
  const name = useRef<HTMLInputElement>(null);
  const [say, setSay] = useState<string | null>(null);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    setSay(null);
    send('POST', `/api/v1/workspaces/${encodeURIComponent(slug)}/registries`, { prefix: prefix.current!.value.trim().toUpperCase(), name: name.current!.value.trim() })
      .then(() => refresh())
      .catch((x: unknown) => setSay(x instanceof Error && x.message ? x.message : 'That did not work.'));
  };
  return (
    <form className="st-ctl" onSubmit={submit}>
      <label className="sr-only" htmlFor="reg-prefix">
        Prefix
      </label>
      <input className="field" id="reg-prefix" name="prefix" maxLength={12} placeholder="Prefix, like SHOP" required pattern="[A-Za-z][A-Za-z0-9]{1,11}" style={{ width: 140 }} ref={prefix} />
      <label className="sr-only" htmlFor="reg-name">
        Name
      </label>
      <input className="field" id="reg-name" name="name" maxLength={120} placeholder="Name" required style={{ width: 180 }} ref={name} />
      <button className="btn" type="submit">
        Make a decision list
      </button>
      <WriteError text={say ?? null} />
    </form>
  );
}

/** What an area says of who reads it. */
const AREA_WORDS = {
  person: 'Only you and your own agents see what is here, and nothing in it leaves you.',
  cleared: 'Only the people this area clears see what is here, and nothing in it leaves the hub.',
  everyone: 'The whole organization reads what is here. The authors of its space write it, or move a thing in and say why.',
} as const;

export function SpaceEmptyView({ view: m }: { readonly view: ViewOf<'space-empty'> }) {
  const { act } = useActs();
  const h = m.head;
  const slug = encodeURIComponent(h.slug);
  const area = h.kind === 'area';
  const where = h.scopes.find((s) => s.axis === 'program') ?? h.scopes.find((s) => s.axis === 'owner');
  const lede = h.readers ? `${AREA_WORDS[h.readers]} It holds nothing yet.` : `${where ? `A space in ${where.name}. ` : ''}It holds nothing yet.`;
  const docs = (
    <Offer icon={<Icon name="book" size={14} />} title="Docs" text={h.readers ? 'Diagrams, pages, and decks, for the readers of this area.' : 'Diagrams, pages, and decks. Your agent can draw the first map from your code.'}>
      {h.author ? (
        <>
          <a className="btn primary" href={`/new?in=${slug}`}>
            New diagram
          </a>
          <a className="btn" href={`/import/${slug}`}>
            Import
          </a>
        </>
      ) : null}
    </Offer>
  );
  return (
    <div className="st-wel">
      {m.person?.length ? <ViewTabs label={h.name} tabs={m.person} /> : null}
      <SpaceHeader
        h={h}
        sub={[<SpaceBadges key="b" h={h} />, lede]}
        actions={
          <a className="btn" href={settingsHref(h.slug)}>
            <Icon name="gear" size={14} />
            Space settings
          </a>
        }
      />
      <Scopes scopes={h.scopes} />
      <h2 className="st-hsec">What you can do here</h2>
      <div className="st-forms">
        {area ? (
          docs
        ) : (
          <>
            <Offer icon={<span className="seal" aria-hidden="true" />} title="Records" text="Decisions about how this space is built. Each one gets an ID, like SHOP-1.">
              {h.author ? <MakeRegistry slug={h.slug} /> : null}
            </Offer>
            {docs}
            <Offer icon={<Icon name="board" size={14} />} title="Work" text="A project gives the space a task list, or a roadmap with epics and the tasks under them. A work type gives it a board with its own steps.">
              {h.author ? (
                <>
                  <button type="button" className="btn primary" onClick={() => act(`create:project:${h.slug}`)}>
                    New project
                  </button>
                  <a className="btn" href={`/w/${slug}/flow/new`}>
                    Add a work type
                  </a>
                </>
              ) : null}
            </Offer>
            <Offer icon={<Icon name="link" size={14} />} title="Connectors" text="Connect your code or a catalog. Work then moves on its own when it ships.">
              <a className="btn" href={`${settingsHref(h.slug)}#sp-connectors`}>
                Connectors
              </a>
            </Offer>
          </>
        )}
      </div>
      {m.members.length ? (
        <>
          <h2 className="st-hsec">Who is here</h2>
          <div className="st-tbl" style={{ '--cols': 'minmax(0,1fr) auto', margin: 0 } as React.CSSProperties}>
            {m.members.map((x, i) => (
              <div className="st-tr" key={i}>
                <div className="st-td">
                  {x.kind === 'user' ? (
                    <PersonLine who={toWho(x.who ?? x.name)} size="md" />
                  ) : (
                    <span className="who-line">
                      <Icon name={x.kind === 'team' ? 'users' : 'org'} size={14} />
                      <span>{x.name}</span>
                    </span>
                  )}
                </div>
                <div className="st-td end">
                  <span className="pill">{x.role === 'author' ? 'Can edit' : 'Can view'}</span>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
