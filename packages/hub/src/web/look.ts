/**
 * The look of the hub's own pages: the same tokens and kit as the viewer,
 * light or dark as the reader picked, else by their system setting, so a reader moving from
 * the list to a diagram never feels a seam. The app frame and the home
 * library are in look-app.ts; the sign in and message cards are here.
 */
import { chromeFontCss, kitCss, markSvg, tokenCss } from '@vantage/render';
import { APP_CSS } from './look-app.ts';
import { KIT_CSS } from './look-kit.ts';
import { ROWS_CSS } from './look-rows.ts';
import { DESK_CSS } from './look-desk.ts';
import { INBOX_CSS } from './look-inbox.ts';
import { TODAY_CSS } from './look-today.ts';
import { PULSE_CSS } from './look-pulse.ts';
import { DASHBOARD_CSS } from './look-dashboard.ts';
import { PANEL_CSS } from './look-panel.ts';
import { DAY_CSS } from './look-day.ts';
import { RIBBON_CSS } from './look-ribbon.ts';
import { DAY_LANES_CSS } from './look-day-lanes.ts';
import { RUN_LANE_CSS } from './look-run-lane.ts';
import { FEEDBACK_CSS } from './look-feedback.ts';
import { SPACE_CSS } from './look-space.ts';
import { ROOM_CSS } from './look-room.ts';
import { STARTED_CSS } from './look-started.ts';
import { PLAN_CSS } from './look-plan.ts';
import { REVIEW_CSS } from './look-review.ts';
import { START_ASK_CSS } from './look-start-ask.ts';
import { ORCHESTRATE_CSS } from './look-orchestrate.ts';
import { ORCHESTRATE_MAP_CSS } from './look-orchestrate-map.ts';
import { ORCHESTRATE_START_CSS } from './look-orchestrate-start.ts';
import { WORKLIST_CSS } from './look-worklist.ts';
import { RECORD_CSS } from './look-record.ts';
import { RECORDS_CSS } from './look-records.ts';
import { ITEM_FILES_CSS } from './look-item-files.ts';
import { CASE_CSS } from './look-case.ts';
import { RUNS_CSS } from './item-runs-view.ts';
import { API_CSS } from './look-api.ts';
import { BRAND_CSS } from './look-brand.ts';
import { NEW_CSS } from './look-new.ts';
import { DECISIONS_CSS } from './look-decisions.ts';
import { RESTS_CSS } from './look-rests.ts';
import { CONFLICT_CSS } from './look-conflict.ts';
import { FILES_CSS } from './look-files.ts';
import { WORK_CSS } from './work-page.ts';
import { WORK_VIEWS_CSS } from './work-views.ts';
import { WORK_BULK_CSS } from './work-bulk.ts';
import { WORK_SAVED_CSS } from './work-saved.ts';
import { GOALS_PLACE_CSS } from './goals-place-look.ts';
import { WORK_EVIDENCE_CSS } from './work-evidence.ts';
import { LIST_CSS } from './list/look.ts';
import { GOAL_CSS, ITEM_CSS } from './look-item.ts';
import { ITEM_CARD_CSS } from './look-item-card.ts';
import { ITEM_SUMMARY_CSS } from './look-item-summary.ts';
import { ITEM_EPIC_CSS } from './look-item-epic.ts';
import { EPIC_ROUTE_CSS } from './look-epic-route.ts';
import { ITEM_CROSSING_CSS } from './look-item-crossing.ts';
import { CRITERIA_CSS } from './criteria-view.ts';
import { AGENTS_CSS } from './look-agents.ts';
import { AGENTS_LIST_CSS } from './look-agents-list.ts';
import { FLOOR_CARD_CSS } from './look-floor.ts';
import { ANALYTICS_CSS } from './look-analytics.ts';
import { TIME_CSS } from './look-time.ts';
import { FLOW_CSS } from './flow-page.ts';
import { RAIL_CSS } from '../flow/svg.ts';
import { ADMIN_CSS } from './look-admin.ts';
import { LOAD_CSS } from './look-load.ts';
import { MONEY_CSS } from './look-money.ts';
import { ORG_CSS } from './look-org.ts';
import { PEOPLE_CSS } from './look-people.ts';
import { KEYS_CSS } from './look-keys.ts';
import { CONNECTORS_CSS } from './look-connectors.ts';
import { SPROUT_PLAN_CSS } from './look-sprout-plan.ts';
import { SPROUT_RUNNING_CSS } from './look-sprout-running.ts';
import { SPROUT_CONSOLE_CSS } from './look-sprout-console.ts';
import { SPROUT_ROOM_CSS } from './look-sprout-room.ts';
import { LIFECYCLE_CSS } from './look-lifecycle.ts';
import { HUB_SETTINGS_CSS } from './look-hub-settings.ts';
import { RECORDS_ROOM_CSS } from './look-records-room.ts';
import { CONTROL_CSS } from './look-control.ts';
import { TOOLS_CSS } from './look-tools.ts';
import { HUB_CSS } from './look-hub.ts';
import { STYLE_BUILDER_CSS } from './style-builder.ts';
import { FRAME_CSS } from './look-shell.ts';
import { LINKS_CSS } from './look-links.ts';
import { GRAMMAR_CSS } from './look-grammar.ts';
import { VIEW_TABS_CSS } from './view-tabs.ts';
import { JOURNAL_CSS } from './journal-page.ts';
import { VIEW_AS_CSS } from './view-as-banner.ts';
import { LIBRARY_CSS } from './look-library.ts';
import { SETTINGS_CSS } from './look-settings.ts';
import { YOUR_TOOLS_CSS } from './look-your-tools.ts';
import { YOUR_SPROUT_CSS } from './look-your-sprout.ts';
import { SPROUT_CSS } from './look-sprout.ts';
import { DOCK_CSS } from './look-dock.ts';
import { GUIDE_CSS } from './look-guide.ts';
import { GUIDE_QUIZ_CSS } from './look-guide-quiz.ts';
import { GUIDE_USE_CSS } from './look-guide-use.ts';
import { PROMPT_LOOK_CSS } from './look-prompt.ts';
import { BADGES_CSS } from './look-badges.ts';
import { PROFILE_CSS } from './look-profile.ts';
import { PEOPLE_LIST_CSS } from './look-people-list.ts';
import { COMMENTS_CSS } from './look-comments.ts';
import { NOTES_CSS } from './look-notes.ts';

/** Where the hub serves the font and brand files (see pages.ts). */
export const FONT_BASE = '/assets/fonts/';
export const BRAND_BASE = '/assets/brand/';

/**
 * Tokens, then the faces, then the shared interface kit (buttons, fields,
 * choices, menus: packages/render/src/kit.ts), then what only these pages
 * need. A part that two surfaces use belongs in the kit, not here.
 */
let shell: string | undefined;

/** The whole page CSS: the tokens, the kit, and each surface's own. Built on first use, never at load, since the surfaces it gathers load through the page shell themselves. */
export function shellCss(): string {
  shell ??= `${tokenCss('system')}${chromeFontCss(FONT_BASE)}${kitCss('system')}
*{box-sizing:border-box}
[hidden]{display:none!important}
html{background:var(--bg)}
body{margin:0;background:var(--bg);color:var(--ink);font:var(--fs-m)/1.5 var(--font);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;font-feature-settings:"cv11","ss01"}
a{color:inherit}
::selection{background:var(--accent-soft);color:var(--accent-ink)}
:focus-visible{outline:none;box-shadow:var(--ring)}
.brand{display:flex;align-items:center;text-decoration:none;border-radius:var(--r-s)}
.brand img{display:block;height:23px;width:auto}
.lockup-paper{display:none!important}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .lockup-ink{display:none!important}:root:not([data-theme=light]) .lockup-paper{display:block!important}}
:root[data-theme=dark] .lockup-ink{display:none!important}:root[data-theme=dark] .lockup-paper{display:block!important}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
${APP_CSS}${ROWS_CSS}${DESK_CSS}${INBOX_CSS}${TODAY_CSS}${PULSE_CSS}${DASHBOARD_CSS}${PANEL_CSS}${DAY_CSS}${RIBBON_CSS}${DAY_LANES_CSS}${RUN_LANE_CSS}${FEEDBACK_CSS}${SPACE_CSS}${ROOM_CSS}${STARTED_CSS}${PLAN_CSS}${START_ASK_CSS}${ORCHESTRATE_CSS}${REVIEW_CSS}${ORCHESTRATE_MAP_CSS}${ORCHESTRATE_START_CSS}${WORKLIST_CSS}${RECORD_CSS}${RECORDS_CSS}${ADMIN_CSS}${HUB_CSS}${CONTROL_CSS}${TOOLS_CSS}${LOAD_CSS}${MONEY_CSS}${ORG_CSS}${PEOPLE_CSS}${KEYS_CSS}${CONNECTORS_CSS}${SPROUT_ROOM_CSS}${LIFECYCLE_CSS}${HUB_SETTINGS_CSS}${RECORDS_ROOM_CSS}${API_CSS}${NEW_CSS}${DECISIONS_CSS}${CONFLICT_CSS}${RESTS_CSS}${FILES_CSS}${WORK_VIEWS_CSS}${WORK_BULK_CSS}${WORK_SAVED_CSS}${GOALS_PLACE_CSS}${WORK_EVIDENCE_CSS}${LIST_CSS}${WORK_CSS}${ITEM_CSS}${ITEM_CARD_CSS}${ITEM_FILES_CSS}${ITEM_EPIC_CSS}${EPIC_ROUTE_CSS}${ITEM_CROSSING_CSS}${ITEM_SUMMARY_CSS}${CRITERIA_CSS}${GOAL_CSS}${AGENTS_CSS}${AGENTS_LIST_CSS}${ANALYTICS_CSS}${TIME_CSS}${JOURNAL_CSS}${RAIL_CSS}${FLOW_CSS}${BRAND_CSS}${STYLE_BUILDER_CSS}${CASE_CSS}${RUNS_CSS}${FRAME_CSS}${GRAMMAR_CSS}${LINKS_CSS}${VIEW_TABS_CSS}${FLOOR_CARD_CSS}${LIBRARY_CSS}${VIEW_AS_CSS}${SETTINGS_CSS}${YOUR_SPROUT_CSS}${YOUR_TOOLS_CSS}${SPROUT_CONSOLE_CSS}${SPROUT_RUNNING_CSS}${SPROUT_PLAN_CSS}${SPROUT_CSS}${DOCK_CSS}${GUIDE_CSS}${GUIDE_USE_CSS}${GUIDE_QUIZ_CSS}${PROMPT_LOOK_CSS}${COMMENTS_CSS}${BADGES_CSS}${PROFILE_CSS}${PEOPLE_LIST_CSS}${KIT_CSS}${NOTES_CSS}
`;
  return shell;
}

/** The color mark, for places too small for the lockup. */
export const MARK = markSvg(24, 'hm');

/** The color lockup: ink on light grounds, paper on dark, by the same rule as the tokens. The wordmark is outlined in the file, never retyped. */
export const LOCKUP = `<img class="lockup-ink" src="${BRAND_BASE}vantage-lockup-color-ink.svg" alt="Vantage" width="104" height="23"><img class="lockup-paper" src="${BRAND_BASE}vantage-lockup-color-paper.svg" alt="" width="104" height="23">`;
