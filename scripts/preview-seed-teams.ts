/**
 * The preview hub's Teams (VAN-5056): Ada's chats and her team's channels
 * as Graph answers them, so the Comms lane has real people to show and a
 * bot to hide. A one-on-one with Dee holds a call and a few lines; a group
 * chat about the Globex launch runs back and forth with Fay and Gus; Hal
 * writes from Globex, outside the organization; a Workflows app posts a
 * card into the group chat. The Operations team has three channels:
 * Platform Alerts and Deploys, where only bots post, and General, where Cy
 * names Ada in a thread and Eve answers one Ada started.
 */
type Answer = [number, unknown];

const T0 = Date.now();
const at = (min: number): string => new Date(T0 + min * 60_000).toISOString();
const TENANT = 't-example';
/** A colleague's directory id, made from their name, as Graph writes one. */
export const idOf = (name: string): string => {
  const hex = [...name].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('').padEnd(32, '0').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};
const people: Readonly<Record<string, { readonly id: string; readonly tenant: string }>> = {
  Ada: { id: idOf('Ada'), tenant: TENANT },
  Dee: { id: idOf('Dee'), tenant: TENANT },
  Fay: { id: idOf('Fay'), tenant: TENANT },
  Gus: { id: idOf('Gus'), tenant: TENANT },
  Cy: { id: idOf('Cy'), tenant: TENANT },
  Eve: { id: idOf('Eve'), tenant: TENANT },
  Hal: { id: idOf('Hal'), tenant: 't-globex' },
};
const member = (name: string) => ({ displayName: name === 'Ada' ? 'Ada Example' : name, email: `${name.toLowerCase()}@${name === 'Hal' ? 'globex.example' : 'example.com'}`, userId: people[name]!.id, tenantId: people[name]!.tenant });
const user = (name: string) => ({ user: { id: people[name]!.id, displayName: name === 'Ada' ? 'Ada Example' : name, tenantId: people[name]!.tenant } });
const bot = (name: string) => ({ user: null, application: { id: `app-${name.toLowerCase().replace(/\W+/g, '-')}`, displayName: name } });
const card = [{ contentType: 'application/vnd.microsoft.card.adaptive' }];

interface Line {
  readonly min: number;
  readonly by: string;
  readonly text: string;
  readonly bot?: boolean;
  readonly names?: string;
}
const message = (id: string, l: Line, url: string) => ({
  id,
  messageType: 'message',
  createdDateTime: at(l.min),
  lastModifiedDateTime: at(l.min),
  from: l.bot ? bot(l.by) : user(l.by),
  body: { contentType: 'html', content: l.bot ? '<attachment id="1"></attachment>' : `<p>${l.text}</p>` },
  ...(l.bot ? { attachments: card } : {}),
  ...(l.names ? { mentions: [{ mentioned: user(l.names) }] } : {}),
  webUrl: url,
});

const CHATS: readonly { readonly id: string; readonly topic?: string; readonly members: readonly string[]; readonly lines: readonly Line[] }[] = [
  {
    id: 'chat-dee',
    members: ['Ada', 'Dee'],
    lines: [
      { min: -96, by: 'Dee', text: 'Got a minute to talk about the Comet returns?' },
      { min: -95, by: 'Ada', text: 'Calling you now.' },
      { min: -79, by: 'Dee', text: 'Thanks, that settles it. I will update the sheet.' },
    ],
  },
  {
    id: 'chat-globex',
    topic: 'Globex launch crew',
    members: ['Ada', 'Fay', 'Gus'],
    lines: [
      { min: -162, by: 'Fay', text: 'The Globex price list is in the shared folder.' },
      { min: -158, by: 'Gus', text: 'Two lines still show last year’s prices.' },
      { min: -151, by: 'Ada', text: 'I will fix those two before the call.' },
      { min: -150, by: 'Launch Workflows', text: '', bot: true },
      { min: -36, by: 'Fay', text: 'Can we move the launch note to Friday?' },
      { min: -33, by: 'Fay', text: 'Legal wants one more look at the terms.' },
    ],
  },
  {
    id: 'chat-hal',
    members: ['Ada', 'Hal'],
    lines: [
      { min: -126, by: 'Hal', text: 'Our team signed the renewal. Sending the copy by mail.' },
      { min: -124, by: 'Ada', text: 'Wonderful, thank you Hal.' },
    ],
  },
];
const chatUrl = (id: string): string => `https://teams.example.com/l/chat/${id}`;

const TEAM = { id: 'team-ops', displayName: 'Operations' };
const CHANNELS: readonly { readonly id: string; readonly displayName: string; readonly threads: readonly (readonly Line[])[] }[] = [
  { id: 'ch-alerts', displayName: 'Platform Alerts', threads: Array.from({ length: 14 }, (_, i) => [{ min: -400 + i * 27, by: 'Alert Bot', text: '', bot: true }]) },
  { id: 'ch-deploys', displayName: 'Deploys', threads: Array.from({ length: 4 }, (_, i) => [{ min: -300 + i * 70, by: 'Pipelines', text: '', bot: true }]) },
  {
    id: 'ch-general',
    displayName: 'General',
    threads: [
      [
        { min: -210, by: 'Cy', text: 'Who can review the Delta Portal sketches today?', names: 'Ada' },
        { min: -205, by: 'Ada', text: 'I can, after the Globex call.' },
      ],
      [
        { min: -70, by: 'Ada', text: 'The Ember checklist is ready for a look.' },
        { min: -54, by: 'Eve', text: 'Looks good. One note on the shipping step.' },
      ],
      [{ min: -20, by: 'Gus', text: 'Cake in the kitchen for Fay’s birthday.' }],
    ],
  },
];
const postUrl = (channel: string, root: string): string => `https://teams.example.com/l/message/${channel}/${root}`;

/** A channel's posts, newest first, each with its replies, as Graph answers with $expand=replies. */
function postsOf(channel: (typeof CHANNELS)[number]) {
  return channel.threads
    .map((t, i) => {
      const root = `${channel.id}-p${i}`;
      return { ...message(root, t[0]!, postUrl(channel.id, root)), replies: t.slice(1).map((l, j) => ({ ...message(`${root}-r${j}`, l, postUrl(channel.id, root)), replyToId: root })) };
    })
    .filter((p) => Date.parse(p.createdDateTime) <= T0)
    .reverse();
}

/** What Graph answers for Ada's Teams, or nothing when the path is not Teams'. */
export function teamsGraph(path: string): Answer | undefined {
  if (path === '/v1.0/me/chats')
    return [
      200,
      {
        value: CHATS.map((c) => ({ id: c.id, chatType: c.members.length > 2 ? 'group' : 'oneOnOne', ...(c.topic ? { topic: c.topic } : {}), webUrl: chatUrl(c.id), lastMessagePreview: { createdDateTime: at(Math.max(...c.lines.map((l) => l.min))) }, members: c.members.map(member) })),
      },
    ];
  const chat = /^\/v1\.0\/me\/chats\/([^/]+)\/messages$/.exec(path);
  if (chat) {
    const c = CHATS.find((x) => x.id === decodeURIComponent(chat[1]!));
    if (!c) return [404, { error: { code: 'NotFound' } }];
    const call = c.id === 'chat-dee' && process.env['PREVIEW_DAY'] !== 'free' ? [{ id: 'call-1', messageType: 'systemEventMessage', createdDateTime: at(-82), eventDetail: { '@odata.type': '#microsoft.graph.callEndedEventMessageDetail', callEventType: 'call', callDuration: 'PT11M', initiator: { user: { id: idOf('Ada') } }, callParticipants: [{ participant: { user: { id: idOf('Ada'), displayName: 'Ada Example' } } }, { participant: { user: { id: idOf('Dee'), displayName: 'Dee' } } }] } }] : [];
    return [200, { value: [...c.lines.filter((l) => l.min <= 0).map((l, i) => message(`${c.id}-m${i}`, l, chatUrl(c.id))), ...call].reverse() }];
  }
  if (path === '/v1.0/me/teamwork/associatedTeams' || path === '/v1.0/me/joinedTeams') return [200, { value: [TEAM] }];
  if (path === `/v1.0/teams/${TEAM.id}/allChannels` || path === `/v1.0/teams/${TEAM.id}/channels`) return [200, { value: CHANNELS.map((c) => ({ id: c.id, displayName: c.displayName })) }];
  const posts = new RegExp(`^/v1\\.0/teams/${TEAM.id}/channels/([^/]+)/messages(?:/([^/]+)(/replies)?)?$`).exec(path);
  if (posts) {
    const channel = CHANNELS.find((c) => c.id === decodeURIComponent(posts[1]!));
    if (!channel) return [404, { error: { code: 'NotFound' } }];
    const all = postsOf(channel);
    if (!posts[2]) return [200, { value: all }];
    const root = all.find((p) => p.id === decodeURIComponent(posts[2]!));
    if (!root) return [404, { error: { code: 'NotFound' } }];
    return posts[3] ? [200, { value: root.replies }] : [200, root];
  }
  return undefined;
}
