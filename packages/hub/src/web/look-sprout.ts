/**
 * Sprout's chat (the app's sprout view): the width of its column, the lane
 * the conversation and the message box share, and how the message box
 * moves on a phone when the new chat becomes a conversation, and the shine
 * that passes over the line saying what Sprout is doing. Everything else
 * the chat draws with the app's utilities.
 */
export const SPROUT_CSS = `
:root{--chat-content-max-width:46rem}
.chat-lane{padding-inline-start:calc(env(safe-area-inset-left) + .75rem);padding-inline-end:calc(env(safe-area-inset-right) + .75rem)}
@media (min-width:640px){.chat-lane{padding-inline-start:calc(env(safe-area-inset-left) + 3rem);padding-inline-end:calc(env(safe-area-inset-right) + 3rem + var(--chat-lane-end-inset,0px))}}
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
.live-shine{position:absolute;inset:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;pointer-events:none;color:var(--ink);-webkit-mask:linear-gradient(90deg,transparent 40%,black 50%,transparent 60%) 100% 0/300% 100% no-repeat;mask:linear-gradient(90deg,transparent 40%,black 50%,transparent 60%) 100% 0/300% 100% no-repeat;animation:chat-live-shine var(--d-shine) ease-in-out var(--shine-passes)}
.live-shine::after{content:attr(data-label)}
@keyframes chat-live-shine{from{-webkit-mask-position:100% 0;mask-position:100% 0}to{-webkit-mask-position:0 0;mask-position:0 0}}
@media (prefers-reduced-motion:reduce){.live-shine{animation:none}}
`;
