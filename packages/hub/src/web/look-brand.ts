/** The brand surfaces before the app (auth-pages.ts): the blueprint field with the logo's shapes, and the task beside it. */
export const BRAND_CSS = `
.auth{min-height:100vh;min-height:100dvh;display:flex;background:var(--bg)}
.auth-art{flex:1 1 50%;position:relative;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;gap:32px;padding:44px 56px;background-color:var(--blueprint);color:var(--on-blueprint);background-image:radial-gradient(circle at 1px 1px,var(--blueprint-dot) 1px,transparent 0);background-size:24px 24px}
.auth-art img{height:30px;width:auto;align-self:flex-start}
.auth-three{list-style:none;margin:28px 0 0;padding:0;display:flex;flex-direction:column;gap:18px;max-width:480px}
.auth-three li{display:grid;grid-template-columns:36px minmax(0,1fr);gap:14px;align-items:start;font:400 20px/26px var(--display);opacity:.92}
.auth-three b{display:block;font-weight:650;opacity:1}
.auth-three i{width:36px;height:36px;display:block;box-shadow:var(--art-shadow)}
.auth-three li:nth-child(1) i{border-radius:var(--r-l);background:var(--art-coral)}
.auth-three li:nth-child(2) i{background:var(--art-amber);border-radius:var(--r-s);transform:rotate(45deg) scale(.8)}
.auth-three li:nth-child(3) i{border-radius:var(--r-pill);background:var(--art-blue)}
.auth-fine{margin:0!important;font:400 var(--fs-m)/1.5 var(--font)!important;opacity:.7!important}
.auth-art h2{margin:0;font:400 48px/50px var(--display);letter-spacing:-.015em;max-width:520px}
.auth-art p{margin:14px 0 0;font:400 18px/27px var(--font);opacity:.86;max-width:480px}
.auth-task{flex:1 1 50%;display:flex;align-items:center;justify-content:center;padding:40px 24px}
.auth-box{width:100%;max-width:380px;display:flex;flex-direction:column;gap:20px}
.auth-small{display:none}
.auth-tile{width:56px;height:56px;border-radius:var(--r-xl);background:var(--raise);box-shadow:var(--shadow3);display:inline-flex;align-items:center;justify-content:center}
.auth-tile svg{width:36px;height:36px}
.auth-box h1{margin:0;font:400 40px/42px var(--display);letter-spacing:-.015em}
.auth-box .lede{margin:8px 0 0;font-size:var(--fs-l);line-height:21px;color:var(--muted)}
.auth-box form{display:flex;flex-direction:column;gap:8px}
.auth-box label{font-size:13px;font-weight:510}
.auth-box .field{height:44px;padding:0 14px;font-size:var(--fs-l);border-radius:var(--r-ml)}
.auth-box textarea.field{height:auto;padding:12px 14px;resize:vertical}
.auth-box .field.code{font-size:15px}
.auth-box .btn.lg{width:100%;height:44px;margin-top:8px}
.auth-note{margin:0;font-size:12.5px;line-height:18px;color:var(--faint)}
@media (max-width:820px){.auth-art{display:none}.auth-small{display:block}.auth-small img{height:26px;width:auto}.auth-box h1{font-size:28px;line-height:32px}}
`;
