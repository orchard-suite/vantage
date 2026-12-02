## Nodes

A node is a box. Children make a boundary around their parent.

```yaml
nodes:
  - name: Shoppers           # human label, two or three words, title case
    type: users              # built-in type: sets icon, color, shape, role
  - id: azure                # optional; default is the slug of name (shop-api)
    name: Azure
    type: cloud
    subtitle: sub-shop-prod  # the machine name or technology, under the name
    children:
      - name: Orders API
        type: api
        subtitle: ASP.NET 10
        description: Owns orders. Shown on hover and in the side panel.
        icon: azure/app-service   # override the type's icon with pack/name
        tags: [tier-1]
```

Rules that make the picture good:

- Group by logical meaning, not by resource type. Show the seams: cloud,
  subscription, resource group, cluster, namespace, tier, team.
- Flat is unreadable. Three levels of nesting is normal. The engine lays out
  each container on its own, so nesting is free.
- `name` is for a human. The full machine name goes in `subtitle`.
- Use the right type. The icon is the type signal.
- `count: 3` draws a multiplicity badge instead of three boxes.
- `style: { frame: dashed }` marks a logical grouping that is not a real
  container; `frame: none` draws only the title and the children, for an
  outline or a loose group. `style: { emphasis: high }` thickens the border.

### What a box can say

A box is not only a name. It can carry the facts a reader would otherwise
have to look up, and that is what makes a view worth keeping open.

```yaml
  - name: Production
    type: subscription
    facts: ["Cost center: 3301", "Criticality: Medium", "Address space: 10.50.120.0/21"]
    note: Billing approval sits with the platform lead.   # a sticky beside the box, in every view
    children:
      - name: Budget
        type: note
        value: $3,000          # one big figure; the name becomes its caption
        subtitle: per month
      - name: Audit Logs
        type: storage
        bullets: [Append only, Seven year retention, No PII]
      - name: Key Vault
        type: secret
        size: icon             # a big icon with a caption and no box: the inventory look
```

- `terms` names the glossary terms the box is about (`terms: [cost-plus]`);
  a hub lists them in its panel, each linked to its nearest definition
  (see Glossary).
- `facts` are `Label: value` lines inside the box. Use them for ids, cost
  centers, address ranges, SKUs, owners, dates.
- `value` is one big figure. A box with a value is a card: price, count,
  quota, a hostname.
- `bullets` are short lines. Three to five, never a paragraph.
- `size` sets the presentation: `compact` for inventories of many peers,
  `large` for the hero of a view, `icon` for an icon with a caption and no
  box.
- `note` pins a sticky beside the box wherever it appears.

Shapes come from the type; `shape:` overrides: box, rounded, pill, cylinder,
queue, hexagon, document, cloud, person, ellipse, circle, diamond,
parallelogram, triangle. Two content types draw no box: `type: text` is
free text on the canvas (long names wrap), `type: image` with
`image: logo.svg` (a path relative to the document, or a URL) and
`imageWidth` and `imageHeight` is a picture with the name as caption.

Built-in types: actor, users, system, service, app, web, mobile, desktop, cli,
api, gateway, loadbalancer, cdn, dns, firewall, tunnel, function, job, worker,
agent, model, database, cache, storage, queue, topic, search, secret, identity,
monitoring, config, registry, repo, pipeline, gitops, cloud, subscription,
resourcegroup, region, zone, network, subnet, cluster, namespace, pod, vm,
host, device, container, package, component, class, interface, file, socket,
external, group, note.

Local types extend built-ins, profile types, and qualified profile types:

```yaml
types:
  Edge: { extends: azure.frontdoor, color: violet }
```

Profiles add whole vocabularies. `profiles: [bpmn]` brings pool, lane,
task, usertask, servicetask, subprocess, gateway, exclusive, parallel,
event, startevent, endevent, timerevent, messageevent, dataobject,
datastore. `profiles: [uml]` brings class (facts are attributes, bullets
are operations), abstract, interface, enum, package, state, initial, final,
choice, actor, usecase, component, node, artifact. Local types may extend
profile types. A profile is a YAML file in the engine, not code.

### Infrastructure: vendor icons

An infrastructure diagram shows the real service icons. Three profiles carry
them:

- `azure`: managementgroup, tenant, policy, entraid, appregistration,
  enterpriseapp, managedidentity, entragroup, keyvault, appservice,
  appserviceplan, functionapp, staticwebapp, containerapp, containerappenv,
  containerinstance, aks, acr, virtualmachine, vmss, disk, logicapp, batch,
  storageaccount, blob, fileshare, sqlserver, sqldatabase, sqlmi, cosmosdb,
  postgres, mysql, redis, servicebus, eventgrid, eventhub, datafactory,
  databricks, synapse, aisearch, openai, appconfig, vnet, nsg,
  privateendpoint, privatelink, dnszone, publicip, natgateway, bastion,
  vpngateway, expressroute, virtualwan, appgateway, frontdoor, waf, apim,
  nic, routetable, loganalytics, appinsights, grafana, backupvault,
  recoveryvault, defender, sentinel, costbudget, automation, devops,
  signalr.
- `aws`: organization, account, iam, identitycenter, cognito, kms,
  secretsmanager, ec2, autoscaling, lambda, ecs, fargate, eks, ecr,
  apprunner, beanstalk, batch, stepfunctions, s3, efs, ebs, rds, aurora,
  dynamodb, documentdb, redshift, elasticache, sqs, sns, eventbridge,
  kinesis, msk, opensearch, glue, athena, bedrock, sagemaker, vpc,
  publicsubnet, privatesubnet, apigateway, elb, cloudfront, route53, waf,
  networkfirewall, transitgateway, directconnect, privatelink,
  globalaccelerator, cloudwatch, cloudtrail, xray, systemsmanager,
  cloudformation, codepipeline, backup, guardduty, securityhub.
- `k8s`: deployment, statefulset, daemonset, replicaset, cronjob, svc (a
  Kubernetes Service), ingress, configmap, pvc, pv, storageclass,
  serviceaccount, role, clusterrole, rolebinding, hpa, networkpolicy, crd,
  node.

Two ways to use them:

- A diagram of one cloud lists it: `profiles: [azure]`. Its types are then
  plain names (`type: keyvault`), and the generic types take that cloud's
  look too: `secret` draws a key vault, `database` an Azure SQL database,
  `subscription` and `resourcegroup` their Azure icons. A box that is not
  that cloud's service (an in-cluster secret operator, a GitHub repo) keeps
  its generic look with an explicit `icon: generic/key`.
- A diagram that mixes vendors lists no vendor profile and names each type
  with its profile: `type: azure.keyvault`, `type: aws.cloudfront`,
  `type: k8s.namespace`. Everything else stays generic.

Any node or type can still set `icon:` directly. Packs: `generic/*`
(Lucide), `azure/*` (Microsoft architecture icons), `aws/*`, `k8s/*`,
`brand/*` (logos: github, cloudflare, grafana, proxmox, and more). Ask the
icon search when unsure; validation warns about an icon no pack has.

A node bound to a source (`bind:`) with no `type` and no `icon` draws the
icon its source type matches, so an Azure resource or a Kubernetes object
shows its own icon without one written down.

### Your own icons and pictures

A logo, a product mark, or any picture the packs do not have is a file
beside the document, named under `icons:` with a pack name of your own:

```yaml
icons:
  acme/logo: assets/acme-logo.svg   # SVG, PNG, JPG, GIF, or WebP; a path relative to the document, or a URL
  acme/edge: assets/edge.png
nodes:
  - { name: Acme Portal, icon: acme/logo }
  - { name: Edge Box, icon: acme/edge, size: icon }   # the picture with a caption and no box
```

The id works everywhere an icon does: on a node, on a local type, with
`size: icon`. A workspace in the hub may also hold an icon pack every
document in it can name (the `vantage_workspace_icons` tool, through
`vantage_tool`); a document's own `icons:` win over the workspace's, and
both over the shipped packs. On a machine with a disk, put an icon by its
`file` path; with no disk, send its bytes as `data`.

In the hub, the files a document names travel with it. In a working copy
they are files in the document's folder, and `vantage_sync` sends a new one.
With no disk, pass them to `vantage_write` as `assets`. The document's
outline lists the files attached. A write without `assets` keeps the files
already attached; a file the YAML stops naming is dropped.
