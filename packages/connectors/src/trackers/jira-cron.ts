/**
 * When a Jira rule runs on a time, as the five cron fields the hub reads.
 * Jira keeps a time three ways: a Quartz expression (seconds first, days
 * of the week from 1 for Sunday), a rate, or an RRULE. A time the five
 * fields cannot say answers why.
 */
export type CronOf = { readonly cron: string } | { readonly none: string };

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const cannot = (what: string): CronOf => ({ none: `runs at a time five cron fields cannot say (${what})`.slice(0, 300) });

/** A Quartz expression: its seconds are left out, and its days of the week count from 0. */
function quartz(text: string): CronOf {
  const f = text.trim().toUpperCase().split(/\s+/);
  if (f.length < 6 || f.length > 7 || !/^\d+$/.test(f[0]!) || (f[6] !== undefined && f[6] !== '*') || /[LW#]/.test(`${f[3]} ${f[5]!.replace(/WED/g, '')}`)) return cannot(text);
  const month = MONTHS.reduce((t, m, i) => t.replaceAll(m, String(i + 1)), f[4]!);
  const days = f[5]!.replace(/\d+(?!\d*\/)/g, (d, at: number, all: string) => (all[at - 1] === '/' ? d : String(Number(d) - 1)));
  const week = DAYS.reduce((t, d, i) => t.replaceAll(d, String(i)), days);
  return { cron: [f[1], f[2], f[3], month, week].join(' ').replaceAll('?', '*') };
}

function rate(n: number, seconds: number): CronOf {
  const every = n * seconds;
  if (every >= 60 && every < 3600 && every % 60 === 0 && 3600 % every === 0) return { cron: `*/${every / 60} * * * *` };
  if (every >= 3600 && every < 86_400 && every % 3600 === 0 && 86_400 % every === 0) return { cron: `0 */${every / 3600} * * *` };
  if (every === 86_400) return { cron: '0 0 * * *' };
  if (every === 604_800) return { cron: '0 0 * * 1' };
  return cannot(`every ${n} times ${seconds} seconds`);
}

function rrule(text: string): CronOf {
  const rule = Object.fromEntries((/(?:RRULE:)?(FREQ=[^\s]+)/i.exec(text)?.[1] ?? '').split(';').map((x) => x.toUpperCase().split('=') as [string, string]));
  const start = /DTSTART[^:]*:\d{8}T(\d{2})(\d{2})/i.exec(text);
  const minute = rule['BYMINUTE'] ?? (start ? String(Number(start[2])) : '0');
  const hour = rule['BYHOUR'] ?? (start ? String(Number(start[1])) : '0');
  if ((rule['INTERVAL'] ?? '1') !== '1' || rule['COUNT'] || rule['UNTIL'] || rule['BYSETPOS']) return cannot(text);
  const days = rule['BYDAY']?.split(',').map((d) => DAYS.findIndex((x) => x.startsWith(d)));
  if (days?.includes(-1)) return cannot(text);
  if (rule['FREQ'] === 'DAILY' || (rule['FREQ'] === 'WEEKLY' && days)) return { cron: `${minute} ${hour} * * ${days?.join(',') ?? '*'}` };
  if (rule['FREQ'] === 'MONTHLY' && rule['BYMONTHDAY'] && !rule['BYMONTHDAY'].includes('-') && !days) return { cron: `${minute} ${hour} ${rule['BYMONTHDAY']} * *` };
  return cannot(text);
}

export function cronOf(s: Readonly<Record<string, unknown>>): CronOf {
  const text = (k: string): string => (typeof s[k] === 'string' ? s[k].trim() : '');
  if (s['method'] !== 'FIXED' && text('cronExpression')) return quartz(text('cronExpression'));
  if (text('rRule')) return rrule(text('rRule'));
  if (typeof s['rate'] === 'number' && s['rate'] > 0 && typeof s['rateInterval'] === 'number') return rate(s['rate'], s['rateInterval']);
  return { none: 'runs at a time it does not say' };
}
