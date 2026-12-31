import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: process.argv[2], args: ['--no-sandbox'] });
const c = await b.newContext({ viewport: { width: 1280, height: 900 } });
const all = ['toggle/work/TGL-20','beacon/work/BCN-109','beacon/work/BCN-117','beacon/work/BCN-52','beacon/work/BCN-144','toggle/work/TGL-1','toggle/work/TGL-2','toggle/work/TGL-3'];
await Promise.all(all.map(async k => { const p = await c.newPage(); await p.goto(process.argv[3] + '/w/' + k); const l = p.locator('.nw').first(); await l.waitFor({timeout:40000}).catch(()=>{}); await p.waitForTimeout(1500); if (k.includes('TGL-20')||k.includes('144')) await p.screenshot({path:`out/r-${k.split('/').pop()}.png`}); console.log(k, await p.title(), '|', (await l.innerText().catch(()=> 'none')).replace(/\n+/g,' / ').slice(0,260)); }));
await b.close();
