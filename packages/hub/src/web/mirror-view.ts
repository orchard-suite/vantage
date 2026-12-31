/**
 * What a space's settings say of its tracker mirror (VAN-3076): the line
 * that says why a locked workspace takes no change, and its Source and
 * access: read-only, shown but not usable on a live mirror, the cutover,
 * the workspace a copy sits under, and what of the tracker's setup did not
 * come across. Every switch calls the same API as any client.
 */
import { isWorkspaceOwner, workspaceLock, type AccessibleWorkspace } from '../authz.ts';
import type { MirrorView } from '../workspace-mirror.ts';
import { isWiki, trackerName } from '../tracking/mirrored.ts';

export { trackerName };

/** Why a locked workspace takes no change: a live copy from a tracker (and where new work goes), or read-only. */
export type LockModel = { readonly mirror: { readonly tracker: string; readonly project: string; readonly sister?: { readonly slug: string; readonly name: string } } } | { readonly readOnly: true };

export function lockModel(ws: AccessibleWorkspace, v: MirrorView): LockModel | undefined {
  const lock = workspaceLock(ws);
  if (!lock) return undefined;
  const m = v.mirror;
  return lock === 'mirror' && m ? { mirror: { tracker: trackerName(m.tracker), project: m.project, ...(v.sister ? { sister: v.sister } : {}) } } : { readOnly: true };
}

/** A space's Source and access: shown to everyone, usable by the owner and Platform admins. */
export interface AccessModel {
  readonly api: string;
  readonly readOnly: { readonly on: boolean; readonly why: string; readonly usable: boolean };
  /** The tracker it copies or moved from. */
  readonly source?: {
    readonly tracker: string;
    readonly live: boolean;
    readonly project: string;
    readonly line: string;
    readonly notCopied?: string;
    readonly notCarried: readonly string[];
    /** Ends the copying, for the owner of a live copy: what the confirm asks. */
    readonly switchOver?: string;
    /** The team's space its work moves into (VAN-3209), for the owner of a Jira copy that sits under one: a move under way, how much is left, and what stopped it. */
    readonly fold?: { readonly tracker: string; readonly into: string; readonly live: boolean; readonly moving: boolean; readonly left?: number; readonly error?: string };
  };
  /** The workspace a copy sits under, for its owner, and the ones it may. */
  readonly sister?: { readonly current?: { readonly slug: string; readonly name: string }; readonly options: readonly { readonly slug: string; readonly name: string }[] };
  readonly archive?: { readonly why: string; readonly usable: boolean; readonly confirm: string };
}

export function accessModel(ws: AccessibleWorkspace, v: MirrorView, user: { readonly id: string; readonly admin: boolean }, sisters: readonly { readonly slug: string; readonly name: string }[] = []): AccessModel {
  const owner = isWorkspaceOwner({ userId: user.id, ...(user.admin ? { system: 'platform' as const } : {}) }, ws);
  const m = v.mirror;
  const live = m?.live === true;
  const folds = owner && m !== undefined && !isWiki(m.tracker) && v.sister !== undefined;
  const gaps = m ? Object.entries(m.unmapped) : [];
  return {
    api: `/api/v1/workspaces/${encodeURIComponent(ws.slug)}`,
    readOnly: { on: ws.read_only, why: m?.folding?.since ? 'Its work is moving. Nothing here changes until that ends.' : live ? 'This is a copy from another tool. Switch over first, then this works.' : owner ? 'Nobody can change it while this is on. It still shows in lists and search.' : 'Only its owner or a Platform admin can change this.', usable: !live && owner },
    ...(m
      ? {
          source: {
            tracker: trackerName(m.tracker),
            live,
            project: m.project,
            line: `${m.site}${m.folding?.since ? '. It no longer updates from there.' : live ? '. It updates from there on a schedule.' : `. Switched over ${m.cutAt ? m.cutAt.toISOString().slice(0, 10) : ''}. Every item keeps its ${trackerName(m.tracker)} key and link.`}`,
            ...(gaps.length ? { notCopied: `Not copied: ${gaps.map(([what, values]) => `${what} (${Object.keys(values).slice(0, 6).join(', ')})`).join('; ')}.` } : {}),
            // The move report says it whole, once there is one.
            notCarried: m.carried ? [] : m.notCarried,
            ...(folds ? { fold: { tracker: trackerName(m.tracker), into: v.sister!.name, live: live && !m.cutAt, moving: m.folding?.since !== undefined, ...(m.folding ? { left: m.folding.left } : {}), ...(m.folding?.error ? { error: m.folding.error } : {}) } } : {}),
            ...(live && owner && !folds ? { switchOver: `Switch over from ${trackerName(m.tracker)} ${m.project}? Copying stops for good, and you can edit here right away.` } : {}),
          },
        }
      : {}),
    // A copy sits under the native workspace its team works in; a workspace with copies of its own is a sister, never under one.
    ...(owner && (m || v.sister) && !v.mirrors.length ? { sister: { ...(v.sister ? { current: v.sister } : {}), options: sisters } } : {}),
    ...(ws.kind === 'team'
      ? { archive: { why: m?.folding?.since ? 'It is archived by itself when its work has moved.' : live ? 'Switch over before you archive it.' : owner ? 'Hides it from every list and search, and makes it read-only. A Platform admin can restore it.' : 'Only its owner or a Platform admin can archive it.', usable: !live && owner, confirm: `Archive ${ws.name}? Nobody sees it anywhere, you too, until a Platform admin restores it.` } }
      : {}),
  };
}
