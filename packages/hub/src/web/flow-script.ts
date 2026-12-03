/**
 * The flow editor's one script (VAN-3062). It holds the path as the page
 * gave it, draws a row per stage, asks the hub to draw the picture again as
 * the path changes, and saves through the flow API, which writes the kind's
 * document. A stage keeps its id once it has one, so items in it stay put;
 * a new stage takes one from its name. Each row has an empty slot for what
 * a later record attaches to a move.
 */
export const FLOW_SCRIPT = `
(() => {
  const csrf = document.querySelector('meta[name=csrf]')?.content ?? '';
  const post = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify(body) });
  const show = (el, text) => { if (!el) return; el.textContent = text || ''; el.hidden = !text; };

  const form = document.querySelector('form.fl-new');
  if (form) {
    const gated = form.querySelector('[data-gated]');
    const sync = () => { gated.hidden = form.querySelector('[name=template]:checked')?.value !== 'gated'; };
    form.addEventListener('change', sync); sync();
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(form);
      const res = await post(form.dataset.api, { name: f.get('name'), prefix: String(f.get('prefix')).toUpperCase(), template: f.get('template'), approvers: String(f.get('approvers') || '').split(',').map((x) => x.trim()).filter(Boolean) });
      const j = await res.json().catch(() => ({}));
      if (res.ok) return location.assign('/w/' + encodeURIComponent(form.dataset.ws) + '/flow/' + encodeURIComponent(j.prefix));
      show(form.querySelector('.work-error'), j.details?.say || j.message || j.error || 'That did not save; try again.');
    });
  }

  const raw = document.getElementById('fl-data');
  if (!raw) return;
  const data = JSON.parse(raw.textContent);
  const list = document.getElementById('fl-stages');
  const problems = document.querySelector('.fl-problems');
  const err = document.querySelector('.fl-edit .work-error');
  const clone = (x) => JSON.parse(JSON.stringify(x));
  let stages = clone(data.spec ? data.spec.stages : []);
  const slug = (t) => (t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+|-+$/g, '') || 'stage');
  const ids = () => {
    const taken = new Set(['planned', 'building', 'delivery', 'dropped']);
    for (const s of stages) if (!s.fresh) taken.add(s.id);
    for (const s of stages) if (s.fresh) { let id = slug(s.text); for (let n = 2; taken.has(id); n++) id = slug(s.text) + '-' + n; s.id = id; taken.add(id); }
  };
  const evidenceStage = () => ({ fresh: true, id: '', text: 'Deployed', entry: { by: 'evidence', evidence: [{ deployment: '' }] } });
  const el = (tag, attrs, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) { if (k === 'on') for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn); else if (v !== false && v !== undefined) n.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat()) n.append(c); return n; };
  const KINDS = { branch: 'A branch', release: 'A release tag', deployment: 'Deployed to' };
  const evRow = (s, e, i) => {
    const kind = Object.keys(KINDS).find((k) => e[k] !== undefined) || 'deployment';
    const pick = el('select', { 'aria-label': 'Kind of evidence', on: { change: (ev) => { const v = e[kind]; delete e[kind]; e[ev.target.value] = v; render(); } } }, ...Object.entries(KINDS).map(([k, t]) => el('option', { value: k, selected: k === kind }, t)));
    const value = el('input', { class: 'field', value: e[kind] || '', placeholder: kind === 'deployment' ? 'production' : kind === 'release' ? 'v*' : 'main or release/*', list: kind === 'deployment' ? 'fl-envs' : false, 'aria-label': KINDS[kind], on: { input: (ev) => { e[kind] = ev.target.value; changed(); } } });
    const only = el('label', {}, el('input', { type: 'checkbox', checked: !!e.undeployed, disabled: kind === 'deployment', on: { change: (ev) => { if (ev.target.checked) e.undeployed = true; else delete e.undeployed; changed(); } } }), 'only where nothing deploys');
    const rm = el('button', { class: 'btn ghost sm', type: 'button', 'aria-label': 'Remove this evidence', on: { click: () => { s.entry.evidence.splice(i, 1); render(); } } }, 'Remove');
    return el('div', { class: 'fl-ev' }, pick, value, only, rm);
  };
  const gateOpts = (s) => {
    const g = s.entry;
    return el('div', { class: 'fl-gate-opts' },
      el('span', { class: 'caps' }, 'Role'), el('input', { class: 'field', value: g.role, list: 'fl-roles', 'aria-label': 'The role that approves: a name of your own, or author, owner, or holder', on: { input: (ev) => { g.role = ev.target.value; changed(); }, change: () => render() } }),
      el('span', { class: 'caps' }, 'Who holds it'), el('input', { class: 'field', value: g.approvers.join(', '), placeholder: ['author', 'owner', 'holder'].includes(g.role) ? 'named by the role: ' + ({ author: 'anyone who writes the workspace', owner: "the item's owner", holder: 'whoever holds the item' })[g.role] : 'ada@example.com, team:qa', disabled: ['author', 'owner', 'holder'].includes(g.role), 'aria-label': 'Who approves', on: { input: (ev) => { g.approvers = ev.target.value.split(',').map((x) => x.trim()).filter(Boolean); changed(); } } }),
      el('span', {}), el('label', {}, el('input', { type: 'checkbox', checked: g.selfApprove, on: { change: (ev) => { g.selfApprove = ev.target.checked; changed(); } } }), 'The person who submitted the work may approve it'),
      el('span', {}), el('label', {}, el('input', { type: 'checkbox', checked: g.sendBack, on: { change: (ev) => { g.sendBack = ev.target.checked; changed(); } } }), 'An approver may send it back to Building with a note'));
  };
  const row = (s, i) => {
    const gate = s.entry.by === 'approval';
    const name = el('input', { class: 'field', value: s.text, 'aria-label': 'Stage name', on: { input: (ev) => { s.text = ev.target.value; changed(); } } });
    const by = el('select', { 'aria-label': 'What puts an item here', on: { change: (ev) => { s.entry = ev.target.value === 'approval' ? { by: 'approval', role: 'approver', approvers: [], selfApprove: false, sendBack: true } : { by: 'evidence', evidence: [{ deployment: '' }] }; render(); } } }, el('option', { value: 'evidence', selected: !gate }, 'Reached by evidence'), el('option', { value: 'approval', selected: gate }, 'Reached by an approval'));
    const body = gate ? gateOpts(s) : el('div', {}, ...s.entry.evidence.map((e, k) => evRow(s, e, k)), el('button', { class: 'btn ghost sm', type: 'button', on: { click: () => { s.entry.evidence.push({ branch: '' }); render(); } } }, 'Or other evidence'));
    const move = (d) => () => { const j = i + d; if (j < 0 || j >= stages.length) return; [stages[i], stages[j]] = [stages[j], stages[i]]; render(); };
    const acts = el('div', { class: 'fl-row-acts' }, el('button', { class: 'btn ghost sm', type: 'button', disabled: i === 0, on: { click: move(-1) } }, 'Earlier'), el('button', { class: 'btn ghost sm', type: 'button', disabled: i === stages.length - 1, on: { click: move(1) } }, 'Later'), el('button', { class: 'btn ghost sm', type: 'button', disabled: stages.length === 1, on: { click: () => { stages.splice(i, 1); render(); } } }, 'Take out the stage'));
    return el('li', { class: 'fl-stage-row' + (gate ? ' gate' : ''), 'data-stage': s.id }, el('div', {}, name, by), body, acts, el('div', { class: 'fl-row-extra', 'data-moves-into': s.id }));
  };
  const payload = () => { ids(); return stages.map(({ fresh, ...s }) => s); };
  let timer;
  const changed = () => { clearTimeout(timer); timer = setTimeout(async () => {
    const res = await post('/api/v1/kinds/' + encodeURIComponent(data.prefix) + '/flow/preview', { stages: payload() });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return show(problems, j.details?.say || j.message || j.error || 'The path cannot be drawn yet.');
    document.getElementById('fl-picture').innerHTML = j.svg;
    show(problems, (j.problems || []).join(' '));
  }, 250); };
  const render = () => { list.replaceChildren(...stages.map(row)); changed(); };
  for (const b of document.querySelectorAll('[data-template]')) b.addEventListener('click', () => { if (stages.length && !confirm('Replace the stages here with the ' + b.dataset.template + ' template? Nothing changes until you save.')) return; stages = clone(data.templates[b.dataset.template].stages).map((s) => ({ ...s, fresh: !data.spec?.stages.some((x) => x.id === s.id) })); render(); });
  document.querySelector('[data-add=gate]')?.addEventListener('click', () => { const at = Math.max(0, stages.length - 1); stages.splice(at, 0, { fresh: true, id: '', text: 'In test', entry: { by: 'evidence', evidence: [{ deployment: 'test' }] } }, { fresh: true, id: '', text: 'Validated', entry: { by: 'approval', role: 'approver', approvers: [], selfApprove: false, sendBack: true } }); render(); });
  document.querySelector('[data-add=stage]')?.addEventListener('click', () => { stages.splice(Math.max(0, stages.length - 1), 0, evidenceStage()); render(); });
  document.querySelector('[data-save]')?.addEventListener('click', async () => {
    show(err, '');
    const res = await post('/api/v1/kinds/' + encodeURIComponent(data.prefix) + '/flow', { stages: payload(), expectedVersion: data.version });
    if (res.ok) return location.reload();
    const j = await res.json().catch(() => ({}));
    show(err, j.details?.say || j.message || j.error || 'That did not save; try again.');
  });
  if (stages.length) list.replaceChildren(...stages.map(row));
})();
`;
