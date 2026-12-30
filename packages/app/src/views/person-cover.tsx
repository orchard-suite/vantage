/**
 * The cover of a person's page (VAN-5102): their face, what they do, where,
 * and how to reach them, and beside it who they report to and who they work
 * with. Its color and its lines are those of the part of Vantage the badge
 * that stands first is from.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { userWho, type Who } from '../../../hub/src/auth/address.ts';
import { clockIn, timeZone } from '../../../hub/src/day.ts';
import type { Colleague } from '../../../hub/src/people/profile.ts';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { familyFor } from '../../../render/src/kit.ts';
import { PART_KEY } from '../kit/badge-shapes.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { PageTitle, PersonFace } from '../kit/marks.tsx';
import { useFrame } from '../lib/frame.ts';
import { whoName } from '../lib/people.ts';

type PersonPage = ViewOf<'person'>;

/** How many faces a row holds before the rest wait behind a press. */
const FACES = 5;
const MINUTE = 60_000;
const LINES = 22;
const STEPS = 72;

/** The lines of a map, as rings about one hill, wider than they are tall. */
const CONTOURS = Array.from({ length: LINES }, (_, k) => {
  const r = 26 + k * 19;
  const points = Array.from({ length: STEPS + 1 }, (_, a) => {
    const t = (a / STEPS) * Math.PI * 2;
    const q = r * (1 + 0.13 * Math.sin(3 * t + k * 0.17) + 0.07 * Math.sin(5 * t - k * 0.23));
    return `${(900 + q * 1.9 * Math.cos(t)).toFixed(1)} ${(120 + q * Math.sin(t)).toFixed(1)}`;
  });
  return `M${points.join('L')}Z`;
}).join('');

/** The clock where a person is, when it is not the reader's own; it moves with the minute. */
function useClockThere(zone: string | undefined): string | undefined {
  const h24 = useFrame().shell.prefs['dates.clock'] === '24';
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!zone) return;
    const timer = setInterval(() => setNow(Date.now()), MINUTE);
    return () => clearInterval(timer);
  }, [zone]);
  if (!zone) return undefined;
  const there = clockIn(zone, now);
  const here = clockIn(timeZone(), now);
  if (there.clock === here.clock && there.day === here.day) return undefined;
  if (h24) return there.clock;
  const hour = Number(there.clock.slice(0, 2));
  return `${hour % 12 || 12}${there.clock.slice(2)} ${hour < 12 ? 'AM' : 'PM'}`;
}

const pageOf = (x: Colleague): string => `/people/${encodeURIComponent(x.id)}`;
/** A person's own color family, as the badge color that shows on the dark cover. */
const FACE_TONE: Readonly<Record<string, string>> = { amber: 'day', violet: 'plan', emerald: 'work', teal: 'write', pink: 'agents', slate: 'decide' };
const faceTone = (who: Who): CSSProperties => ({ '--f': `var(--bd-${FACE_TONE[familyFor(whoName(who))] ?? 'start'})` }) as CSSProperties;

/** A face beside a name that says whose it is, so it is read once. */
const FaceOf = ({ x }: { readonly x: Colleague }) => (
  <span aria-hidden="true" style={faceTone(userWho(x.id, x.name))}>
    <PersonFace who={userWho(x.id, x.name)} size="lg" />
  </span>
);

function Faces({ title, list }: { readonly title: string; readonly list: readonly Colleague[] }) {
  const [open, setOpen] = useState(false);
  const shown = open || list.length <= FACES ? list : list.slice(0, FACES);
  return (
    <section>
      <h2>{title}</h2>
      <div className="pf-faces">
        {shown.map((x) => (
          <a key={x.id} href={pageOf(x)} title={[x.name, x.role].filter(Boolean).join(', ')}>
            <FaceOf x={x} />
            <span>{x.name.split(/\s+/)[0]}</span>
          </a>
        ))}
        {shown.length < list.length ? (
          <button type="button" onClick={() => setOpen(true)}>
            <i>+{list.length - shown.length}</i>
            <span>more</span>
          </button>
        ) : null}
      </div>
    </section>
  );
}

/** One way to reach the person, or one thing the reader may change. */
const Act = ({ icon, href, away = false, onPress, children }: { readonly icon: IconName; readonly href?: string; readonly away?: boolean; readonly onPress?: () => void; readonly children: ReactNode }) =>
  href ? (
    <a className="pf-act" href={href} {...(away ? { target: '_blank', rel: 'noreferrer' } : {})}>
      <Icon name={icon} size={14} />
      {children}
    </a>
  ) : (
    <button type="button" className="pf-act" onClick={onPress}>
      <Icon name={icon} size={14} />
      {children}
    </button>
  );

export function Cover({ view: m, editing, edit }: { readonly view: PersonPage; readonly editing: boolean; readonly edit: () => void }) {
  const p = m.profile;
  const there = useClockThere(p.zone);
  const part = p.badges?.badges[0]?.part;
  const tone = part ? PART_KEY[part] : 'across';
  const said = p.about || p.ask.length > 0;
  const words = m.mine && !editing;
  return (
    <section className="pf-cover" style={{ '--c': `var(--bd-${tone})`, '--c2': `var(--bd-${tone}-2)` } as CSSProperties}>
      <svg className="pf-map" viewBox="0 0 1200 300" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
        <path d={CONTOURS} />
      </svg>
      <div className="pf-who" style={faceTone(m.who)}>
        <PersonFace who={m.who} size="lg" />
        <div>
          <PageTitle>{p.name}</PageTitle>
          {p.left ? <p className="pf-left">No longer here</p> : null}
          {p.role ? <p className="pf-role">{p.role}</p> : null}
          {p.team || p.office || there ? (
            <p className="pf-where">
              {p.team ? <span>{p.team}</span> : null}
              {p.office ? (
                <span>
                  <Icon name="place" size={14} />
                  {p.office}
                </span>
              ) : null}
              {there ? (
                <span>
                  <Icon name="clock" size={14} />
                  {there} there
                </span>
              ) : null}
            </p>
          ) : null}
          {p.about ? <p className="pf-about">{p.about}</p> : null}
          {p.ask.length ? (
            <div className="pf-ask">
              <span id="pf-asks">Ask about</span>
              <ul aria-labelledby="pf-asks">
                {p.ask.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {words && !said ? (
            <p className="pf-acts">
              <Act icon="pen" onPress={edit}>
                Say what people can ask you
              </Act>
            </p>
          ) : null}
          {p.email || m.manage || (words && said) ? (
            <p className="pf-acts">
              {p.email ? (
                <Act icon="mail" href={`mailto:${p.email}`}>
                  Email
                </Act>
              ) : null}
              {p.email && p.teams ? (
                <Act icon="chat" href={`https://teams.microsoft.com/l/chat/0/0?users=${encodeURIComponent(p.email)}`} away>
                  Chat in Teams
                </Act>
              ) : null}
              {words && said ? (
                <Act icon="pen" onPress={edit}>
                  Change this
                </Act>
              ) : null}
              {m.manage ? (
                <Act icon="lock" href={m.manage}>
                  Manage access
                </Act>
              ) : null}
            </p>
          ) : null}
        </div>
      </div>
      {p.manager || p.leads.length || p.beside.length ? (
        <div className="pf-ties">
          {p.manager ? (
            <section>
              <h2>Reports to</h2>
              <a className="pf-boss" href={pageOf(p.manager)}>
                <FaceOf x={p.manager} />
                <span>
                  <b>{p.manager.name}</b>
                  {p.manager.role}
                </span>
              </a>
            </section>
          ) : null}
          {p.leads.length ? <Faces title="Leads" list={p.leads} /> : p.beside.length ? <Faces title="Works beside" list={p.beside} /> : null}
        </div>
      ) : null}
    </section>
  );
}
