export * from './target.ts';
export * from './publication.ts';
export * from './index-target.ts';
export * from './check.ts';
export * from './checks/index.ts';
export { fixtureIndexTarget, type FixtureIndex } from './targets/index-fixture.ts';
export { graphConnectorTarget, graphAcl, graphItem, graphSchema, membersGroupId, type GraphConnectorConfig } from './targets/graph-connector.ts';
export { fsTarget } from './targets/fs.ts';
export { azureBlobTarget } from './targets/azure-blob.ts';
export { cloudflareTarget } from './targets/cloudflare.ts';
export { gitTarget } from './targets/git.ts';
export { webhookTarget, sharepointTarget, confluenceTarget, teamsTarget } from './targets/http.ts';
import { TargetRegistry } from './target.ts';
import { IndexTargetRegistry } from './index-target.ts';
import { fsTarget } from './targets/fs.ts';
import { azureBlobTarget } from './targets/azure-blob.ts';
import { cloudflareTarget } from './targets/cloudflare.ts';
import { gitTarget } from './targets/git.ts';
import { graphConnectorTarget } from './targets/graph-connector.ts';
import { webhookTarget, sharepointTarget, confluenceTarget, teamsTarget } from './targets/http.ts';

/** Every built-in target, ready to use. */
export function defaultTargets(): TargetRegistry {
  return new TargetRegistry().register(fsTarget).register(azureBlobTarget).register(cloudflareTarget).register(gitTarget).register(webhookTarget).register(sharepointTarget).register(confluenceTarget).register(teamsTarget);
}

/** Every built-in index target. */
export function defaultIndexTargets(): IndexTargetRegistry {
  return new IndexTargetRegistry().register(graphConnectorTarget());
}
