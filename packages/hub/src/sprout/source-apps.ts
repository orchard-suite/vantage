/**
 * The apps an answer's sources are in, as a person names them: which app a
 * tool call reached, and what kind of thing it looks at. A tool's server
 * has whatever name its organization gave it, so a Microsoft app is told
 * by the pages its answers link and by the product its tool says it calls,
 * never by the server's name alone. Pure.
 */
import type { Act } from './watch/act-name.ts';

export interface SourceApp {
  readonly app: string;
  readonly name: string;
}

const NAMED: Readonly<Record<string, string>> = { vantage: 'Vantage', orrery: 'Orrery', outlook: 'Outlook', teams: 'Teams', sharepoint: 'SharePoint', onedrive: 'OneDrive', defender: 'Defender', web: 'The web' };
const named = (app: string): SourceApp => ({ app, name: NAMED[app]! });

/** The Microsoft app a page belongs to. */
function appOfHost(host: string): string | undefined {
  if (/(^|\.)outlook\.(office|office365|live|cloud\.microsoft)(\.com)?$/.test(host) || host === 'outlook.cloud.microsoft') return 'outlook';
  if (host === 'teams.microsoft.com' || host === 'teams.cloud.microsoft') return 'teams';
  if (/-my\.sharepoint\.com$/.test(host)) return 'onedrive';
  if (/\.sharepoint\.com$/.test(host)) return 'sharepoint';
  return undefined;
}

export const hostOf = (link: string | undefined): string | undefined => {
  try {
    return link ? new URL(link).hostname.replace(/^www\./, '') : undefined;
  } catch {
    return undefined;
  }
};

/** What an organization says of a tool: the name it gave it, and the host of the product it calls. */
export type ToolSaid = (server: string) => { readonly title?: string; readonly product?: string } | undefined;

const words = (s: string): string => {
  const said = s.replace(/[_-]+/g, ' ').trim();
  return said.charAt(0).toUpperCase() + said.slice(1);
};

/** The app a call's server is, from the pages it links, then what its organization says of it, then its name. */
export function appOf(server: string, links: readonly string[], said: ToolSaid): SourceApp {
  for (const link of links) {
    const app = appOfHost(hostOf(link) ?? '');
    if (app) return named(app);
  }
  if (NAMED[server]) return named(server);
  const tool = said(server);
  if (/(^|\.)(graph\.microsoft|office|office365)\.com$/.test(tool?.product ?? '')) {
    if (/mail|calendar/i.test(server)) return named('outlook');
    if (/chat|teams/i.test(server)) return named('teams');
  }
  return { app: server, name: tool?.title ?? words(server) };
}

/** What a call does with what it reaches: opens a thing, or looks for some. None: it changes something, or only helps the work along. */
export function lookOf({ app, act }: Act): 'read' | 'search' | undefined {
  const said = act.toLowerCase();
  if (app === 'orrery' && !/^(search_entities|get_|run_query|traverse|open_link|estate_summary|list_findings)/.test(said)) return undefined;
  if (app === 'orrery' && /^(get_model_definition|get_budgets)/.test(said)) return undefined;
  if (app === 'vantage') return /^(vantage_read|get \/text\/read|get \/items\/\{\})$/.test(said) ? 'read' : /^(vantage_find|get \/items|get \/search)$/.test(said) ? 'search' : undefined;
  if (/draft|reply|send|post_message|compose|create|update|delete|write|patch|upload|save|run_action|start|install|settle|withdraw|propose|cancel|approve/.test(said)) return undefined;
  if (/huntingquery|run_query|query$/.test(said)) return 'read';
  if (/search|find/.test(said)) return 'search';
  if (/^(post|put|delete) /.test(said)) return /\/ask$/.test(said) ? 'read' : undefined;
  if (/^get |^(get|read|open|fetch|list|show|download|view|ask|lookup|who)/.test(said)) return 'read';
  return undefined;
}

const FILE_WORDS: readonly (readonly [RegExp, string])[] = [
  [/\.(xlsx?|xlsm|csv)$/i, 'Excel file'],
  [/\.(docx?|dotx)$/i, 'Word file'],
  [/\.(pptx?|potx)$/i, 'PowerPoint file'],
  [/\.pdf$/i, 'PDF'],
  [/\.(png|jpe?g|gif|webp|svg)$/i, 'Picture'],
  [/\.(txt|md|json|ya?ml|xml|log|zip|msg|eml)$/i, 'File'],
];
/** What a file is, by its name; none for a name that is no file's. */
export const fileWord = (name: string): string | undefined => FILE_WORDS.find(([is]) => is.test(name))?.[1];

/** What kind of thing a call reads, in a word. */
export function whatOf(app: string, act: string, link: string | undefined): string {
  if (app === 'vantage') return !link ? 'Work item' : /\/work\//.test(link) ? 'Work item' : /\/decisions\//.test(link) ? 'Decision' : /\/sprout\//.test(link) ? 'Chat' : /\/(guide|help)\b/.test(link) ? 'Guide page' : /journal/.test(link) ? 'Journal' : 'Document';
  if (/query/i.test(act)) return 'Query';
  if (app === 'outlook') return /event|calendar/i.test(act) ? 'Meeting' : 'Email';
  if (app === 'teams') return /channel/i.test(act) ? 'Channel post' : 'Chat';
  const noun = act.replace(/^GET /, '').split('/').filter((x) => x && x !== '{}' && !/^v\d/.test(x)).at(-1) ?? '';
  const said = noun.replace(/^(get|read|open|fetch|list|show|download|view|search|find)_?/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase().replace(/ies$/, 'y').replace(/([^s])s$/, '$1').trim();
  return said ? said.charAt(0).toUpperCase() + said.slice(1) : 'Answer';
}
