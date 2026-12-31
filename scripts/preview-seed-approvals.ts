/**
 * The preview hub's approvals from another system (preview-hub.ts wires it):
 * the catalog answers what waits on Ada with five infrastructure applies, each
 * a plan the way an apply's run says it. One names the work it is for, which
 * the seed files, and does something of every sort; one gives one grant, one makes
 * several changes, one is long enough that its groups fold, and one is an
 * older run that says its plan only by Terraform names. The Inbox draws each
 * as its approval card. The catalog's address and token are the jobs seed's.
 */
const CATALOG = 'https://catalog.example.com';
const WEB = 'https://orrery.example.com';

const ago = (min: number): string => new Date(Date.now() - min * 60_000).toISOString();
const ID = '00000000-0000-0000-0000-000000000001';

type Thing = { title: string; icon?: string; about?: string; id?: string; unnamed?: string };
const mi = (title: string, more: Partial<Thing> = {}): Thing => ({ title, icon: 'azure_managed_identities', about: 'managed identity', ...more });
const registry: Thing = { title: 'acmeregistry', icon: 'azure_container_registries', about: 'container registry' };

/** A role assignment the plan gives or takes away, with the text the plan says for it. */
function grant(act: 'add' | 'remove' | 'replace', name: string, who: Thing, role: string, on: Thing, more: { can?: string; wide?: string; parts?: { name: string; how: string }[] } = {}) {
  const sign = act === 'add' ? '+' : act === 'remove' ? '-' : '-/+';
  const code = [`  ${sign} resource "azurerm_role_assignment" "${name}" {`, `      ${sign[0]} principal_id         = "${who.id ?? ID}"`, `      ${sign[0]} role_definition_name = "${role}"`, `      ${sign[0]} scope                = "/subscriptions/11111111-1111-1111-1111-111111111111/resourceGroups/rg-shared"`, '    }'].join('\n');
  return { act, kind: 'azurerm_role_assignment', name, code, ...(more.parts ? { parts: more.parts } : {}), access: { who, can: more.can ?? `act as ${role} on`, on, role, ...(more.wide ? { wide: more.wide } : {}) } };
}

const wholePlan = (lines: number): string => ['Terraform will perform the following actions:', ...Array.from({ length: lines - 2 }, (_, i) => `  # line ${i + 1} of the plan`), `Plan: 2 to add, 0 to change, 1 to destroy.`].join('\n');

/** What the catalog tells first of a run whose asker said what it is for. */
interface About {
  readonly why: string;
  readonly asker: string;
  readonly work: string;
}

/** The facts an apply's run carries, as the catalog writes them, around its plan. */
function parts(planned: unknown, planLines: number, about?: About) {
  return [
    ...(about ? [{ title: 'Why', value: about.why }, { title: 'Asked by', value: about.asker }, ...(about.work ? [{ title: 'Work', value: about.work }] : [])] : []),
    { title: 'Environment', value: 'prod' },
    { title: 'Operation', value: 'apply' },
    { title: 'Commit', value: '4242abcd1001' },
    { title: 'Image', value: 'acmeregistry.azurecr.io/acme/shop-infra@sha256:0000000000000000000000000000000000000000000000000000000000000001' },
    { title: 'Stored plan', value: 'apply-plan-0000000000000001.tfplan' },
    { title: 'Plan digest', value: '0000000000000000000000000000000000000000000000000000000000000001' },
    { title: 'Change statement', value: 'change shop/prod/plan-0000000000000001' },
    { title: 'Change statement digest', value: 'sha256:0000000000000000000000000000000000000000000000000000000000000002' },
    { title: 'Planned', planned },
    { title: 'Plan', text: wholePlan(planLines) },
  ];
}

const ONE = { items: [grant('add', 'registry_reader["shop/jobs"]', mi('shop-apply', { id: ID }), 'Container Registry Repository Reader', registry)], where: { name: 'prod' } };

const SEVERAL = {
  items: [
    grant('remove', 'shop_apply_appconfig', mi('shop-apply'), 'App Configuration Data Owner', { title: 'shop-config' }),
    grant('add', 'shop_plan_job_secrets', mi('shop-plan'), 'Runner Job Secret Reader (rg-app)', { title: 'rg-app', icon: 'azure_resource_groups', about: 'resource group' }, { wide: 'whole resource group' }),
    { act: 'add', kind: 'azurerm_role_definition', name: 'job_secret_reader', icon: 'azure_entra_identity_custom_roles', about: 'role', title: 'Runner Job Secret Reader (rg-app)', code: '  + resource "azurerm_role_definition" "job_secret_reader" {\n      + name = "Runner Job Secret Reader (rg-app)"\n    }' },
  ],
  where: { name: 'prod' },
};

const ORPHAN = (n: number): Thing => ({ title: `00000000-0000-0000-0000-00000000010${n}`, icon: 'person', about: 'principal', unnamed: 'Name not found in Azure' });
const replaced = [{ name: 'condition', how: 'replaces' }, { name: 'id', how: 'later' }];
const TEAMS = ['web', 'payments', 'data', 'platform', 'beacon', 'comet'];
const LONG = {
  items: [
    { act: 'remove', kind: 'azurerm_user_assigned_identity', name: 'pipeline["web"]', icon: 'azure_managed_identities', about: 'managed identity', title: 'web-pipeline' },
    ...[1, 2, 3].map((n) => grant('replace', `registry_reader["old-${n}"]`, ORPHAN(n), 'Container Registry Repository Reader', registry, { parts: replaced })),
    { act: 'remove', kind: 'azurerm_federated_identity_credential', name: 'pipeline["web"]', access: { who: { title: 'project_path:acme/web:ref_type:branch:ref:main', icon: 'fingerprint', about: 'workload' }, can: 'sign in as', on: mi('web-pipeline'), role: 'federated credential' } },
    ...Array.from({ length: 16 }, (_, i) => grant('remove', `state_access["${TEAMS[i % 6]}-${i}"]`, mi(`${TEAMS[i % 6]}-${i < 8 ? 'apply' : 'plan'}`), i < 8 ? 'Storage Blob Data Contributor' : 'Storage Blob Data Reader', { title: `${TEAMS[i % 6]}state` }, { can: i < 8 ? 'read and write the files in' : 'read the files in' })),
    grant('add', 'shop_plan_reader', mi('shop-plan'), 'Reader', { title: '11111111-1111-1111-1111-111111111111', icon: 'azure_subscriptions', about: 'subscription' }, { can: 'read everything in', wide: 'whole subscription' }),
    ...['apply-shop', 'drift-shop-prod'].map((title) => ({ act: 'change', kind: 'azurerm_container_app_job', name: `module.jobs["shop"].${title}`, icon: 'azure_worker_container_app', about: 'Container Apps job', title, parts: [{ name: 'registry', how: 'changed' }, { name: 'template', how: 'changed' }] })),
  ],
  where: { name: 'prod' },
};

const OLDER = { items: SEVERAL.items.map(({ act, kind, name, code }) => ({ act, kind, name, code })) };

const FOR_WORK = {
  where: { name: 'prod', live: true },
  edits: [{ title: 'infra/cache.tf', says: 'the size of the sign-in cache, and its private path' }, { title: 'infra/web.tf', says: 'how many copies run, and the keys they may read' }],
  items: [
    { act: 'remove', kind: 'azurerm_storage_account', name: 'exports_old', title: 'shopexportsold', icon: 'azure_storage_accounts', about: 'Storage account' },
    { act: 'replace', kind: 'azurerm_redis_cache', name: 'sessions', title: 'shop-sessions', icon: 'azure_cache_redis', about: 'Redis cache', parts: [{ name: 'sku_name', title: 'size', how: 'replaces', was: 'Basic', now: 'Premium' }] },
    { act: 'add', kind: 'azurerm_role_assignment', name: 'web_reads_keys', access: { who: { title: 'shop-web', icon: 'azure_app_services', about: 'App service' }, can: 'read the secrets in', on: { title: 'shop-keys', icon: 'azure_key_vaults', about: 'Key vault' }, role: 'Key Vault Secrets User' } },
    { act: 'change', kind: 'azurerm_linux_web_app', name: 'web', title: 'shop-web', icon: 'azure_app_services', about: 'App service', parts: [{ name: 'worker_count', title: 'copies kept running', was: '1', now: '3' }] },
    { act: 'add', kind: 'azurerm_private_endpoint', name: 'sessions', title: 'shop-sessions-link', icon: 'azure_private_link', about: 'Private endpoint' },
    { act: 'add', kind: 'azurerm_private_dns_a_record', name: 'sessions', title: 'shop-sessions.internal', icon: 'dns', about: 'Private DNS record' },
  ],
};

const ACTIONS = [
  { id: 'approve_in_inbox', title: 'Approve', description: 'Approve it as yourself', approval: false, inputs: {} },
  { id: 'decline_in_inbox', title: 'Decline', description: '', approval: false, inputs: {} },
];

function row(n: number, title: string, planned: unknown, planLines: number, min: number, about?: About) {
  return {
    key: `orrery/run/r${n}`,
    title,
    fields: { source: 'orrery', kind: 'action run', decision: 'pending', reason: title, reason_parts: parts(planned, planLines, about), url: `${WEB}/actions/runs/r${n}`, requested_by: 'cy@example.com', requested_at: ago(min) },
    requester: 'cy@example.com',
    updatedAt: ago(min),
    actions: ACTIONS,
  };
}

const ROWS = [
  row(101, 'Apply shop infrastructure on acme/shop-infra', ONE, 23, 1),
  row(102, 'Apply shop infrastructure on acme/shop-infra', SEVERAL, 54, 2),
  row(103, 'Apply shop infrastructure on acme/shop-infra', LONG, 407, 120),
  row(104, 'Apply shop infrastructure on acme/shop-infra', OLDER, 54, 600),
];

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

/** Files the work one apply is for: a part of a bigger one, with the record that decided it. The apply waits once its work has a key. */
export async function seedApprovals(call: Call, ada: { readonly headers: Record<string, string>; readonly email: string }, space: string): Promise<void> {
  await call(ada.headers, 'POST', `/workspaces/${space}/documents`, { name: 'Shop work kind', yaml: 'title: Shop work\nkind: { prefix: SHOP, name: Shop work, base: work-item, parts: [SHOP] }\nviews: []\n' });
  await call(ada.headers, 'POST', `/workspaces/${space}/registries`, { prefix: 'SHD', name: 'Shop decisions' });
  const file = async (title: string, more: Record<string, unknown> = {}): Promise<string> => ((await call(ada.headers, 'PUT', '/items', { kind: 'SHOP', title, owner: ada.email, ...more })) as { key: string }).key;
  const sale = await file('The shop holds up on a sale day', { body: 'The spring sale brings the most shoppers of the year. The shop must stay up, and keep them signed in, all day.' });
  const work = await file('Shoppers stay signed in on busy days', { parent: sale, body: 'On busy days in November, the sign-in cache filled up, and shoppers were signed out while they were buying. Sign-ins get a cache of their own, one that can grow, before the spring sale.' });
  const { decision } = (await call(ada.headers, 'POST', '/registries/SHD/decisions', { title: 'Sign-ins live in a cache of their own', status: 'accepted', context: 'A full cache signed shoppers out.', decision: 'Sign-ins are kept in a cache of their own.', category: 2, consequences: '### Benefits\n\nA busy day signs nobody out.\n\n### Costs\n\nOne more cache to look after.', alternatives: [{ option: 'A bigger shared cache', rejected: 'It fills up again.' }], deciders: [ada.email], decidedOn: '2026-12-06', updatedOn: '2026-12-06' })) as { decision: { ref: string } };
  await call(ada.headers, 'POST', `/items/${work}/links`, { rel: 'decision', target: decision.ref });
  await call(ada.headers, 'POST', `/items/${work}/move`, { to: 'doing' });
  ROWS.unshift(row(100, 'Apply infrastructure on shop', FOR_WORK, 88, 6, { why: 'Give sign-ins a cache that can grow before the spring sale', asker: `claude, for ${ada.email}`, work }));
}

/** The catalog's answer to what waits on a person; anything else goes on to `next`. */
export function approvalsEndpoint(next: typeof fetch): typeof fetch {
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url);
      if (url.origin !== CATALOG || url.pathname !== '/v1/mine/approvals') return next(input, init);
      return Response.json({ blueprint: 'approval', waiting: ROWS.length, rows: ROWS });
    },
    { preconnect: () => undefined },
  );
}
