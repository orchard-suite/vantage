/**
 * A Stop hook runs after the agent's reply is already on screen, and it
 * cannot change that reply. A hook that sends the turn back ends its
 * reason with this, so the agent adds to the reply and never repeats it.
 */
export const REPLY_SHOWN = 'Your last reply is already on screen. When you reply again, say only what is new since it, and never send it again.';
