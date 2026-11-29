/**
 * How a kind's work flows, on one page (VAN-3062): the path drawn first,
 * then each stage as the sentence the hub enforces, then, for the
 * workspace's authors, the editor that writes the kind's own document. A
 * new kind starts from a template on its own page. The picture is drawn on
 * the server from the same states and moves the gate reads.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { KindRow } from '../tracking/kinds.ts';
import type { LifecycleMove, LifecycleState } from '@vantage/model';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { chipsFor, gateText, railSvg, RAIL_CSS } from '../flow/svg.ts';
import { templateSpec, type FlowSpec } from '../flow/shape.ts';

export interface FlowPageModel {
  readonly kind: KindRow;
  readonly author: boolean;
  /** The path as the editor holds it, when the lifecycle is one it writes. */
  readonly spec?: FlowSpec | undefined;
  /** The shipped path the kind follows while it names no lifecycle of its own. */
  readonly follows?: string | undefined;
  readonly counts: Readonly<Record<string, number>>;
  /** Environments the hub knows: from the catalog's deployments, and those kinds name. */
  readonly environments: readonly string[];
  readonly workspaceSelf: boolean;
  /** The kind document's head version, which a save starts from. */
  readonly version?: string | undefined;
  /** The kind's document, to read or edit its YAML. */
  readonly documentUrl?: string | undefined;
}

const flowHref = (ws: string, prefix: string): string => `/w/${encodeURIComponent(ws)}/flow/${encodeURIComponent(prefix)}`;
export { flowHref };

const join = (xs: readonly string[]): string => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);

/** Each stage after the first as the rule the hub keeps, in words. */
export function stageSentences(states: readonly LifecycleState[], moves: readonly LifecycleMove[], roles: Readonly<Record<string, readonly string[]>>, workspaceSelf: boolean): string[] {
  const path = states.filter((s) => s.class !== 'parked');
  const out: string[] = [];
  path.forEach((s, i) => {
    if (i === 0) return;
    const into = moves.filter((m) => m.to === s.id && path.findIndex((x) => x.id === m.from) < i && path.findIndex((x) => x.id === m.from) >= 0);
    const gate = into.find((m) => m.approval);
    if (gate) {
      const g = gateText(gate, roles, workspaceSelf);
      out.push(`<b>${escapeHtml(s.text)}</b> when ${escapeHtml(g.who)} approves it; the person who submitted it ${g.self === 'never their own' ? 'never approves it' : 'may approve it'}.`);
    } else {
      const chips = chipsFor(s, into).map((c) => c.text);
      out.push(`<b>${escapeHtml(s.text)}</b> when ${escapeHtml(join(chips) || 'someone moves it')}${s.evidence?.length ? ' carries every commit that names it' : ''}.`);
    }
    for (const back of moves.filter((m) => m.from === s.id && path.findIndex((x) => x.id === m.to) < i && m.approval)) out.push(`From <b>${escapeHtml(s.text)}</b>, ${escapeHtml((back.who ?? []).join(' or '))} may send it back to <b>${escapeHtml(path.find((x) => x.id === back.to)?.text ?? back.to)}</b> with a note; new evidence that carries the rework moves it on again.`);
  });
  return out;
}

/** The five-second answer: what ships the work, and who approves on the way. */
export function flowSummary(states: readonly LifecycleState[], moves: readonly LifecycleMove[], roles: Readonly<Record<string, readonly string[]>>): string {
  const done = states.find((s) => s.class === 'done');
  const gates = moves.filter((m) => m.approval && states.findIndex((s) => s.id === m.to) > states.findIndex((s) => s.id === m.from));
  const who = gates.map((g) => `${(g.who ?? []).join(' or ')} approves it at the ${states.find((s) => s.id === g.from)?.text ?? g.from} stage`);
  if (!done?.evidence?.length) return `This kind draws no delivery path: people's moves${moves.some((m) => (m.who ?? []).includes('proof')) ? ' and its proof' : ''} carry an item to ${escapeHtml(done?.text ?? 'done')}.`;
  const ships = chipsFor(done, []).map((c) => c.text);
  return `Work is ${escapeHtml(done.text.toLowerCase())} when ${escapeHtml(join(ships))} carries every commit${who.length ? `, after ${escapeHtml(join(who))}` : ''}.${Object.entries(roles).some(([, v]) => !v.length) && gates.length ? ' <span class="pill bad">A gate has nobody to approve it</span>' : ''}`;
}

export function flowBody(ws: AccessibleWorkspace, wsName: string, m: FlowPageModel): string {
  const k = m.kind;
  const def = k.definition;
  const crumbs = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a>${ico('right', 12)}<a href="/w/${encodeURIComponent(ws.slug)}">${escapeHtml(wsName)}</a>${ico('right', 12)}<a href="/w/${encodeURIComponent(ws.slug)}?tab=work&amp;kind=${encodeURIComponent(k.prefix)}">${escapeHtml(k.prefix)} work</a>${ico('right', 12)}<span aria-current="page">How it flows</span></nav>`;
  const origin = m.follows ? `Follows the hub's <b>${escapeHtml(m.follows.replace('delivery-', ''))}</b> path; a change gives ${escapeHtml(k.prefix)} a path of its own in its document, on the same base.` : def.drawnIn.shipped ? `Follows the hub's ${escapeHtml(def.drawnIn.shipped.replace('-', ' '))} lifecycle.` : `Drawn from ${m.documentUrl ? `<a class="link" href="${escapeHtml(m.documentUrl)}">its own document</a>` : 'its own document'}.`;
  const self = m.workspaceSelf ? 'This workspace lets a person approve their own submission at every gate.' : 'In this workspace, nobody approves their own submission unless a gate allows it.';
  const head = `<header class="dec-head">${crumbs}<span class="ref">${escapeHtml(k.prefix)}</span><h1>How ${escapeHtml(k.name)} flows</h1><p class="fl-summary">${flowSummary(def.states, def.moves, def.roles)}</p><div class="ws-meta"><span>${origin}</span><span>${escapeHtml(self)}</span></div></header>`;
  const picture = `<section aria-label="The path"><div class="fl-scroll" id="fl-picture">${railSvg({ states: def.states, moves: def.moves, roles: def.roles, counts: m.counts, workspaceSelf: m.workspaceSelf })}</div></section>`;
  const rules = `<section aria-labelledby="fl-rules"><h2 id="fl-rules">Stage by stage</h2><ol class="fl-rules">${stageSentences(def.states, def.moves, def.roles, m.workspaceSelf).map((s) => `<li>${s}</li>`).join('')}</ol><p class="none">The hub refuses any move this picture does not draw, and moves an item through evidence stages on its own. Pipelines never call it.</p></section>`;
  return `<div class="fl-page">${head}${picture}${rules}${m.author ? editor(m) : ''}</div>`;
}

function editor(m: FlowPageModel): string {
  const k = m.kind;
  const data = { prefix: k.prefix, version: m.version ?? null, spec: m.spec ?? null, templates: { expedited: templateSpec('expedited'), gated: templateSpec('gated') }, environments: m.environments };
  const intro = m.spec ? 'Change what puts an item in each stage, add or take out a test gate, and say who approves. The picture above redraws as you go; nothing changes until you save.' : 'This kind\'s lifecycle is not a delivery path, so it is edited in its document. Start a delivery path from a template to replace it.';
  const roles = `<datalist id="fl-roles"><option value="approver"><option value="author" label="anyone who writes the workspace"><option value="owner" label="the item's owner"></datalist>`;
  const envs = `${roles}<datalist id="fl-envs">${m.environments.map((e) => `<option value="${escapeHtml(e)}">`).join('')}</datalist>`;
  return `<section class="fl-edit" aria-labelledby="fl-edit-h"><h2 id="fl-edit-h">Change how it flows</h2><p>${escapeHtml(intro)}${m.documentUrl ? ` <a class="link" href="${escapeHtml(m.documentUrl)}">Open its document</a>.` : ''}</p>
<div class="fl-templates" role="group" aria-label="Start from a template"><span class="caps">Start from</span><button class="btn sm" type="button" data-template="expedited">Expedited: ships on a production deployment</button><button class="btn sm" type="button" data-template="gated">Gated: tested, approved, then shipped</button></div>
<div class="fl-fixed"><span class="pill">Planned</span>${ico('right', 12)}<span class="pill">Building</span><span class="none">its commits land</span>${ico('right', 12)}<span class="pill">In delivery</span><span class="none">a person reports it done, or a commit closes it</span></div>
<ol class="fl-stages" id="fl-stages"></ol>
<div class="fl-adds"><button class="btn sm" type="button" data-add="gate">${ico('plus', 14)} Add a test gate</button><button class="btn sm" type="button" data-add="stage">${ico('plus', 14)} Add a stage reached by evidence</button></div>
<p class="fl-problems" role="status" hidden></p><p class="work-error" role="alert" hidden></p>
<div class="fl-save"><button class="btn primary" type="button" data-save>Save ${escapeHtml(k.prefix)}'s flow</button><span class="none">Saves a new version of the kind's document. Items keep their state; the hub refuses a path that drops a state an item is in.</span></div>
${envs}<script type="application/json" id="fl-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script></section>`;
}

/** A new kind of work from a template. */
export function newKindBody(ws: AccessibleWorkspace, wsName: string): string {
  const crumbs = `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a>${ico('right', 12)}<a href="/w/${encodeURIComponent(ws.slug)}">${escapeHtml(wsName)}</a>${ico('right', 12)}<span aria-current="page">New kind of work</span></nav>`;
  const option = (id: string, title: string, text: string, on: boolean): string => `<label class="fl-pick"><input type="radio" name="template" value="${id}"${on ? ' checked' : ''}><span><b>${title}</b><span>${text}</span></span></label>`;
  return `<div class="fl-page"><header class="dec-head">${crumbs}<h1>A new kind of work</h1><p class="fl-summary">Pick how its work reaches people. You can change any stage after it is made.</p></header>
<form class="fl-new" data-api="/api/v1/workspaces/${encodeURIComponent(ws.slug)}/kinds" data-ws="${escapeHtml(ws.slug)}">
<div class="fl-picks" role="radiogroup" aria-label="Template">${option('expedited', 'Expedited', 'Building, in delivery, shipped. Ships when a production deployment carries its commits, or for a library, its release tag.', true)}${option('gated', 'Gated', 'Building, in delivery, in test, validated by an approver, shipped on a release branch or a production deployment.', false)}</div>
<label class="fl-field"><span class="caps">Name</span><input class="field" name="name" maxlength="80" required placeholder="Shop roadmap"></label>
<label class="fl-field"><span class="caps">Key prefix</span><input class="field" name="prefix" maxlength="12" required pattern="[A-Z][A-Z0-9]{1,11}" placeholder="SHOP"></label>
<label class="fl-field" data-gated hidden><span class="caps">Who approves in test</span><input class="field" name="approvers" placeholder="ada@example.com, team:qa"></label>
<p class="work-error" role="alert" hidden></p><button class="btn primary">Make the kind</button></form></div>`;
}

export const FLOW_CSS = `${RAIL_CSS}
.fl-page{display:flex;flex-direction:column;gap:20px;max-width:1240px}
.fl-summary{font-size:var(--fs-l);margin:6px 0 0;max-width:820px}
.fl-rules{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px;max-width:820px}
.fl-edit{border:1px solid var(--line);border-radius:var(--r-l);background:var(--panel);padding:4px 20px 18px;display:flex;flex-direction:column;gap:12px}
.fl-templates,.fl-adds,.fl-fixed,.fl-save{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.fl-stages{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:10px}
.fl-stage-row{border:1px solid var(--line);border-radius:var(--r-m);background:var(--bg);padding:12px;display:grid;grid-template-columns:minmax(160px,220px) 1fr auto;gap:12px;align-items:start}
.fl-stage-row.gate{border-color:var(--warn-line);background:var(--warn-bg)}
.fl-stage-row .field{height:32px;width:100%}
.fl-ev{display:grid;grid-template-columns:130px minmax(140px,1fr) auto auto;gap:6px;align-items:center;margin-bottom:6px}
.fl-ev label,.fl-gate-opts label{display:flex;gap:6px;align-items:center;font-size:var(--fs-s)}
.fl-gate-opts{display:grid;grid-template-columns:140px 1fr;gap:6px 10px;align-items:center}
.fl-row-acts{display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end}
.fl-row-extra:empty{display:none}
.fl-problems{margin:0;color:var(--warn-ink)}
.fl-edit .work-error{color:var(--bad-ink);background:var(--bad-bg);border:1px solid var(--bad-line);border-radius:var(--r-m);padding:8px 12px}
.fl-new{display:flex;flex-direction:column;gap:12px;max-width:640px}
.fl-picks{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px}
.fl-pick{display:flex;gap:10px;border:1px solid var(--line);border-radius:var(--r-m);padding:12px;background:var(--panel);cursor:pointer}
.fl-pick span span{display:block;color:var(--muted);font-size:var(--fs-s)}
.fl-field{display:flex;flex-direction:column;gap:4px}
@media (max-width:760px){.fl-stage-row{grid-template-columns:1fr}.fl-ev{grid-template-columns:1fr 1fr}.fl-gate-opts{grid-template-columns:1fr}.fl-row-acts{justify-content:flex-start}}
`;
