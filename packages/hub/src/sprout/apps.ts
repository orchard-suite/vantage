/**
 * The apps an agent works in, as a person names them (VAN-5103): the one
 * list the sources under an answer and the steps on the way to it both
 * read. It says which app a tool's server is where the server is named for
 * its product, which app a page is in, and which app a command calls.
 *
 * No logo is held here. `site` is the host an app's logo is asked for by,
 * from this hub (`sites/routes.ts`), which reads it from the maker's own
 * site once and keeps it; `icon` is where the maker keeps it when that
 * site's first page does not show it to a stranger. Pure.
 */
export interface SourceApp {
  readonly app: string;
  readonly name: string;
  /** The host its logo is asked for by; none for an app that ships its own mark, or has none. */
  readonly site?: string;
}

interface Known {
  readonly name: string;
  readonly site?: string;
  readonly icon?: string;
  /** The programs that call it. */
  readonly programs?: readonly string[];
  /** Other hosts that are it, beside its site. */
  readonly hosts?: readonly string[];
}

const APPS = {
  vantage: { name: 'Vantage' },
  orrery: { name: 'Orrery' },
  web: { name: 'The web' },
  outlook: { name: 'Outlook' },
  teams: { name: 'Teams' },
  sharepoint: { name: 'SharePoint' },
  onedrive: { name: 'OneDrive' },
  directory: { name: 'Directory', hosts: ['graph.microsoft.com'] },
  defender: { name: 'Defender', site: 'security.microsoft.com', icon: 'https://security.microsoft.com/favicon.ico' },
  'azure-devops': { name: 'Azure DevOps', site: 'dev.azure.com', icon: 'https://cdn.vsassets.io/content/icons/favicon.ico', hosts: ['vsrm.dev.azure.com', 'feeds.dev.azure.com', 'pkgs.dev.azure.com'] },
  azure: { name: 'Azure', site: 'portal.azure.com', icon: 'https://learn.microsoft.com/en-us/media/logos/logo_azure.svg', programs: ['az', 'azd', 'func'], hosts: ['management.azure.com', 'api.loganalytics.io', 'api.applicationinsights.io'] },
  kubernetes: { name: 'Kubernetes', site: 'kubernetes.io', programs: ['kubectl', 'kubelogin', 'kustomize', 'helm'] },
  gitlab: { name: 'GitLab', site: 'gitlab.com', programs: ['glab'] },
  github: { name: 'GitHub', site: 'github.com', programs: ['gh'], hosts: ['api.github.com'] },
  git: { name: 'Git', site: 'git-scm.com', programs: ['git'] },
  docker: { name: 'Docker', site: 'docker.com', programs: ['docker'] },
  postgres: { name: 'PostgreSQL', site: 'postgresql.org', programs: ['psql', 'pg_dump'] },
  cloudflare: { name: 'Cloudflare', site: 'cloudflare.com', programs: ['cloudflared', 'wrangler'], hosts: ['api.cloudflare.com'] },
  grafana: { name: 'Grafana', site: 'grafana.com' },
  aws: { name: 'AWS', site: 'aws.amazon.com', icon: 'https://aws.amazon.com/favicon.ico', programs: ['aws'] },
  gcloud: { name: 'Google Cloud', site: 'cloud.google.com', programs: ['gcloud'] },
} as const satisfies Record<string, Known>;

const known: ReadonlyMap<string, Known> = new Map<string, Known>(Object.entries(APPS));
/** What a tool's server is often called beside its app's own name. */
const ALSO: Readonly<Record<string, keyof typeof APPS>> = { hub: 'vantage', catalog: 'orrery', graph: 'directory', postgresql: 'postgres', k8s: 'kubernetes' };

/** Each app as one value, so two readings of one step are the same. */
const NAMED: ReadonlyMap<string, SourceApp> = new Map([...known].map(([app, { name, site }]) => [app, { app, name, ...(site ? { site } : {}) }] as const));
export const appNamed = (app: keyof typeof APPS): SourceApp => NAMED.get(app)!;
/** The host an app's logo is asked for by; an app named by its own web address is that address. */
export const siteOfApp = (app: string): string | undefined => known.get(app)?.site ?? (app.includes('.') ? app : undefined);

const ICON_AT: ReadonlyMap<string, string | undefined> = new Map([...known.values()].flatMap((a) => (a.site ? [[a.site, a.icon] as const] : [])));
/** Whether an app's logo is asked for by this host. */
export const isAppSite = (host: string): boolean => ICON_AT.has(host);
/** Where an app's maker keeps its logo, when its site's first page does not name it. */
export const appIconAt = (host: string): string | undefined => ICON_AT.get(host);

/** The app a server is named for: `teams`, or `azure-devops-releases`, by the longest name it starts with. The web and its like are only themselves. */
export function appOfServer(server: string): SourceApp | undefined {
  const parts = server.toLowerCase().split(/[-_ ]+/);
  for (let n = parts.length; n > 0; n -= 1) {
    const id = parts.slice(0, n).join('-');
    if (id === 'web' && parts.length > 1) return undefined;
    const app = NAMED.get(ALSO[id] ?? id);
    if (app) return app;
  }
  return undefined;
}

const HOSTS: ReadonlyMap<string, string> = new Map([...known].flatMap(([id, a]) => [...(a.site ? [a.site] : []), ...(a.hosts ?? [])].map((h) => [h, id] as const)));

/** The Microsoft 365 app a page belongs to. */
export function appOfPage(host: string): SourceApp | undefined {
  if (/(^|\.)outlook\.(office|office365|live|cloud\.microsoft)(\.com)?$/.test(host) || host === 'outlook.cloud.microsoft') return appNamed('outlook');
  if (host === 'teams.microsoft.com' || host === 'teams.cloud.microsoft') return appNamed('teams');
  if (/-my\.sharepoint\.com$/.test(host)) return appNamed('onedrive');
  if (/\.sharepoint\.com$/.test(host)) return appNamed('sharepoint');
  return undefined;
}

const PROGRAMS: ReadonlyMap<string, string> = new Map([...known].flatMap(([id, a]) => (a.programs ?? []).map((p) => [p, id] as const)));
/** The parts of Azure's own program that are Azure DevOps. */
const DEVOPS = /^(?:devops|repos|pipelines|boards|artifacts)$/;
/** Words that come before the program a line runs. */
const BEFORE = /^(?:(?:[A-Za-z_]\w*=\S*|sudo|env|time|command|exec|then|do|if|while|!|xargs|timeout\s+\S+)\s+)+/;

/**
 * The one app a command calls. What is quoted, or written to a file, is not
 * run, so it names nothing; `git` beside another app is only how the work
 * got here. A script that calls no app, or two, has none.
 */
export function appOfCommand(command: string): SourceApp | undefined {
  const run = command.replace(/<<-?\s*['"]?(\w+)['"]?[\s\S]*?\n\s*\1\b/g, ' ');
  const bare = run.replace(/'[^']*'/g, "''").replace(/"(?:[^"\\$]|\\.|\$(?!\())*"/g, '""');
  const found = new Set<string>();
  for (const part of bare.split(/&&|\|\||[;|\n]|\$\(|`/)) {
    const [program = '', next = ''] = part.trim().replace(/^[({\s]+/, '').replace(BEFORE, '').split(/\s+/);
    const name = program.split('/').at(-1)!;
    const app = PROGRAMS.get(name);
    if (app) found.add(app === 'azure' && DEVOPS.test(next) ? 'azure-devops' : app);
  }
  if (/\b(?:curl|wget)\b/.test(bare)) for (const [, host] of run.matchAll(/https:\/\/([a-z0-9.-]+)/gi)) if (HOSTS.has(host!.toLowerCase())) found.add(HOSTS.get(host!.toLowerCase())!);
  if (found.size > 1) found.delete('git');
  const [only] = found;
  return found.size === 1 ? NAMED.get(only!) : undefined;
}
