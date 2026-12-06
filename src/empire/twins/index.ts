/** Public API of the twins (spec §3): identity cards and the identity reminder now; the evolving self, mood and twin_ask follow. */
export { defaultIdentity, isIdentityCard, loadIdentity, renderIdentity, type IdentityCard } from './identity.ts';
export { identityReminderFor, needsIdentityReminder, REMINDER_EVERY, renderIdentityReminder } from './style.ts';
