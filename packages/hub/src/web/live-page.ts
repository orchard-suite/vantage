/**
 * A person's pages read again when something of theirs moves (VAN-3080).
 * The Inbox, My work, and an item's page mark the parts that can change
 * with `data-live`; the script listens on the person's own stream, reads
 * the page again a moment after a signal, and swaps each marked part for
 * its new copy. A part that holds the reader's focus is left alone, so a
 * note being typed is never lost. The stream says only that something
 * moved, never what: the page is read again as its reader.
 */

/** The stream a person's pages listen on. */
export const PERSON_EVENTS_PATH = '/api/me/events';

/** How long the script waits after a signal before it reads, so a burst of events reads once. */
const SETTLE_MS = 300;

export const LIVE_SCRIPT = `(function(){if(!window.EventSource||!document.querySelector('[data-live]'))return;var t,busy=false,again=false;
function read(){if(busy){again=true;return}busy=true;var cur=document.querySelector('.ib-row[aria-current]'),open=cur&&cur.getAttribute('href');
fetch(location.pathname+location.search,{credentials:'same-origin'}).then(function(r){return r.ok?r.text():''}).then(function(h){if(h){var d=new DOMParser().parseFromString(h,'text/html');
[].slice.call(document.querySelectorAll('[data-live]')).forEach(function(o){var n=d.querySelector('[data-live="'+o.getAttribute('data-live')+'"]');if(n&&!o.contains(document.activeElement))o.replaceWith(document.importNode(n,true))});
if(open){var r=[].slice.call(document.querySelectorAll('.ib-row')).filter(function(x){return x.getAttribute('href')===open})[0];if(r)r.setAttribute('aria-current','true')}}}).catch(function(){}).then(function(){busy=false;if(again){again=false;read()}})}
new EventSource('${PERSON_EVENTS_PATH}').addEventListener('items',function(){clearTimeout(t);t=setTimeout(read,${SETTLE_MS})})})();`;
