/**
 * The start ask (the app's start-ask.tsx): what to know before an item
 * starts and each way to start it, under the row it asks about.
 */
export const START_ASK_CSS = `
.pr-ask{flex-basis:100%;min-width:0;font-size:14px;line-height:1.5;color:var(--ink2);white-space:normal;text-align:left}
.pr-ask>p{margin:0 0 6px;overflow-wrap:anywhere}
.pr-ask>p>b{color:var(--ink);font-weight:var(--w-strong)}
.pr-ask>p>a{text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.pr-ask>p>a:hover{text-decoration-color:currentColor}
.pr-acts{display:flex;flex-wrap:wrap;gap:8px;padding-top:4px}
`;
