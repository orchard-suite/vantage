/**
 * A site's optional browser telemetry (VAN-3089). The site sends nothing
 * unless its publication names a service. With Application Insights, each
 * page sends a page view, and the viewer's own reports (its ready time,
 * errors, and events, which it hands to `window.faro`) go as metrics,
 * exceptions, and events, by beacon to the connection's ingestion
 * endpoint. No cookie is set; a session lives in the tab.
 */

/** The telemetry service a site sends to, by its public connection value. */
export type SiteTelemetry = { readonly service: 'app-insights'; readonly connection: string };

/** The inline script a page runs before the viewer, so the viewer's reports have somewhere to go. */
export function telemetryScript(t: SiteTelemetry): string {
  const c = JSON.stringify(t.connection).replace(/</g, '\\u003c');
  return `(function(c){var k=/InstrumentationKey=([^;]+)/i.exec(c);if(!k)return;var ik=k[1],e=/IngestionEndpoint=([^;]+)/i.exec(c),url=(e?e[1].replace(/\\/?$/,'/'):'https://dc.services.visualstudio.com/')+'v2/track',sid;try{sid=sessionStorage.getItem('v-sid')||Math.random().toString(36).slice(2);sessionStorage.setItem('v-sid',sid)}catch(x){sid=Math.random().toString(36).slice(2)}
function send(type,base,data){var b={name:'Microsoft.ApplicationInsights.'+ik.replace(/-/g,'')+'.'+type,time:new Date().toISOString(),iKey:ik,tags:{'ai.session.id':sid,'ai.device.type':'Browser','ai.operation.name':location.pathname},data:{baseType:base,baseData:data}};try{navigator.sendBeacon(url,new Blob([JSON.stringify([b])],{type:'text/plain;charset=UTF-8'}))}catch(x){}}
function err(e,o){send('Exception','ExceptionData',{ver:2,exceptions:[{typeName:e&&e.name||'Error',message:String(e&&e.message||e),hasFullStack:!!(e&&e.stack),stack:e&&e.stack||''}],properties:o&&o.context})}
window.faro={api:{pushError:err,pushMeasurement:function(m,o){for(var n in m.values)send('Metric','MetricData',{ver:2,metrics:[{name:m.type+'.'+n,value:m.values[n],count:1}],properties:o&&o.context})},pushEvent:function(n,a){send('Event','EventData',{ver:2,name:n,properties:a})}}};
addEventListener('error',function(ev){err(ev.error||ev.message,{context:{stage:'window'}})});
send('Pageview','PageviewData',{ver:2,name:document.title,url:location.href.split('#')[0]})})(${c});`;
}
