/**
 * The order sheet (VAN-5063): one sheet orders an initiative whole, or
 * starts it from the top up to a part in the middle. It lists the parts in
 * the order they run, the agent time they likely take, and what they wait
 * on outside the initiative, and one press opens the order. Initiatives,
 * a drag on Builders, and Timeline's sheet all open it.
 */
import { minutesText, orderPlan, type OrderAsk, type ScheduleData, type ScheduleProgram } from '@vantage/layout/core';
import { h } from '../dom.ts';
import { alertEl } from '../editor/alert.ts';

export interface OrderSheetHost {
  /** Opens the order; answers why when the hub refuses. */
  send(ask: OrderAsk): Promise<string | undefined>;
  close(): void;
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Fills the sheet with the order for `stream`, whole or from its top up to `upTo`; false when the schedule has no such initiative. */
export function fillOrderSheet(sheet: HTMLElement, d: ScheduleData, p: ScheduleProgram, stream: string, upTo: string | undefined, host: OrderSheetHost): boolean {
  const plan = orderPlan(d, p, stream, upTo);
  if (!plan) return false;
  const top = plan.upTo !== undefined;
  const before = plan.parts.length - 1;
  sheet.replaceChildren();
  sheet.classList.add('in-order');
  sheet.setAttribute('aria-label', top ? 'Start from the top' : 'Order this epic');
  const head = h('div', 'rm-sheet-head');
  const shut = h('button', undefined, 'Close');
  shut.type = 'button';
  shut.addEventListener('click', () => host.close());
  head.append(h('span', 'in-eyebrow', top ? 'Start from the top' : 'Order this epic'), shut);
  const name = plan.stream.short ?? plan.stream.title;
  const title = top && before > 0 ? `${plan.upTo!.short ?? plan.upTo!.title} needs ${plural(before, 'part')} before it` : top ? (plan.upTo!.short ?? plan.upTo!.title) : name;
  const says = top
    ? `An order starts at the top of ${name} and stops after ${plan.upTo!.key}. Each part starts when nothing it waits on is open, with a builder of its own.`
    : `An order works its ${plural(plan.parts.length, 'open part')}, each with a builder of its own. A part starts when nothing it waits on is open. You hear when each ships, and when one needs you.`;
  const time = plan.parts.length ? ` Likely ${minutesText(plan.likely)} of agent time, ${minutesText(plan.late)} at the latest.` : '';
  sheet.append(head, h('h2', undefined, title), h('p', 'in-says', says + time));
  const list = h('ol', 'in-seq');
  for (const c of plan.parts) {
    const li = h('li', c.live ? 'live' : undefined);
    const words = h('span', 'in-seq-name', c.short ?? c.title);
    const key = h('span', 'rm-key', c.live ? `${c.key} · at work` : c.key);
    li.append(words, key);
    list.appendChild(li);
  }
  if (plan.parts.length) sheet.appendChild(list);
  if (plan.outside.length) {
    const more = h('p', undefined, `${plan.outside.map((w) => `${w.part} waits on ${w.key}${w.title ? ` (${w.title})` : ''}`).join('; ')}. The builder takes those parts once their waits clear.`);
    sheet.appendChild(alertEl('bad', ['Waits outside this epic.'], { more }));
  }
  if (plan.held.length) sheet.appendChild(h('p', 'in-note', `${plan.held.map((x) => `${x.key} is on ${x.order}`).join('; ')}, and stays there.`));
  const foot = h('div', 'in-foot');
  if (plan.ask) {
    const ask = plan.ask;
    const go = h('button', 'sc-act primary', 'Open the order');
    go.type = 'button';
    const status = h('p', 'in-status');
    status.setAttribute('role', 'status');
    go.addEventListener('click', () => {
      go.disabled = true;
      go.textContent = 'Opening';
      void host.send(ask).then((why) => {
        if (why) {
          go.disabled = false;
          go.textContent = 'Open the order';
          status.textContent = why;
          status.classList.add('bad');
          return;
        }
        go.remove();
        status.textContent = `Order opened. A builder takes ${plan.parts[0]?.key ?? stream} first when it picks the order up.`;
      });
    });
    foot.append(go, status);
  } else if (plan.why) foot.appendChild(h('p', 'in-status', plan.why));
  if (plan.stream.url) {
    const a = h('a', 'rm-open', `Open ${plan.stream.key}`);
    a.href = plan.stream.url;
    foot.appendChild(a);
  }
  sheet.appendChild(foot);
  sheet.hidden = false;
  (foot.querySelector<HTMLButtonElement>('button') ?? shut).focus();
  return true;
}

/**
 * The sheet a page's Order opens: every initiative that has open parts and
 * no order yet, by program, in the order the schedule stands them. A pick
 * opens the order sheet for it, so every order starts at the top of a chain.
 */
export function fillOrderPick(sheet: HTMLElement, d: ScheduleData, pick: (program: string, stream: string) => void, close: () => void): void {
  sheet.replaceChildren();
  sheet.classList.add('in-order');
  sheet.setAttribute('aria-label', 'Start an order');
  const head = h('div', 'rm-sheet-head');
  const shut = h('button', undefined, 'Close');
  shut.type = 'button';
  shut.addEventListener('click', close);
  head.append(h('span', 'in-eyebrow', 'Start an order'), shut);
  sheet.append(head, h('h2', undefined, 'What should be done?'), h('p', 'in-says', 'Pick an epic. The next sheet shows its parts in the order they run, before anything starts.'));
  let any = false;
  for (const p of d.programs) {
    const ready = p.streams.filter((s) => s.open > 0 && !s.order);
    if (!ready.length) continue;
    any = true;
    sheet.appendChild(h('p', 'in-eyebrow', p.name));
    const list = h('ul', 'in-pick');
    for (const s of ready) {
      const b = h('button', undefined);
      b.type = 'button';
      b.append(h('span', 'in-seq-name', s.short ?? s.title), h('span', 'rm-key', `${s.key} · ${plural(s.open, 'open part')}`));
      b.addEventListener('click', () => pick(p.id, s.key));
      const li = h('li');
      li.appendChild(b);
      list.appendChild(li);
    }
    sheet.appendChild(list);
  }
  if (!any) sheet.appendChild(h('p', 'in-status', 'Every epic with open parts already has an order, or none has open parts. Shape one on its roadmap first.'));
  sheet.hidden = false;
  (sheet.querySelector<HTMLButtonElement>('.in-pick button') ?? shut).focus();
}
