# onboarding

The first run (code-organisation §5.3, padaav 1): a short introduction voiced by both twins. Shown once, until finished or skipped; it can be replayed from the command palette ("Introduction").

- `Onboarding.tsx` + `onboarding.css`: the dialog. Four steps: who the twins are, that they are AI (and ask before acting), where data stays (Yaad-khana, Incognito, cloud helper off), and the mic test. Each step's lines are spoken in that twin's voice (`speakText(text, twin)`), best effort; "Voice on/off" mutes it.
- `steps.ts`: the words (Roman Hinglish on screen; never Devanagari on screen).
- `MicTest.tsx` + `mic-level.ts`: a real mic check: asks for the microphone, shows the level, says "Suna!" at speech level. Nothing is recorded or sent.

Main side: `main/services/onboarding.ts` (`onboarding.json` in user data, mode 600) and `main/ipc/onboarding.ts`. While the introduction shows, the launch greeting stays quiet.
