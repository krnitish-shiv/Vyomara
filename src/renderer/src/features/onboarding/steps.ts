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
    title: 'Namaste! Hum Vyom aur Vyomara hain.',
    lines: [
      { twin: 'vyom', text: 'Namaste! Main Vyom hoon.' },
      { twin: 'vyomara', text: 'Aur main Vyomara. Hum dono aapke AI twins hain: do alag log, ek hi team.' },
    ],
    points: [
      'Naam lekar bulaiye: “Vyomara, …” ya “Vyom bhai, …”. Jisko bulayenge, wahi jawab dega.',
      'Hum code, research, planning aur roz ke kaam mein madad karte hain; peeche hamari team (desks) kaam karti hai.',
    ],
  },
  {
    title: 'Hum AI hain, insaan nahi.',
    lines: [
      { twin: 'vyomara', text: 'Hum AI hain, insaan nahi. Galti ho sakti hai, aur jab pakka nahi pata, hum saaf bata denge.' },
      { twin: 'vyom', text: 'Files badalne ya koi action chalane se pehle hum aapse poochenge.' },
    ],
    points: [
      'Har kaam ka hisaab Tasks & Activity mein dikhta hai.',
      'Aap kabhi bhi “stop” bol kar ya Cancel daba kar rok sakte hain.',
    ],
  },
  {
    title: 'Aapka data aapke Mac par.',
    lines: [
      { twin: 'vyom', text: 'Aapki baatein, awaaz aur yaadein isi Mac par rehti hain.' },
      { twin: 'vyomara', text: 'Hum jo yaad rakhte hain, woh aap Yaad-khana mein dekh, badal aur mita sakte hain.' },
    ],
    points: [
      'Incognito: us conversation mein kuch yaad nahi rakha jaata.',
      'Passwords aur keys kabhi save nahi hote.',
      'Cloud helper tab tak band hai jab tak aap khud Permissions mein on na karein.',
    ],
  },
  {
    title: 'Mic test',
    lines: [
      { twin: 'vyomara', text: 'Ab mic check kar lete hain. Kuch boliye, jaise “Vyomara, kaise ho?”' },
    ],
    micTest: true,
  },
];
