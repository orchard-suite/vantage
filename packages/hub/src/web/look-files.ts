/** A person's files (VAN-5028): the Library's tab, a file's page, the marks of a file that lives outside Vantage, and a deck's copy. Every color is a token. */
export const FILES_CSS = `
.phead:has(>.pacts>.lib-tabs)>.pacts{flex-wrap:nowrap}
.lib-line{margin-bottom:4px}
.lib-tabs{display:flex;gap:18px;min-width:0;margin-right:6px}
.lib-tabs a{padding:8px 0 10px;margin-bottom:-1px;border-bottom:2px solid transparent;color:var(--muted);font:var(--w-medium) var(--fs-m) var(--font);text-decoration:none;white-space:nowrap}
.lib-tabs a:hover{color:var(--ink)}
.lib-tabs a[aria-current=page]{color:var(--ink);font-weight:590;border-bottom-color:var(--accent)}
.ff-find input{width:100%;height:42px;padding:0 14px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--raise);color:var(--ink);font:400 var(--fs-m) var(--font);outline:none}
.ff-find input::placeholder{color:var(--muted)}
.ff-find input:focus{border-color:var(--accent);box-shadow:var(--halo)}
.ff-find input::-webkit-search-cancel-button{display:none}
.ff-rows{list-style:none;margin:0;padding:0}
.ff-row{display:flex;align-items:center;gap:12px;padding:9px 4px;border-bottom:1px solid var(--line);min-width:0}
.ff-row[draggable=true]{cursor:grab}
.ff-row:hover{background:var(--hover)}
.ff-side .ff-row:hover{background:none}
.ff-mark{display:grid;place-items:center;flex:none;color:var(--muted)}
.ff-mark img,.ff-home{display:block;flex:none}
.ff-b{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.ff-name{min-width:0;color:var(--ink);font-weight:560;text-decoration:none;overflow-wrap:anywhere}
a.ff-name:hover{text-decoration:underline;text-underline-offset:3px}
.ff-place{display:flex;align-items:flex-start;gap:6px;min-width:0;color:var(--muted);font-size:var(--fs-s);line-height:18px;overflow-wrap:anywhere}
.ff-place>.ff-home{margin-top:1px}
.ff-place a,.ff-side .ff-row>a{color:var(--accent-ink);text-decoration:none}
.ff-place a:hover,.ff-side .ff-row>a:hover{text-decoration:underline;text-underline-offset:3px}
.ff-place.warn{color:var(--warn-ink)}
.ff-when{flex:none;color:var(--muted);font-size:var(--fs-s);white-space:nowrap}
.ff-ph{display:none}
.ff-row .btn{flex:none}
.ff-foot{display:flex;align-items:center;gap:12px;padding:10px 4px;color:var(--muted);font-size:var(--fs-s)}
.ff-foot p{flex:1;margin:0;min-width:0}
.ff-page{display:flex;flex-direction:column;gap:18px;min-width:0;min-height:0;flex:1}
.ff-page>.phead{border-bottom:0;padding-bottom:0}
.ff-title{cursor:grab}
.ff-cols{display:flex;flex-wrap:wrap;gap:22px;align-items:stretch;flex:1;min-height:0}
.ff-frame{display:block;flex:2 1 420px;min-width:0;min-height:70vh;border:1px solid var(--line);border-radius:var(--r-l);background:var(--raise);box-sizing:border-box}
.ff-wait{display:flex;flex-direction:column;align-items:flex-start;gap:10px;padding:18px;color:var(--muted)}
.ff-wait p{margin:0}
.flc{position:fixed;z-index:81;display:flex;flex-direction:column;gap:10px;box-sizing:border-box;width:440px;max-width:calc(100vw - 16px);padding:12px;border:1px solid var(--line);border-radius:var(--r-l);background:var(--raise);box-shadow:var(--shadow3)}
.flc-h{display:flex;align-items:center;gap:10px}
.flc .ff-frame{flex:none;width:100%;height:min(300px,46vh);min-height:0;border-radius:var(--r-m)}
.flc>p{margin:0;color:var(--muted);font-size:var(--fs-s)}
.ff-side{flex:1 1 240px;min-width:0;display:flex;flex-direction:column;gap:24px}
.fc-at{position:relative;margin-top:4px;min-width:0}
.fc-line{display:flex;align-items:center;gap:6px;max-width:100%;margin:0;padding:0;border:0;background:none;color:var(--muted);font:400 var(--fs-s)/18px var(--font);text-align:left}
p.fc-line{margin-top:8px}
.fc-at .fc-line{color:var(--muted);cursor:pointer}
.fc-line>span{min-width:0;overflow-wrap:anywhere}
.fc-line b,.fc-line a{color:var(--accent-ink);font-weight:400;text-decoration:none}
button.fc-line:hover b,.fc-line a:hover{text-decoration:underline;text-underline-offset:3px}
.fc-at .fc-line.warn,.fc-behind .ff-place{color:var(--warn-ink)}
.fc-line svg{flex:none}
.fc-pop{position:absolute;left:-8px;top:calc(100% + 10px);width:min(520px,calc(100vw - 32px));box-sizing:border-box;background:var(--raise);border:1px solid var(--line);border-radius:var(--r-l);box-shadow:var(--shadow3);z-index:40}
.fc-copy{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:14px 16px}
.fc-copy>.ff-b{flex:1 1 160px}
.fc-acts{display:flex;flex-wrap:wrap;gap:8px}
.fc-acts .btn{font-weight:var(--w-medium)}
.pk-at{position:static;margin:0}.pk-at .fc-line{white-space:nowrap}
.pk-now,.pk-who{padding:14px 16px;font-size:var(--fs-m);line-height:1.5}
.pk-who{border-top:1px solid var(--line)}
.pk-now b,.pk-who b{font-weight:590}
.pk-now ul{margin:6px 0 0;padding-left:18px}
.pk-now p{margin:6px 0 0;color:var(--muted);font-size:var(--fs-s)}
.pk-now .fc-acts{margin-top:12px}
.pk-pop a{color:var(--accent-ink)}
.pk-who form{display:flex;gap:8px;margin-top:8px}
.pk-who input{flex:1;min-width:0}
.fc-keep{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:6px 10px;padding:14px 16px;border-top:1px solid var(--line);font-size:var(--fs-m)}
.fc-keep b{font-weight:590}
.fc-keep p{grid-column:1/-1;margin:0;color:var(--muted);font-size:var(--fs-s)}
.searchpage .sgrp{margin-bottom:-20px}.sgrp+.srs{border-top:0}
.sr.own{grid-template-columns:64px minmax(0,1fr) auto;align-items:center;gap:2px 14px}
.own-pic{position:relative;display:grid;place-items:center;box-sizing:border-box;width:64px;height:44px;border:1px solid var(--line2);border-radius:var(--r-s);background:var(--sunken);color:var(--muted);overflow:hidden;box-shadow:var(--shadow)}
.own-pic img{width:100%;height:100%;object-fit:cover;object-position:top}
.own-rec{display:flex;flex-direction:column;align-items:flex-start;justify-content:flex-start;gap:5px;padding:8px}
.own-rec i{display:block;width:26px;height:2px;border-radius:var(--r-2xs);background:var(--line2)}
.own-rec i:first-child{width:32px;height:3px;background:var(--ink)}
.own-seal{position:absolute;right:5px;bottom:5px;display:grid;place-items:center;width:20px;height:20px;border-radius:50%;background:var(--raise)}
/* What a page says about itself (VAN-3046): its facts side by side under the title, wrapping where they must; Details closes the line. */
.fc-at .pgf-line{flex-wrap:wrap;gap:2px 14px;cursor:auto}
.pgf-line>span{white-space:normal}.pgf-line .warn,.pgf-row .warn{color:var(--warn-ink)}
.v-read-stamp{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 12px}.pk-at.pgf-at{order:1}.pk-at .pgf-line{margin:0}.pgf-last{padding-bottom:0}
.pgf-last,.pgf-dots{display:none}.pgf-word{display:flex;align-items:center;gap:6px}
@media (max-width:1000px){.pk-at .pgf-when{display:none}.pgf-last{display:block}}
@media (max-width:640px){.pk-at .pgf-word{display:none}.pk-at .pgf-dots{display:flex}}
.pgf-notice{color:var(--ink2);padding:6px 0}.pgf-notice .btn{flex:none}
.pgf-form{display:grid;gap:10px;margin:0;padding:14px 16px;font-size:var(--fs-m)}
.pgf-row{display:grid;grid-template-columns:110px minmax(0,1fr);gap:4px 12px;align-items:baseline}
.pgf-row label,.pgf-row dt{color:var(--muted)}.pgf-row dd{margin:0}
.pgf-row .field{width:100%;box-sizing:border-box}
.pgf-row p{margin:4px 0 0;color:var(--muted);font-size:var(--fs-s)}
.pgf-who{display:grid;gap:3px;margin:6px 0 0;padding:0;list-style:none;color:var(--muted);font-size:var(--fs-s)}.pgf-row dd .pgf-who{margin:0;font-size:inherit}
.pgf-none{margin:0;padding:14px 16px;color:var(--muted);font-size:var(--fs-m)}
.pgf-at .pk-who form{flex-wrap:wrap}.pgf-at .pk-who input{flex:1 1 220px}
@media (max-width:640px){button.fc-line{min-width:24px;min-height:24px}}
@media (min-width:641px){.fc-at .fc-line>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}}
@container main (max-width:560px){.ff-wide{display:none}.ff-ph{display:inline}}
@media (max-width:640px){.ff-row{min-height:44px}.lib-tabs a{padding:12px 0 12px}.ff-frame{min-height:60vh}}
`;
