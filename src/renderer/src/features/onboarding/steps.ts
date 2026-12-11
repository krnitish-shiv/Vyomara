/**
 * What the first run says (code-organisation §5.3, spec §11 honesty): who the
 * twins are, that they are AI, where data stays, and the mic test. Screen text
 * is Roman Hinglish; `spoken` is used for the voice when it should differ.
 */
import type { PersonaId } from '../../../../core/persona.ts';

export interface OnboardingLine {
  readonly twin: PersonaId;
  readonly text: string;
  readonly spoken?: string;
}

export interface OnboardingStep {
  readonly title: string;
  readonly lines: readonly OnboardingLine[];
  readonly points?: readonly string[];
  readonly micTest?: boolean;
}

export const ONBOARDING_STEPS: readonly OnboardingStep[] = [
  {
    title: 'Meet Vyom and Vyomara',
    lines: [
      { twin: 'vyom', text: 'Namaste! Main Vyom hoon.' },
      { twin: 'vyomara', text: 'Aur main Vyomara. Hum dono aapke AI twins hain: do alag log, ek hi team.' },
    ],
    points: [
      'Call a twin by name: “Vyomara, …” or “Vyom, …”. Only the twin you call answers.',
      'They help with code, research, planning and everyday tasks; ten desks work behind them.',
    ],
  },
  {
    title: 'They are AI, not people',
    lines: [
      { twin: 'vyomara', text: 'Hum AI hain, insaan nahi. Galti ho sakti hai, aur jab pakka nahi pata, hum saaf bata denge.' },
      { twin: 'vyom', text: 'Hum jo bhi karenge, woh aapko dikhega, aur delete jaise risky kaam se pehle hum aapse poochenge.' },
    ],
    points: [
      'Every task and step shows in Activity.',
      'Say “stop” or press Cancel at any time.',
    ],
  },
  {
    title: 'Your data stays on your Mac',
    lines: [
      { twin: 'vyom', text: 'Aapki baatein, awaaz aur yaadein isi Mac par rehti hain.' },
      { twin: 'vyomara', text: 'Hum jo yaad rakhte hain, woh aap Memory mein dekh, badal aur mita sakte hain.' },
    ],
    points: [
      'Incognito: nothing from that conversation is remembered.',
      'Passwords and keys are never saved.',
      'The cloud helper stays off unless you turn it on in Permissions.',
    ],
  },
  {
    title: 'Microphone test',
    lines: [
      { twin: 'vyomara', text: 'Ab mic check kar lete hain. Kuch boliye, jaise “Vyomara, kaise ho?”' },
    ],
    micTest: true,
  },
];
