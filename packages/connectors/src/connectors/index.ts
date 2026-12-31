import type { Connector } from '../connector.ts';
import { createRegistry, type ConnectorRegistry } from '../connector.ts';
import { orreryConnector } from './orrery/orrery.ts';
import { kubectlConnector } from './kubectl/kubectl.ts';
import { cloudflareConnector } from './cloudflare/cloudflare.ts';
import { azureResourceGraphConnector } from './azure-resource-graph/azure-resource-graph.ts';
import { azureAppConfigurationConnector } from './azure-app-configuration/azure-app-configuration.ts';
import { httpConnector } from './http/http.ts';
import { jiraConnector } from './jira/jira.ts';
import { jiraMirrorConnector } from './jira-mirror/jira-mirror.ts';
import { youtrackMirrorConnector } from './youtrack-mirror/youtrack-mirror.ts';
import { confluenceMirrorConnector } from './confluence-mirror/confluence-mirror.ts';
import { githubConnector } from './github/github.ts';
import { gitConnector } from './git/git.ts';
import { youtrackConnector } from './youtrack/youtrack.ts';
import { netsuiteConnector } from './netsuite/netsuite.ts';
import { vantageHubConnector } from './vantage-hub/vantage-hub.ts';

export * from './orrery/orrery.ts';
export * from './kubectl/kubectl.ts';
export * from './cloudflare/cloudflare.ts';
export * from './azure-resource-graph/azure-resource-graph.ts';
export * from './azure-app-configuration/azure-app-configuration.ts';
export * from './http/http.ts';
export * from './jira/jira.ts';
export * from './jira-mirror/jira-mirror.ts';
export * from './youtrack-mirror/youtrack-mirror.ts';
export * from './confluence-mirror/confluence-mirror.ts';
export * from './github/app.ts';
export * from './github/github.ts';
export * from './git/git.ts';
export * from './youtrack/youtrack.ts';
export * from './netsuite/netsuite.ts';
export * from './vantage-hub/vantage-hub.ts';

/** Every built-in connector with its default dependencies. */
export function builtinConnectors(): Connector[] {
  return [orreryConnector, kubectlConnector, cloudflareConnector, azureResourceGraphConnector, azureAppConfigurationConnector, httpConnector, jiraConnector, jiraMirrorConnector, confluenceMirrorConnector, githubConnector, gitConnector, youtrackConnector, youtrackMirrorConnector, netsuiteConnector, vantageHubConnector] as Connector[];
}

export function defaultRegistry(): ConnectorRegistry {
  return createRegistry(builtinConnectors());
}
