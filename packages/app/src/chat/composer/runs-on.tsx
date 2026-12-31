/**
 * Where a conversation runs (ORC-0077), on the line under the message box,
 * as T3 names its machine there. There are three kinds of place, and the
 * list keeps them apart: Sprout, in the Vantage Hub; the custom agents a
 * person holds, each in a sandbox of its own (point 13); and the person's
 * own machines, in the agent each one has and with their own sign-ins. The
 * line is there only for a person with more than one place to pick. A
 * conversation keeps the place it began in, so once it began the line only
 * says where that is, and only when it is not Sprout.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { SPROUT_HOSTS_API, type SproutHost, type SproutHosts, type SproutPlace, type SproutTemplate } from '../../../../hub/src/sprout/contract.ts';
import { placeCan, SHARED_PLACE, type Ability } from '../../../../hub/src/sprout/abilities.ts';
import { get } from '../../lib/api.ts';
import { SproutFace } from '../../frame/sprout-face.tsx';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { BotIcon, ChevronDownIcon, ComputerIcon } from '../ui/icons.tsx';
import { Menu, MenuGroup, MenuGroupLabel, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuRadioItemIndicator, MenuTrigger } from '../ui/menu.tsx';
import { useComposerMenuProps } from './event-scope.ts';
import { ComposerSurface } from './surface.tsx';
import { useAgentName } from '../state/agent-name.ts';

export type ReadHosts = () => Promise<SproutHosts>;

/** Reads the machines the person named. Each page reads again: a machine is here or asleep as of now. */
export const readHosts: ReadHosts = () => get<SproutHosts>(SPROUT_HOSTS_API);

/** The machines the person named, and the templates they hold; none until read, and when the hub did not answer. */
export function useSproutHosts(read: ReadHosts = readHosts): SproutHosts {
  const [hosts, setHosts] = useState<SproutHosts>({ hosts: [] });
  useEffect(() => {
    let live = true;
    read().then(
      // An answer without the list is no list, as when the hub is older than hosts.
      (l) => live && Array.isArray(l?.hosts) && setHosts({ hosts: l.hosts, ...(Array.isArray(l.templates) ? { templates: l.templates } : {}), ...(Array.isArray(l.shared?.can) ? { shared: l.shared } : {}), ...(typeof l.default?.host === 'string' && l.default.host ? { default: l.default } : {}), ...(typeof l.off === 'string' ? { off: l.off } : {}) }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [read]);
  return hosts;
}

export interface RunsOnProps {
  readonly hosts: readonly SproutHost[];
  /** The templates the person holds, which run on the shared host. */
  readonly templates?: readonly SproutTemplate[] | undefined;
  /** What a conversation on the shared host can do, as it named it. */
  readonly shared?: { readonly can: readonly Ability[] } | undefined;
  /** Where a new conversation runs when the person picks nothing. */
  readonly standard?: SproutPlace | undefined;
  /** The machine the conversation runs on, or the shared host; empty for a new chat with no place yet. */
  readonly host: string;
  /** The agent the conversation runs in, as its host named it: its template. */
  readonly agent?: string | undefined;
  /** Picks where the new chat runs; absent once the conversation began, which keeps its place. */
  readonly onHost?: ((place: SproutPlace) => void) | undefined;
}

/** What the conversation's place can do, as the place named it: nothing beyond the contract's verbs before the hub says where it runs. */
export const canHere = (at: RunsOnProps | undefined): readonly Ability[] => (at ? placeCan(at, at.host) : []);

/** Whether a chat keeps the model and level it has: it began, where its place cannot change them then. */
export const modelLocked = (at: RunsOnProps | undefined, began: boolean | undefined): boolean => began === true && !canHere(at).includes('switch');

/** A template's value in the list: no machine may take the shared host's name, so none reads as one. */
const TEMPLATE_AT = `${SHARED_PLACE}/`;

/** The app a machine's conversations run in, as a person reads it; one not listed reads as the machine named it. */
const APPS: Readonly<Record<string, string>> = { 'claude-code': 'Claude Code', 't3-code': 'T3 Code' };
export const appOf = (agent: string | undefined): string | undefined => (agent === undefined ? undefined : (APPS[agent] ?? agent));

const capital = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);
const LINE = 'size-3.5 shrink-0';

/** One place as the line names it: what it is, then where. */
function PlaceName({ mark, name, where }: { readonly mark: ReactNode; readonly name: string; readonly where: string }) {
  return (
    <>
      {mark}
      <span className="min-w-0 truncate">
        <span className="font-medium text-ink2">{name}</span> {where}
      </span>
    </>
  );
}

function PlaceRow({ value, mark, name, note, standard }: { readonly value: string; readonly mark: ReactNode; readonly name: string; readonly note?: string | undefined; readonly standard: boolean }) {
  return (
    <MenuRadioItem value={value} closeOnClick>
      <span className="flex items-center gap-2">
        <span className="grid size-4 shrink-0 place-items-center text-muted">{mark}</span>
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {note ? <span className="shrink-0 text-s text-faint">{note}</span> : null}
        {standard ? (
          <Badge size="sm" variant="secondary">
            Default
          </Badge>
        ) : null}
        <MenuRadioItemIndicator />
      </span>
    </MenuRadioItem>
  );
}

const valueOf = (place: SproutPlace): string => (place.host === SHARED_PLACE ? `${TEMPLATE_AT}${place.template ?? ''}` : place.host);
const placeOf = (value: string): SproutPlace => (value.startsWith(TEMPLATE_AT) ? { host: SHARED_PLACE, template: value.slice(TEMPLATE_AT.length) } : { host: value });

/** The machines, by the app each runs its conversations in: one list for each app. */
function byApp(hosts: readonly SproutHost[]): readonly (readonly [string | undefined, readonly SproutHost[]])[] {
  const apps = new Map<string | undefined, SproutHost[]>();
  for (const h of hosts) apps.set(appOf(h.agent), [...(apps.get(appOf(h.agent)) ?? []), h]);
  return [...apps];
}

export function RunsOn({ hosts, templates = [], host, agent, standard, onHost }: RunsOnProps) {
  const layer = useComposerMenuProps();
  const own = templates.filter((t) => t.sprout);
  const custom = templates.filter((t) => !t.sprout);
  const sprout = useAgentName();
  const machine = host !== '' && host !== SHARED_PLACE ? host : undefined;
  const template = host === SHARED_PLACE ? custom.find((t) => t.name === agent) : undefined;
  const app = machine === undefined ? undefined : appOf(onHost ? hosts.find((h) => h.machine === machine)?.agent : agent);
  const choice = onHost !== undefined && templates.length + hosts.length > 1;
  // With nothing to pick, the line says only what is out of the ordinary.
  if (!choice && machine === undefined && template === undefined) return null;
  const shown =
    machine !== undefined ? (
      <PlaceName mark={<ComputerIcon className={LINE} />} name={machine} where={app ? `in ${app}` : 'your machine'} />
    ) : template ? (
      <PlaceName mark={<BotIcon className={LINE} />} name={capital(template.title)} where="in its own sandbox" />
    ) : (
      <PlaceName mark={<SproutFace state="resting" size={14} />} name={sprout} where="in the Vantage Hub" />
    );
  if (!choice)
    return (
      <ComposerSurface.ContextStrip>
        <span className="flex min-w-0 items-center gap-1.5 px-2 py-1 text-xs text-muted" data-chat-runs-on={host}>
          {shown}
        </span>
      </ComposerSurface.ContextStrip>
    );
  const value = valueOf({ host, ...(agent !== undefined ? { template: agent } : {}) });
  const usual = standard ? valueOf(standard) : undefined;
  const templateRow = (t: SproutTemplate, mark: ReactNode, name: string) => <PlaceRow key={t.name} value={`${TEMPLATE_AT}${t.name}`} mark={mark} name={name} standard={usual === `${TEMPLATE_AT}${t.name}`} />;
  return (
    <ComposerSurface.ContextStrip>
      <Menu>
        <MenuTrigger render={<Button size="xs" variant="ghost-muted" className="min-w-0 max-w-full font-normal" aria-label={`Runs on: ${machine ?? (template ? `${capital(template.title)}, in its own sandbox` : `${sprout}, in the Vantage Hub`)}`} data-chat-runs-on={host} />}>
          {shown}
          <ChevronDownIcon className="size-3 shrink-0" />
        </MenuTrigger>
        <MenuPopup align="start" side="top" className="min-w-64" {...layer}>
          <MenuRadioGroup value={value} onValueChange={(next: unknown) => typeof next === 'string' && next !== value && onHost(placeOf(next))}>
            {own.length ? (
              <MenuGroup>
                <MenuGroupLabel>In the Vantage Hub</MenuGroupLabel>
                {own.map((t) => templateRow(t, <SproutFace state="resting" size={16} />, sprout))}
              </MenuGroup>
            ) : null}
            {custom.length ? (
              <MenuGroup>
                <MenuGroupLabel>Custom agents, each in its own sandbox</MenuGroupLabel>
                {custom.map((t) => templateRow(t, <BotIcon className="size-4" />, capital(t.title)))}
              </MenuGroup>
            ) : null}
            {byApp(hosts).map(([name, machines]) => (
              <MenuGroup key={name ?? ''}>
                <MenuGroupLabel>{name ? `Your machines, in ${name}` : 'Your machines'}</MenuGroupLabel>
                {machines.map((h) => (
                  <PlaceRow key={h.machine} value={h.machine} mark={<ComputerIcon className="size-4" />} name={h.machine} note={h.here ? undefined : 'Asleep or offline'} standard={usual === h.machine} />
                ))}
              </MenuGroup>
            ))}
          </MenuRadioGroup>
        </MenuPopup>
      </Menu>
    </ComposerSurface.ContextStrip>
  );
}
