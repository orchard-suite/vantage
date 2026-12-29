/**
 * The Preferences home, every preferences page one row each, so a phone (where
 * the nav gives way to the page) drills in from here; and Notifications,
 * each kind of notice with the channel it reaches the reader on.
 */
import type { ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { Channel } from '../../../hub/src/notify/notify.ts';
import { ACCOUNT_LINE, ACCOUNT_LINKS, spaceSettingsHref, YOUR_SPROUT } from '../../../hub/src/web/settings-model.ts';
import type { IconName } from '../../../hub/src/web/icons.ts';
import { Icon } from '../kit/icon.tsx';
import { MarkTile, PageHeader, type Tile } from '../kit/marks.tsx';
import { Segmented, WriteError } from '../kit/controls.tsx';
import { Row, Sec } from '../kit/settings.tsx';
import { SproutFace } from '../frame/sprout-face.tsx';
import { useFrame } from '../lib/frame.ts';
import { useWrite } from '../lib/write.ts';
import { useActs } from '../lib/acts.tsx';

function Item({ href, tile, title, line }: { readonly href: string; readonly tile: ReactNode; readonly title: string; readonly line: string }) {
  return (
    <a className="st-mi" href={href}>
      {tile}
      <span className="t">
        <b>{title}</b>
        <small>{line}</small>
      </span>
      <span className="r" />
      <Icon name="right" size={14} />
    </a>
  );
}

const tile = (icon: IconName): ReactNode => <MarkTile tile={{ form: 'icon', icon }} />;

export function SettingsHomeView({ view: m }: { readonly view: ViewOf<'settings-home'> }) {
  return (
    <>
      <PageHeader tile={{ form: 'settings' }} title="Preferences" />
      {useFrame().sprout.configured ? (
        <div className="st-mg">
          <Item
            href={YOUR_SPROUT.href}
            tile={
              <span className="st-ic ys-leaf">
                <SproutFace state="resting" size={18} />
              </span>
            }
            title={YOUR_SPROUT.label}
            line={`${YOUR_SPROUT.line}.`}
          />
        </div>
      ) : null}
      <h2 className="st-hsec">Your account</h2>
      <div className="st-mg">
        {ACCOUNT_LINKS.map(([page, label, icon, href]) => (
          <Item key={page} href={href} tile={tile(icon)} title={label} line={ACCOUNT_LINE[page]} />
        ))}
      </div>
      {m.owned.length ? (
        <>
          <h2 className="st-hsec" id="spaces">
            Spaces you own <span className="n">{m.owned.length}</span>
          </h2>
          <div className="st-mg">
            {m.owned.map((w) => {
              const t: Tile = { form: 'space', name: w.name, slug: w.slug };
              return <Item key={w.slug} href={spaceSettingsHref(w.slug)} tile={<MarkTile tile={t} />} title={w.name} line="Members, connectors, publications, who rules its records" />;
            })}
          </div>
        </>
      ) : null}
    </>
  );
}

const CHANNELS: readonly (readonly [Channel, string])[] = [
  ['email', 'Inbox and email'],
  ['inbox', 'Inbox only'],
  ['off', 'Off'],
];

const BADGE_SHOWS = [
  ['card', 'Show new badges'],
  ['page', 'Only on my page'],
  ['never', 'Never'],
] as const;

export function NotifyView({ view: m }: { readonly view: ViewOf<'notify'> }) {
  const w = useWrite();
  const { say } = useActs();
  const pick = (kind: string, value: string): void => void w.run('PUT', '/api/v1/me/notifications', { channels: { [kind]: value } }).then((ok) => ok && say('Saved.'));
  return (
    <>
      <PageHeader tile={{ form: 'icon', icon: 'bell' }} title="Notifications" />
      <WriteError text={w.error} />
      {m.groups.map((g) => (
        <Sec key={g.start} id={`n-${g.start}`} title={g.title} count={g.kinds.length} lead={g.line}>
          {g.kinds.map((k) => (
            <Row key={k.kind} label={k.words} {...(k.note ? { small: k.note } : {})} mark={k.yours ? <span className="st-yours">yours</span> : null}>
              <span className="st-pick">
                <Segmented label={k.words} options={CHANNELS.map(([value, label]) => ({ label, value, pressed: value === k.picked }))} onPick={(v) => pick(k.kind, v)} />
              </span>
            </Row>
          ))}
        </Sec>
      ))}
      {m.badges ? (
        <Sec id="n-badges" title="New badges" lead="A small card in the corner says what you earned and why. It never mails you, never goes to your Inbox, and makes no sound.">
          <Row label="When you earn one">
            <span className="st-pick">
              <Segmented label="When you earn a badge" options={BADGE_SHOWS.map(([value, label]) => ({ label, value, pressed: value === m.badges }))} onPick={(v) => void w.run('PUT', '/api/v1/me/prefs', { 'badges.show': v }).then((ok) => ok && say('Saved.'))} />
            </span>
          </Row>
        </Sec>
      ) : null}
      <Sec id="where" title="Where each one goes">
        <Row label="Inbox" small="Every notice lands in your Inbox, whatever you pick here, unless you turn it off.">
          <a className="btn" href="/">
            Open the Inbox
          </a>
        </Row>
        <Row label="Email" small={m.email ? `Sent to ${m.email}.` : 'Your account has no email address, so nothing is emailed.'} />
        <Row label="Your own agents" small="What your agents do never notifies you, unless they ask you something or wait for your review." />
        <Row label="Your jobs" small="A job's run tells you in the Inbox, and never by email, unless you pick email for your jobs above." />
      </Sec>
    </>
  );
}
