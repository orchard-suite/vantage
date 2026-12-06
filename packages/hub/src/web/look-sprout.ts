/**
 * Sprout's chat (the app's sprout view): the width of its column, the lane
 * the conversation and the message box share, and how the message box
 * moves on a phone when the new chat becomes a conversation. Everything
 * else the chat draws with the app's utilities.
 */
export const SPROUT_CSS = `
:root{--chat-content-max-width:46rem}
.chat-lane{padding-inline-start:calc(env(safe-area-inset-left) + .75rem);padding-inline-end:calc(env(safe-area-inset-right) + .75rem)}
@media (min-width:640px){.chat-lane{padding-inline-start:calc(env(safe-area-inset-left) + 3rem);padding-inline-end:calc(env(safe-area-inset-right) + 3rem)}}
html[data-mobile-composer-route-transition="true"]::view-transition-old(root),html[data-mobile-composer-route-transition="true"]::view-transition-new(root){animation:none}
html[data-mobile-composer-route-transition="true"]::view-transition-group(chat-phone-composer){animation-duration:var(--mobile-composer-transition-duration);animation-timing-function:var(--ease)}
html[data-mobile-composer-route-transition="true"]::view-transition-image-pair(chat-phone-composer){isolation:isolate}
html[data-mobile-composer-route-transition="true"]::view-transition-old(chat-phone-composer){animation:chat-phone-composer-old var(--mobile-composer-transition-duration) linear both;mix-blend-mode:normal}
html[data-mobile-composer-route-transition="true"]::view-transition-new(chat-phone-composer){animation:chat-phone-composer-new var(--mobile-composer-transition-duration) linear both;mix-blend-mode:normal}
@keyframes chat-phone-composer-old{0%,35%{opacity:1}65%,100%{opacity:0}}
@keyframes chat-phone-composer-new{0%,35%{opacity:0}65%,100%{opacity:1}}
html[data-mobile-composer-route-transition="true"]::view-transition-group(chat-phone-headline){animation-duration:var(--mobile-composer-transition-duration)}
html[data-mobile-composer-route-transition="true"]::view-transition-old(chat-phone-headline){animation:chat-phone-headline-exit var(--mobile-composer-transition-duration) var(--ease-in) both;mix-blend-mode:normal}
@keyframes chat-phone-headline-exit{from{opacity:1;transform:translateY(0)}to{opacity:0;transform:translateY(-6px)}}
`;
