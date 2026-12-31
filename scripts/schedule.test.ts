/** The jobs a machine keeps for Vantage: the evals ask each hour whether a run of main is due (VAN-5061), and the guide's pictures are taken once a day. */
import { describe, expect, test } from 'bun:test';
import { EVAL_JOB } from './eval-schedule.ts';
import { PICTURE_JOB } from './picture-schedule.ts';
import { plist } from './schedule.ts';

describe('a schedule', () => {
  const text = plist({ ...EVAL_JOB, home: '/home/x/.cache/vantage/eval-run' }, '/src/a & b', '/opt/bun', '/opt/bin:/usr/bin');

  test('asks for a run of main from the checkout, each hour, and takes the pictures once a day', () => {
    expect(text).toContain(`<key>Label</key><string>${EVAL_JOB.label}</string>`);
    expect(text).toContain('<array><string>/opt/bun</string><string>/src/a &amp; b/scripts/eval-run.ts</string><string>--main</string></array>');
    expect(text).toContain('<key>WorkingDirectory</key><string>/src/a &amp; b</string>');
    expect(text).toContain('<key>StartInterval</key><integer>3600</integer>');
    expect(plist(PICTURE_JOB, '/src', '/opt/bun', '/usr/bin')).toContain('<key>StartCalendarInterval</key><dict><key>Hour</key><integer>5</integer>');
  });

  test('lets the run outlive the job, with the tools the installing shell found', () => {
    expect(text).toContain('<key>AbandonProcessGroup</key><true/>');
    expect(text).toContain('<key>PATH</key><string>/opt/bin:/usr/bin</string>');
    expect(text).toContain('<string>/home/x/.cache/vantage/eval-run/logs/schedule.log</string>');
  });
});
