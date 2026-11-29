# desktop (layer 1, legacy)

Main-process services in one flat folder: approvals and safety, Mac and Chrome connectors, speech-to-text, text-to-speech, the speech queue, IPC contracts and validation.

- Today some files import `tools` (allow-listed in test/architecture.test.ts).
- This folder is dissolved during Step R: STT/TTS → `engines/`, Mac/Chrome/VS Code → `connectors/`, speech queue/echo → `voice/`, approvals → `empire/governance/safety/`, contracts → `main/ipc/`.
