import assert from 'node:assert/strict';
import test from 'node:test';
import { teamMemberName } from '../src/agent/team.ts';
import { acknowledgementFor } from '../src/voice/shared/acknowledgement.ts';

test('the twin says a short gendered line before working', () => {
  assert.equal(acknowledgementFor('delegate', 'Handing to Khoj: find the Node LTS', 'female', teamMemberName), 'Khoj ko de rahi hoon.');
  assert.equal(acknowledgementFor('delegate', 'Handing to the team: x', 'male', teamMemberName), 'Team ko de raha hoon.');
  assert.equal(acknowledgementFor('web_search', 'Searching the web for “x”', 'male'), 'Ek second, dekh raha hoon.');
  assert.equal(acknowledgementFor('edit_file', 'Editing cart.js', 'female'), 'Theek hai, kar rahi hoon.');
  assert.equal(acknowledgementFor('open_application', 'Opening Safari', 'male'), 'Haan, khol raha hoon.');
  assert.equal(acknowledgementFor('read_file', 'Reading x', 'female'), 'Ek second, dekh rahi hoon.');
});

test('progress lines say what is happening, for the twin or a team member', async () => {
  const { progressLineFor } = await import('../src/voice/shared/acknowledgement.ts');
  assert.equal(progressLineFor('weather', 'Yatra: Getting the weather for Goa', 'female', teamMemberName), 'Yatra abhi mausam dekh rahi hai.');
  assert.equal(progressLineFor('web_search', 'Khoj: Searching the web for “x”', 'female', teamMemberName), 'Khoj abhi web par dhoondh raha hai.');
  assert.equal(progressLineFor('run_command', 'Running `pnpm test`', 'male'), 'Abhi command chala raha hoon.');
  assert.equal(progressLineFor('mystery_tool', 'Doing x', 'female'), 'Abhi kaam kar rahi hoon.');
});

test('a spoken task hears a short line at once; small talk does not', async () => {
  const { requestAcknowledgement } = await import('../src/voice/shared/acknowledgement.ts');
  assert.equal(requestAcknowledgement(false), 'Haan, ek second.');
  assert.equal(requestAcknowledgement(true), undefined);
});
