/**
 * The start ask (the app's start-ask.tsx): what to know before an item
 * starts and each way to start it, under the row it asks about, the
 * day a start is put off to (the app's day-pick.tsx), and what stays broken
 * until the work starts.
 */
export const START_ASK_CSS = `
.pr-ask{flex-basis:100%;min-width:0;font-size:14px;line-height:1.5;color:var(--ink2);white-space:normal;text-align:left}
.pr-ask>p{margin:0 0 6px;overflow-wrap:anywhere}
.pr-ask>p>b{color:var(--ink);font-weight:var(--w-strong)}
.pr-ask>p>a{text-decoration:underline 1px;text-decoration-color:var(--line2);text-underline-offset:3px}
.pr-ask>p>a:hover{text-decoration-color:currentColor}
.pr-acts{display:flex;flex-wrap:wrap;gap:8px;padding-top:4px}
.until{margin:0;padding:10px 12px;border-left:3px solid var(--warn-ink);border-radius:0 var(--r-l) var(--r-l) 0;background:var(--sunken);color:var(--ink);font-size:14px;line-height:1.5;overflow-wrap:anywhere}
.until b{font-weight:600}
.st-plan{display:grid;gap:12px}.st-says{margin:0;color:var(--muted);font-size:14px;line-height:1.5}
.st-rows label{display:flex;align-items:flex-start;gap:10px;padding:10px 0;border-top:1px solid var(--line);font-size:14px;line-height:1.5;cursor:pointer}
.st-rows input{flex:none;width:16px;height:16px;margin:3px 0 0;accent-color:var(--accent)}
.st-rows span{min-width:0;overflow-wrap:anywhere}.st-rows b{display:block;font-weight:600;color:var(--ink)}.st-rows small{display:block;font-size:inherit;color:var(--muted)}
.day-acts{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.day-pick{position:relative}
.day-pop{position:absolute;left:0;top:calc(100% + 4px);z-index:8;box-sizing:border-box;width:min(300px,calc(100vw - 48px));display:grid;gap:12px;padding:14px;border:1px solid var(--line2);border-radius:var(--r-xl);background:var(--raise);box-shadow:var(--shadow3);color:var(--ink);font-size:14px;line-height:1.5;text-align:left}
.day-f{display:grid;gap:4px}.day-f>span:first-child{font-size:12px;color:var(--muted)}
.day-sel{position:relative;display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;box-sizing:border-box;min-height:36px;padding:6px 10px;border:1px solid var(--line2);border-radius:var(--r-l);background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.day-sel b{font-weight:600}.day-sel:is(:hover,:focus-within){border-color:var(--accent)}
.day-sel input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.day-list{display:grid;padding:4px;border:1px solid var(--line2);border-radius:var(--r-l)}
.day-list button{display:block;padding:6px 8px;border:0;border-radius:var(--r-s);background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.day-list button:is([aria-selected=true],:hover,:focus-visible){background:var(--sunken)}
.day-list span{display:flex;align-items:center;gap:6px}.day-list small{display:block;color:var(--muted);font-size:12px}
`;
