/** Everything a request handler or a job needs, built once at start. */
import type { Resolve } from './guard/outbound.ts';
import type { Tracer } from '@opentelemetry/api';
import type { ConnectorRegistry } from '@vantage/connectors';
import type { IndexTargetRegistry, TargetRegistry } from '@vantage/publish';
import type { Config } from './config.ts';
import type { Db } from './db/db.ts';
import type { SecretDrop } from './drop/index.ts';
import type { BlobStore } from './blob/blob.ts';
import type { Logger } from './log.ts';
import type { HubMetrics } from './metrics.ts';
import type { RenderPool } from './render/pool.ts';
import type { IssuerTokens } from './auth/issuer-token.ts';
import type { ConnectorTokens } from './auth/connector-token.ts';
import type { ModelProvider } from './revise/provider.ts';
import type { Load } from './load/load.ts';

export interface AppContext {
  readonly config: Config;
  readonly db: Db;
  /**
   * Where reads that tolerate a moment of replication lag go: page lists,
   * search, the bundle. The primary when no replica is
   * configured. Writes, jobs, and anything read right after a write use db.
   */
  readonly dbRead: Db;
  readonly blob: BlobStore;
  /** Where a secret a person types on a step card goes, when the hub names a store (VAN-2044). */
  readonly drop?: SecretDrop | undefined;
  readonly log: Logger;
  readonly tracer: Tracer;
  readonly metrics: HubMetrics;
  /** The load ledger and budgets (VAN-3107): the database, file store, render pool, and fetch here are already measured into it. */
  readonly load: Load;
  /** The connectors a source may name. */
  readonly connectors: ConnectorRegistry;
  /** The targets a publication may name. */
  readonly targets: TargetRegistry;
  /** The search indexes INDEX_TARGET may name (VAN-3084). */
  readonly indexTargets: IndexTargetRegistry;
  /** What connectors and targets reach the network with; tests hand in a recorded one. */
  readonly fetch: typeof fetch;
  /** How the addresses of an outside page's host are found; DNS, when it is left out. */
  readonly resolveHost?: Resolve;
  /** Where drawing runs, off the event loop. */
  readonly render: RenderPool;
  /** The model API the organization pays for, when AI_BASE_URL is set; revisions call it. */
  readonly ai?: ModelProvider | undefined;
  /** Access tokens the OIDC issuer signs for this hub, when OIDC_API_SCOPE is set. */
  readonly issuerTokens?: IssuerTokens | undefined;
  /** App-only access tokens connectors' own clients get from the issuer, when the hub has an issuer and an audience for them. */
  readonly connectorTokens?: ConnectorTokens | undefined;
  /** Set only by a test's hub, whose worlds name only what they prove: a new item may leave out a label its kind requires. */
  readonly loose?: true | undefined;
}
