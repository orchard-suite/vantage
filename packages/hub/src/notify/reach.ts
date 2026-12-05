/**
 * Who an organization's notices reach (VAN-6004): every person, or, while
 * it rolls the hub out, only the people an admin names. The list sits in
 * the organization's settings under `notices`, by address; a person is on
 * it by any address of theirs (VAN-3024).
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { peopleByAddress } from '../auth/people.ts';
import { normalAddress } from '../auth/address.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';

const KEY = 'notices';

/** The most people a notice list names. */
export const NOTICE_LIST_MAX = 200;

export const NoticesSettingSchema = z
  .object({
    only: z
      .array(z.string().refine((a) => normalAddress(a) !== undefined, 'an address is name@domain'))
      .max(NOTICE_LIST_MAX)
      .nullable()
      .describe('The people the notices reach, by address; null reaches everyone'),
  })
  .strict();

export type NoticesSetting = z.output<typeof NoticesSettingSchema>;

/** The organization's setting; one that never set it reaches everyone. */
export async function noticesSetting(db: Db, orgId: string): Promise<NoticesSetting> {
  const stored = await orgSetting(db, orgId, KEY);
  const parsed = NoticesSettingSchema.safeParse(stored ?? { only: null });
  return parsed.success ? parsed.data : { only: null };
}

export async function setNoticesSetting(db: Db, orgId: string, setting: NoticesSetting): Promise<void> {
  const only = setting.only === null ? null : [...new Set(setting.only.map((a) => normalAddress(a)!))];
  await setOrgSetting(db, orgId, KEY, { only });
}

/** The people the organization's notices may reach, by user id; undefined when they reach everyone. */
export async function noticeReach(db: Db, orgId: string): Promise<ReadonlySet<string> | undefined> {
  const { only } = await noticesSetting(db, orgId);
  if (only === null) return undefined;
  return new Set((await peopleByAddress(db, orgId, only)).values());
}

/** The people of these addresses who are on the list, as the addresses given; all of them when the list reaches everyone. */
export async function withinReach(db: Db, orgId: string, reach: ReadonlySet<string> | undefined, addresses: readonly string[]): Promise<string[]> {
  if (!reach) return [...addresses];
  const people = await peopleByAddress(db, orgId, addresses);
  return addresses.filter((a) => {
    const id = people.get(normalAddress(a) ?? '');
    return id !== undefined && reach.has(id);
  });
}
