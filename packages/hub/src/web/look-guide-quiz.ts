/** The look of a guide's questions (VAN-5101): the panel at a page's end, the quiz that ends a part, and how it went. */
export const GUIDE_QUIZ_CSS = `
.gq{border-radius:var(--r-l);background:var(--sunken);padding:16px 18px 18px;margin:36px 0 10px}
.gq header{display:flex;gap:12px;align-items:center;justify-content:space-between;margin:0 0 12px}
.gq header h2{margin:0;font:inherit;font-size:var(--fs-l);font-weight:var(--w-strong);color:var(--ink2);letter-spacing:0}
.gq progress{appearance:none;width:120px;height:5px;border:0;border-radius:var(--r-pill);overflow:hidden;background:var(--line)}
.gq progress::-webkit-progress-bar{background:var(--line)}
.gq progress::-webkit-progress-value{background:var(--accent);transition:width var(--d-2) var(--ease)}
.gq progress::-moz-progress-bar{background:var(--accent)}
.gq-dots{display:flex;gap:4px}
.gq-dots button{display:grid;place-items:center;width:24px;height:24px;padding:0;border:1px solid var(--line2);border-radius:var(--r-pill);background:var(--panel);color:var(--muted);font:inherit;font-size:11.5px;cursor:pointer;position:relative}
.gq-dots button::after{content:"";position:absolute;inset:-6px -2px}
.gq-dots button:hover{border-color:var(--ink2);color:var(--ink)}
.gq-dots .ok{background:var(--ok-bg);border-color:var(--ok-line);color:var(--ok-ink)}
.gq-dots .on{border-color:var(--ink);color:var(--ink)}
.gq-ask{margin:0 0 12px;font-size:16px;line-height:1.45;color:var(--ink);text-wrap:pretty}
.gq-had{display:inline-flex;gap:4px;align-items:center;margin-left:10px;font-size:var(--fs-m);color:var(--ok-ink);white-space:nowrap}
.gq-choices{display:grid;gap:8px}
.gq-choices button{display:flex;gap:12px;align-items:center;width:100%;min-height:44px;padding:9px 14px;border:1px solid var(--line2);border-radius:var(--r-m);background:var(--panel);color:var(--ink);font:inherit;font-size:14.5px;line-height:1.4;text-align:left;cursor:pointer;transition:border-color var(--d-1) var(--ease),background var(--d-1) var(--ease)}
.gq-choices button:hover:not(:disabled){border-color:var(--accent);background:var(--hover)}
.gq-choices button:disabled{cursor:default;color:var(--ink2)}
.gq-choices i{flex:none;width:14px;height:14px;border:1px solid var(--faint);border-radius:var(--r-pill)}
.gq-choices svg{flex:none}
.gq-choices button.ok{background:var(--ok-bg);border-color:var(--ok-line);color:var(--ok-ink)}
.gq-choices button.no{color:var(--ink2)}
.gq-choices button.no svg{color:var(--bad-ink)}
.gq-why{font-size:14.5px;line-height:1.5}
.gq-why p{margin:12px 0 0}
.gq-why a{color:var(--accent-ink);text-decoration:underline;text-underline-offset:2px}
.gq-why .btn{margin-top:14px}
.gq-why .bad,.gq-page>.bad{color:var(--bad-ink)}
.gq-all{display:flex;gap:6px;align-items:center;color:var(--ok-ink)}
.gq-link{display:flex;gap:14px;align-items:center;margin:14px 0 0;padding:12px 16px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--panel);color:var(--ink)}
.gq-link:hover{background:var(--hover)}
.gq-link span{flex:1;min-width:0}
.gq-link b{display:block;font-weight:var(--w-medium)}
.gq-link small{color:var(--ink2);font-size:var(--fs-m)}
.gq-link svg{flex:none;color:var(--muted)}
.gq-page{max-width:640px;margin:0 auto;padding:44px 20px 72px}
.gq-page .gq{margin-top:22px}
.gq-end h2{font-family:var(--display);font-weight:400;font-size:var(--fs-3xl);line-height:1.15;margin:18px 0 14px;text-wrap:balance}
.gq-end>a{display:flex;gap:14px;padding:12px 0;border-top:1px solid var(--line);color:var(--ink)}
.gq-end>a:hover b{text-decoration:underline}
.gq-end>a svg{flex:none;margin-top:3px;color:var(--muted)}
.gq-end>a b{display:block;font-weight:var(--w-medium)}
.gq-end>a small{color:var(--ink2);font-size:var(--fs-m)}
.gq-end p{margin:14px 0 0;font-size:15px;color:var(--ink2);text-wrap:pretty}
.gq-acts{display:flex;gap:8px;margin-top:18px}
.gh-w>.gq-link{margin-top:12px}
.gh-words{margin:26px 0 0;max-width:460px}
@media (max-width:640px){.gq{padding:14px;margin:28px 0 10px}.gq-page{padding:24px 16px 56px}.gq-dots button{width:28px;height:28px}}
`;
