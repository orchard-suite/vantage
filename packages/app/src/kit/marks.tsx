/**
 * The object grammar every page draws with (VAN-5017): the key chip, the
 * ring and the seal, faces for people, agents, other systems and nobody, a
 * space's tile, the mark tile and the page header. GRAMMAR.md says when to
 * use each; the styles are the hub's (look-grammar.ts).
 */
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { familyFor } from '../../../render/src/kit.ts';
import type { Row } from '../../../hub/src/tracking/read.ts';
import type { Look } from '../../../hub/src/tracking/look.ts';
import { toWho, type Who } from '../../../hub/src/auth/address.ts';
import { aiOf, type AgentShown, type Ai } from '../../../hub/src/auth/agent-shown.ts';
import type { Waits } from '../../../hub/src/web/waits.ts';
import { agentWords, initials, isTeam, nameShow, photoOf, whoName } from '../lib/people.ts';
import { SproutFace } from '../frame/sprout-face.tsx';
import { Icon, type IconName } from './icon.tsx';
import { AboutPop } from './controls.tsx';
import { useBar, useBarAbout, useBarName, usePhone } from '../frame/page-bar.ts';

export type RingClass = Row['class'] | 'proposed';
export type SealStatus = 'proposed' | 'accepted' | 'superseded' | 'deprecated' | 'declined';

/** The status ring every list draws: a state's class, or a proposed record, and what its look adds to the class (tracking/look.ts). */
export const Ring = ({ cls, look }: { readonly cls: RingClass; readonly look?: Look | undefined }) => <span className={look ? `ring ${cls} ${look}` : `ring ${cls}`} aria-hidden="true" />;

/** A record's seal: a diamond, so a decision never reads as a work item's ring. */
export const Seal = ({ status }: { readonly status?: SealStatus }) => <span className={status ? `seal ${status}` : 'seal'} aria-hidden="true" />;

/** What a key chip's hover card says: the thing's title, its mark, and a short line under it. */
export interface KeyCard {
  readonly title?: string;
  readonly mark?: { readonly ring: RingClass } | { readonly seal: SealStatus };
  readonly line?: string;
}

/** A key chip: the key in monospace, never broken, always a link; a key with no page links to the search for it. */
export function KeyChip({ k, href, card }: { readonly k: string; readonly href?: string; readonly card?: KeyCard }) {
  const to = href ?? `/search?q=${encodeURIComponent(k)}`;
  const data = card?.title ? { 'data-card-title': card.title, ...(card.line ? { 'data-card-line': card.line } : {}), ...(card.mark ? { 'data-card-mark': 'ring' in card.mark ? `ring ${card.mark.ring}` : `seal ${card.mark.seal}` } : {}) } : {};
  return (
    <a className="key" href={to} {...(/^https?:/.test(to) ? { target: '_blank', rel: 'noopener' } : {})} {...data}>
      {k}
    </a>
  );
}

/** 16, 20, 24, and 28 pixels: `row` is a face beside a name in a fact or a list. */
export type FaceSize = 'sm' | 'md' | 'row' | 'lg';
const sized = (size: FaceSize): string => (size === 'md' ? '' : ` ${size}`);

/** What fills a person's face: the photo they keep, else their initials. */
function FaceFill({ who, name }: { readonly who: Who; readonly name: string }) {
  const photo = photoOf(who);
  return photo ? <img src={photo} alt="" loading="lazy" decoding="async" /> : <span aria-hidden="true">{initials(name)}</span>;
}

/** Whose face or name this is, for the card over it and the page a press opens (frame/face-cards.tsx); nothing for words that name no one. */
export const whose = (who: Who): { readonly 'data-who'?: string } => {
  const id = typeof who === 'string' ? who : who.id;
  return id ? { 'data-who': id } : {};
};

/** A person's name in a line of text: the card over it and the press that opens their page, as their face has. Words that name no one the hub knows stay words. */
export function PersonName({ who, children }: { readonly who: Who | string; readonly children?: ReactNode }) {
  const w = typeof who === 'string' ? toWho(who) : who;
  return (
    <span className="p-name" {...whose(w)}>
      {children ?? whoName(w)}
    </span>
  );
}

/** A person's round face: their photo, else their initials on their family's tint; their name on hover. */
export function PersonFace({ who, size = 'md' }: { readonly who: Who; readonly size?: FaceSize }) {
  const name = whoName(who);
  return (
    <span className={`avatar face fam-${familyFor(name)}${sized(size)}`} title={name} role="img" aria-label={name} {...whose(who)}>
      <FaceFill who={who} name={name} />
    </span>
  );
}

/** A person's face alone, in a row, their name on hover. */
export function Face({ who }: { readonly who: Who }) {
  const name = whoName(who);
  return (
    <span className={`avatar fam-${familyFor(name)}`} title={name} role="img" aria-label={name} {...whose(who)}>
      <FaceFill who={who} name={name} />
    </span>
  );
}

/** What an agent's mark says on hover: its name, and where it runs. */
const agentSaid = (a: AgentShown): string => `${agentWords(a)}${a.place ? `, on ${a.place.text}` : ''}`;

/** An AI's logo; the line bee for an agent whose AI nothing says. */
const AiLogo = ({ ai }: { readonly ai: Ai | undefined }) => (ai ? <span className={`ai-logo ai-${ai}`} /> : <Icon name="bee" size={14} />);

/**
 * An agent's mark (VAN-5010): the face of the person it works for with its
 * AI's logo on the corner. A background job, which no person started, is
 * Graft's bee, whole; an agent with no person a reader may know is the line bee.
 * A dot while it works.
 */
export function AgentMark({ a, live = false, size = 'row' }: { readonly a: AgentShown; readonly live?: boolean; readonly size?: FaceSize }) {
  const said = agentSaid(a);
  const name = a.person ? whoName(a.person) : '';
  return (
    <span className={`ag-mark${sized(size)}${live ? ' live' : ''}`} title={said} role="img" aria-label={said}>
      {a.job ? (
        <img className="ag-bee" src="/assets/brand/graft-mark.svg" alt="" decoding="async" />
      ) : a.person ? (
        <>
          <span className={`avatar face fam-${familyFor(name)}`}>
            <FaceFill who={a.person} name={name} />
          </span>
          <span className="ag-badge" aria-hidden="true">
            <AiLogo ai={a.ai} />
          </span>
        </>
      ) : (
        <span className="ag-alone" aria-hidden="true">
          <AiLogo ai={a.ai} />
        </span>
      )}
    </span>
  );
}

/** Where an agent runs, after the mark of the kind of machine it is. */
export const AgentPlace = ({ a }: { readonly a: AgentShown }) =>
  a.place ? (
    <span className="ag-place">
      <Icon name={a.place.on === 'server' ? 'server' : 'monitor'} size={14} />
      <span>{a.place.text}</span>
    </span>
  ) : null;

/** An agent with its mark and name, and under the name where it runs and what `note` says of it; `short` leaves the second line out, for a row with one. */
export function AgentLine({ a, live = false, note, short = false }: { readonly a: AgentShown; readonly live?: boolean; readonly note?: ReactNode; readonly short?: boolean }) {
  return (
    <span className="ag-line">
      <AgentMark a={a} live={live} />
      <span className="ag-who">
        <span>{agentWords(a)}</span>
        {short ? null : <AgentPlace a={a} />}
        {note ? <span className="ag-note">{note}</span> : null}
      </span>
    </span>
  );
}

/** A sign-in of an agent, where its key is managed: the logo its name says, else the line bee, on a tile; a dot while it works. */
export function SignInFace({ label, live = false, size = 'md' }: { readonly label: string; readonly live?: boolean; readonly size?: FaceSize }) {
  const graft = /^graft\b/i.test(label.trim());
  return (
    <span className={`ag-tile${graft ? ' bee' : ''}${sized(size)}${live ? ' live' : ''}`} title={label} role="img" aria-label={label}>
      {graft ? <img className="ag-bee" src="/assets/brand/graft-mark.svg" alt="" decoding="async" /> : <AiLogo ai={aiOf(label)} />}
    </span>
  );
}

/** Another system (Orrery, GitHub, Jira, Dispatch): a square outline with two capitals. */
export function SystemFace({ name, size = 'md' }: { readonly name: string; readonly size?: FaceSize }) {
  return (
    <span className={`sysface${sized(size)}`} title={name} role="img" aria-label={name}>
      <span aria-hidden="true">{initials(name)}</span>
    </span>
  );
}

/** No one: a dashed empty face. */
export const NobodyFace = ({ size = 'md' }: { readonly size?: FaceSize }) => <span className={`face-none${sized(size)}`} title="Nobody" aria-hidden="true" />;

/** "Nobody", with its face: what a page says where no one owns or holds a thing. */
export function Nobody({ size = 'sm' }: { readonly size?: FaceSize }) {
  return (
    <span className="who-line">
      <NobodyFace size={size} />
      <span className="nobody">Nobody</span>
    </span>
  );
}

/** A person with their face and name, as the reader asked people to read: full name, first name, or the face alone. */
export function PersonLine({ who, size = 'sm', me }: { readonly who: Who; readonly size?: FaceSize; /** The reader's address: the reader reads You. */ readonly me?: string | undefined }) {
  const name = me && who === me ? 'You' : whoName(who);
  // A team has no first name to go by.
  const show = isTeam(who) ? 'full' : nameShow();
  return (
    <span className="who-line" {...whose(who)}>
      <PersonFace who={who} size={size} />
      {show === 'face' ? <span className="sr-only">{name}</span> : <span>{show === 'first' ? (name.split(/\s+/)[0] ?? name) : name}</span>}
    </span>
  );
}

/** A person in a rail: their face and the name they go by, the address on hover. */
export function PersonRail({ who }: { readonly who: Who }) {
  const name = whoName(who);
  return (
    <span className="rl-who" title={typeof who === 'string' ? who : name} {...whose(who)}>
      <span className={`avatar fam-${familyFor(name)}`} aria-hidden="true">
        <FaceFill who={who} name={name} />
      </span>
      <span>{name}</span>
    </span>
  );
}

/** A space's tile: its first letter on its family's tint; a small one leads a row of a list. */
export function SpaceTile({ slug, name, small = false }: { readonly slug: string; readonly name: string; readonly small?: boolean }) {
  return (
    <span className={`spacetile fam-${familyFor(slug)}${small ? ' sm' : ''}`} aria-hidden="true">
      {name.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase() || '?'}
    </span>
  );
}

/** The forms a page header's 28px tile shows. */
export type Tile =
  | { readonly form: 'work' | 'records' | 'standard' | 'exception' | 'docs' | 'desk' | 'floor' | 'library' | 'search' | 'settings' | 'sprout' }
  | { readonly form: 'space'; readonly name: string; readonly slug: string; readonly letter?: string }
  | { readonly form: 'item'; readonly ring: RingClass }
  | { readonly form: 'record'; readonly seal: SealStatus }
  | { readonly form: 'person'; readonly who: Who }
  | { readonly form: 'agent'; readonly agent: AgentShown; readonly live?: boolean }
  | { readonly form: 'sign-in'; readonly label: string; readonly live?: boolean }
  | { readonly form: 'icon'; readonly icon: IconName };

const TILE_ICON: Record<string, IconName> = { work: 'board', records: 'record', standard: 'standard', exception: 'shield', docs: 'book', desk: 'desk', floor: 'floor', library: 'book', search: 'search', settings: 'sliders' };

/** The 28px mark tile at the head of a page. */
export function MarkTile({ tile: t }: { readonly tile: Tile }) {
  switch (t.form) {
    case 'space':
      return (
        <span className={`ptile ptile-space fam-${familyFor(t.slug)}`} aria-hidden="true">
          {(t.letter ?? t.name.replace(/[^\p{L}\p{N}]/gu, '').charAt(0)).toUpperCase()}
        </span>
      );
    case 'item':
      return (
        <span className="ptile" aria-hidden="true">
          <Ring cls={t.ring} />
        </span>
      );
    case 'record':
      return (
        <span className="ptile" aria-hidden="true">
          <Seal status={t.seal} />
        </span>
      );
    case 'person':
      return (
        <span className="ptile face" aria-hidden="true">
          <PersonFace who={t.who} size="lg" />
        </span>
      );
    case 'agent':
      return (
        <span className="ptile face" aria-hidden="true">
          <AgentMark a={t.agent} live={t.live ?? false} size="lg" />
        </span>
      );
    case 'sign-in':
      return (
        <span className="ptile face" aria-hidden="true">
          <SignInFace label={t.label} live={t.live ?? false} size="lg" />
        </span>
      );
    case 'sprout':
      return (
        <span className="ptile" aria-hidden="true">
          <SproutFace state="resting" size={18} />
        </span>
      );
    case 'icon':
      return (
        <span className="ptile" aria-hidden="true">
          <Icon name={t.icon} />
        </span>
      );
    default:
      return (
        <span className="ptile" aria-hidden="true">
          <Icon name={TILE_ICON[t.form]!} />
        </span>
      );
  }
}

/** A page's title alone, for a page with a head of its own: one about a person, whose title stands beside their face and their badges (VAN-5102), a work item's, whose title stands under its type and key (VAN-5084), and a decision record's and its list's, which are set as an official paper is (VAN-5107), and a question of a desk's Playbook, which stands beside its list (VAN-3223). Every other page's is in its PageHeader. */
export function PageTitle({ children }: { readonly children: ReactNode }) {
  return <h1>{children}</h1>;
}

/**
 * A page's header (VAN-5067 point 2): its mark tile, its title at the one
 * title size, the facts under it set apart by gaps, and the page's controls
 * and any mode's controls on the title line. Words that explain the page sit
 * behind a help button on the title, never on a line of their own. `lead`
 * takes the tile's place for a page whose first control says where the
 * reader is, such as Today's switcher among the reader's dashboards.
 */
export function PageHeader({
  tile,
  lead,
  title,
  titleId,
  editor,
  above,
  sub,
  about,
  mode,
  line,
  actions,
  bar,
  long,
  waits,
}: {
  readonly tile?: Tile;
  readonly lead?: ReactNode;
  readonly title: ReactNode;
  readonly titleId?: string;
  /** In place of the title while it is renamed. */
  readonly editor?: ReactNode;
  /** The line over the title that says where the page sits: its parent, its program. */
  readonly above?: ReactNode;
  readonly sub?: readonly ReactNode[];
  /** What the reader is told of this one thing, such as who sees a space, opened on demand. How a page works is in the guide. */
  readonly about?: ReactNode;
  /** A mode's control, such as Customize, on the title line itself (VAN-5067). */
  readonly mode?: ReactNode;
  /** The one line of facts the page leads with, under its title. */
  readonly line?: ReactNode;
  readonly actions?: ReactNode;
  /** The name a phone's top bar gives the page, in place of this title: `true` when the bar's own step already says it. A title that is the step's words is never said twice; any other stays on the page. */
  readonly bar?: string | true;
  /** The facts are too long to stand beside the controls, so they take the whole width under both. */
  readonly long?: boolean;
  /** What on the page waits on the reader, or that nothing does (waits.ts). */
  readonly waits?: Waits;
}) {
  const parts = (sub ?? []).filter((s) => s !== null && s !== undefined && s !== false && s !== '');
  const step = useBar('step');
  const place = useBar('lead');
  // On a phone the top bar says the name, so the header does not say it again.
  const said = usePhone() && !editor && step !== undefined && (bar !== undefined || title === step);
  useBarName(said && typeof bar === 'string' ? bar : undefined);
  useBarAbout(about);
  return (
    <header className={`phead${above ? ' above' : ''}${lead ? ' lead' : tile || above ? '' : ' bare'}${said ? ' said' : ''}${long ? ' long' : ''}`}>
      {lead ? <div className="plead">{lead}</div> : !tile ? null : said ? place && createPortal(<MarkTile tile={tile} />, place) : <MarkTile tile={tile} />}
      <div className="pmain">
        {above ? <div className="pabove">{above}</div> : null}
        <div className="ptitle">
          {editor ?? <h1 {...(titleId ? { id: titleId } : {})}>{title}</h1>}
          {about && !editor ? <AboutPop>{about}</AboutPop> : null}
          {mode ? <div className="pmode">{mode}</div> : null}
        </div>
        {line ?? null}
        {parts.length ? (
          <div className="psub" onClick={openWhole}>
            {parts.map((s, i) => (
              <span key={i}>{s}</span>
            ))}
          </div>
        ) : null}
        {waits ? <WaitsLine w={waits} /> : null}
      </div>
      {actions ? <div className="pacts">{actions}</div> : null}
    </header>
  );
}

/** On a phone the facts are one line; a press on them, and not on a link in them, opens the line whole. */
const openWhole = (e: React.MouseEvent<HTMLElement>): void => {
  if (!(e.target as Element).closest('a,button,summary')) e.currentTarget.classList.toggle('whole');
};

/** The page's title where the top bar or a row of tabs already shows it: only a reader's voice says it. */
export function QuietTitle({ title }: { readonly title: string }) {
  return <h1 className="sr-only">{title}</h1>;
}

/** The page's main act: its button where it is drawn, and an icon in a phone's top bar. The button leads with its icon. */
export function InBar({ children }: { readonly children: ReactNode }) {
  const acts = useBar('acts');
  return usePhone() && acts ? createPortal(children, acts) : <>{children}</>;
}

/** What waits on the reader here, under the title: the first ask in a sentence and its one act, or that nothing does. It wraps, never cut. */
export function WaitsLine({ w }: { readonly w: Waits }) {
  return (
    <p className={w.ask ? 'pwait ask' : 'pwait'} role="status">
      {w.ask ? <Icon name="inbox" size={14} /> : null}
      <span>{w.text}</span>
      {w.act ? (
        <a className="pwait-act" href={w.act.href}>
          {w.act.label}
        </a>
      ) : null}
    </p>
  );
}

/**
 * A page's controls under its header: its views, its query, its facets,
 * and how it lays out (VAN-5067: one line of controls). Each keeps its own
 * row on a wide screen; on a phone they share one line that scrolls
 * sideways, and a menu opened from it rises from the foot of the screen.
 */
export function ControlLine({ children }: { readonly children: ReactNode }) {
  return <div className="ctl">{children}</div>;
}

/** The title of a page with a head of its own: a bar that holds it beside the page's tabs and controls, after a link to the space it belongs to, or a page of the guide. */
export function BarTitle({ title, space }: { readonly title: string; readonly space?: { readonly name: string; readonly href: string } | undefined }) {
  return (
    <h1>
      {space ? <a href={space.href}>{space.name}</a> : null}
      {title}
    </h1>
  );
}
