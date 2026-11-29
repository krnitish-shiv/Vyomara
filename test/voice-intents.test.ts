import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyYesNo, confirmsDeletion, isGoodbye, isLikelyNoise, matchWakePhrase, speechText, VoiceSession } from '../src/voice/shared/wake.ts';
import { romanForSpeech, romanize } from '../src/core/hinglish/roman.ts';

/** Older checks compare only the command and decision; which twin was named is tested separately. */
function wakeCommand(transcript: string): { command: string } | undefined {
  const match = matchWakePhrase(transcript);
  return match && { command: match.command };
}
function withoutTwin<T extends object>(decision: T): Omit<T, 'twin'> {
  const { twin: _twin, ...rest } = decision as T & { twin?: unknown };
  return rest;
}

// Real whisper (base, --language en) transcripts of macOS-synthesized speech.
test('wake phrase matches the ways whisper hears "Vyomara"', () => {
  assert.deepEqual(wakeCommand('Hello Viomera, Open My Viomera Project in Versus Code.'), {
    command: 'Open My Viomera Project in Versus Code.',
  });
  assert.deepEqual(wakeCommand('Hello Viomora, Kathka Budfix Kero or Test Challio.'), {
    command: 'Kathka Budfix Kero or Test Challio.',
  });
  assert.deepEqual(wakeCommand('Hello Vahya Amar, Kathka Budfix Kero'), { command: 'Kathka Budfix Kero' });
  assert.deepEqual(wakeCommand('Vyom, open Chrome'), { command: 'open Chrome' });
  assert.deepEqual(wakeCommand('hey biomara'), { command: '' });
  assert.equal(matchWakePhrase('Open my project in VS Code'), undefined);
  assert.equal(matchWakePhrase('Hello everyone, welcome to the meeting'), undefined);
  assert.equal(matchWakePhrase('How are you'), undefined);
  assert.equal(matchWakePhrase('Hello Vimeo'), undefined);
});

test('spoken answers to approvals are classified, and unclear answers are not guessed', () => {
  for (const yes of ['Yeah, apply Karo.', 'haan', 'Han ji, kar do', 'ok go ahead', 'Theek hai', 'yes push it']) {
    assert.equal(classifyYesNo(yes), 'yes', yes);
  }
  for (const no of ['Nahin, Rehanedu.', 'nahi', 'no', 'mat karo', 'ruko', 'cancel that', 'rehne do']) {
    assert.equal(classifyYesNo(no), 'no', no);
  }
  for (const unclear of ['what did you change?', 'haan nahi', 'hmm', '']) {
    assert.equal(classifyYesNo(unclear), 'unclear', unclear);
  }
});

test('deleting by voice needs the word delete (or hatao/trash) with a yes', () => {
  assert.equal(confirmsDeletion('haan delete karo'), true);
  assert.equal(confirmsDeletion('yes, move it to trash'), true);
  assert.equal(confirmsDeletion('haan'), false);
  assert.equal(confirmsDeletion('nahi delete mat karo'), false);
});

test('speechText keeps replies short and speakable', () => {
  const reply = [
    'Fixed `cartTotal` in `/Users/me/Projects/shop/src/cart.js`. See [docs](https://example.com).',
    '```js\nreturn x;\n```',
    'All tests pass.',
    '',
    '---',
    '**Verified actions**',
    '- ✅ Edited `x`',
  ].join('\n');
  assert.equal(speechText(reply), 'Fixed cartTotal in cart.js. See docs. (code shown on screen) All tests pass.');
  assert.ok(speechText('A sentence. '.repeat(100)).length <= 320);
});

test('voice session: wake phrase, follow-up window, queueing, cancel, and spoken approvals', async () => {
  const { VoiceSession } = await import('../src/voice/shared/wake.ts');
  let now = 0;
  const session = new VoiceSession(30_000, () => now);

  assert.deepEqual(withoutTwin(session.decide('so what are we doing for lunch', false)), { type: 'ignore' });
  assert.deepEqual(withoutTwin(session.decide('Hello Viomera', false)), { type: 'greet' });
  assert.deepEqual(withoutTwin(session.decide('VS Code kholo', false)), { type: 'submit', text: 'VS Code kholo' });
  now += 31_000;
  assert.deepEqual(withoutTwin(session.decide('aur Chrome bhi', false)), { type: 'ignore' }, 'follow-up window expired');
  assert.deepEqual(withoutTwin(session.decide('Vyom, maximize karo', true)), { type: 'queue', text: 'maximize karo' });
  assert.deepEqual(withoutTwin(session.decide('ruko', true)), { type: 'cancel' });
  // Noise heard in the follow-up window (real case: static transcribed as "झाल").
  assert.deepEqual(withoutTwin(session.decide('झाल', false)), { type: 'ignore' });
  assert.deepEqual(withoutTwin(session.decide('Chrome bhi kholo', false)), { type: 'submit', text: 'Chrome bhi kholo' });

  session.awaitApproval('other');
  assert.deepEqual(withoutTwin(session.decide('hmm what changed', false)), { type: 'reask' });
  assert.deepEqual(withoutTwin(session.decide('Yeah, apply Karo.', false)), { type: 'answer', approve: true });
  session.clearApproval();

  session.awaitApproval('delete');
  assert.deepEqual(withoutTwin(session.decide('haan', false)), { type: 'reask' }, 'deleting needs the word delete');
  assert.deepEqual(withoutTwin(session.decide('haan delete karo', false)), { type: 'answer', approve: true });
  session.clearApproval();
  session.awaitApproval('delete');
  assert.deepEqual(withoutTwin(session.decide('nahi', false)), { type: 'answer', approve: false });
});

test('approval questions are short and speakable', async () => {
  const { approvalQuestion } = await import('../src/voice/shared/wake.ts');
  assert.equal(approvalQuestion({ kind: 'file', operation: 'edit-file', path: '/a/src/cart.js' }), 'cart.js mein badlaav ready hai, screen par dekh lijiye. Apply karun?');
  assert.equal(approvalQuestion({ kind: 'command', command: 'git push origin dev' }), 'Ye command chalaun: git push origin dev?');
  assert.match(approvalQuestion({ kind: 'file', operation: 'delete', path: '/a/old.txt' }), /haan, delete karo/);
});

// Real whisper large-v3-turbo (--language hi) transcripts of Hindi and Hinglish speech.
test('Devanagari transcripts: wake phrase, yes/no, delete confirmation, and stop', async () => {
  const { classifyYesNo, confirmsDeletion, matchWakePhrase, VoiceSession } = await import('../src/voice/shared/wake.ts');
  assert.equal(romanize('व्योमारा'), 'vyomaaraa');
  assert.deepEqual(wakeCommand('नमस्ति वियोमारा, मेरा प्रोजेक्ट वियेस कोड में खोलो.'), { command: 'मेरा प्रोजेक्ट वियेस कोड में खोलो.' });
  assert.deepEqual(wakeCommand('व्योम, क्रोम खोलो'), { command: 'क्रोम खोलो' });
  assert.equal(matchWakePhrase('कार्ट का बढ़ फिक्स करो और टेस्ट चला के वेरिफाइ करो.'), undefined);
  for (const yes of ['हाँ, कर दो', 'हाँ, अपलाई कादू?', 'Huh, apply cardo.', 'Yes, let\'s do it.']) assert.equal(classifyYesNo(yes), 'yes', yes);
  for (const no of ['नहीं, रहने दो.', 'नहीन, रहने दू?', 'No, let it be.', 'मत करो']) assert.equal(classifyYesNo(no), 'no', no);
  assert.equal(confirmsDeletion('हाँ, डिलीट कर दो'), true);
  assert.equal(confirmsDeletion('हाँ'), false);
  const session = new VoiceSession();
  session.extend();
  assert.deepEqual(withoutTwin(session.decide('रुको', true)), { type: 'cancel' });
});

test('each assistant keeps one voice, preferring Enhanced versions', async () => {
  const { voiceFor } = await import('../src/engines/tts/mac-speech.ts');
  const installed = new Set(['Lekha', 'Tara', 'Rishi', 'Aman', 'Samantha']);
  // The owner's choice: Aman for Vyom, Lekha for Vyomara.
  assert.equal(await voiceFor('female', installed), 'Lekha');
  assert.equal(await voiceFor('male', installed), 'Aman');
  assert.equal(await voiceFor('male', new Set(['Rishi'])), 'Rishi');
  assert.equal(await voiceFor('female', new Set(['Lekha', 'Lekha (Enhanced)'])), 'Lekha (Enhanced)');
  assert.equal(await voiceFor('male', new Set(['Samantha'])), undefined);
});

// Heard through the real microphone in the app: macOS saying "Hello Vyomara", and room noise.
test('real-microphone transcripts: Devanagari greeting before the name, and noise hallucinations', () => {
  assert.deepEqual(wakeCommand('आलो वायोमरा'), { command: '' });
  assert.deepEqual(wakeCommand('आलो वायोमरा, कैलकुलेटर खोलो'), { command: 'कैलकुलेटर खोलो' });
  assert.deepEqual(wakeCommand('ok Vyom open Chrome'), { command: 'open Chrome' });
  assert.equal(matchWakePhrase('so what are we doing for lunch'), undefined);
  assert.equal(matchWakePhrase('yesterday we visited the museum'), undefined);
  assert.equal(matchWakePhrase('लड़ लड़ लड़ लड़'), undefined);
  assert.equal(isLikelyNoise('लड़ लड़ लड़ लड़'), true);
  assert.equal(isLikelyNoise('Thank you.'), true);
  assert.equal(isLikelyNoise('हाँ, कर दो'), false);
  assert.equal(isLikelyNoise('Hello Vyomara, open Chrome'), false);
});

test('an open conversation needs no wake phrase and ends on a goodbye', () => {
  const session = new VoiceSession(30_000, () => 0);
  assert.deepEqual(withoutTwin(session.decide('VS Code kholo', false)), { type: 'ignore' });
  session.setOpen(true);
  assert.deepEqual(withoutTwin(session.decide('VS Code kholo', false)), { type: 'submit', text: 'VS Code kholo' });
  assert.deepEqual(withoutTwin(session.decide('Okay, bas.', false)), { type: 'end' });
  assert.deepEqual(withoutTwin(session.decide('बस', false)), { type: 'end' });
  // Heard through the real microphone for "okay bas".
  assert.deepEqual(withoutTwin(session.decide('Okay, bass.', false)), { type: 'end' });
  assert.deepEqual(withoutTwin(session.decide('Okay, bus. so', false)), { type: 'end' });
  // "bas" inside a request is not a goodbye, and a goodbye does not end a running task.
  assert.deepEqual(withoutTwin(session.decide('bas ek file aur bana do', false)), { type: 'submit', text: 'bas ek file aur bana do' });
  assert.deepEqual(withoutTwin(session.decide('bye', true)), { type: 'ignore' });
  // While a task runs, room talk is not queued; "ruko" and a named request still work.
  assert.deepEqual(withoutTwin(session.decide('aur ek kaam karo', true)), { type: 'ignore' });
  assert.deepEqual(withoutTwin(session.decide('ruko', true)), { type: 'cancel' });
  assert.deepEqual(withoutTwin(session.decide('Vyom, Chrome bhi kholo', true)), { type: 'queue', text: 'Chrome bhi kholo' });
  session.setOpen(false);
  assert.deepEqual(withoutTwin(session.decide('Chrome kholo', false)), { type: 'ignore' });
});

test('everyday words that sound like Vyom do not wake it', () => {
  for (const phrase of ['bye', 'okay bye', 'why', 'boy']) assert.equal(matchWakePhrase(phrase), undefined, phrase);
  assert.deepEqual(wakeCommand('Vyom, Chrome kholo'), { command: 'Chrome kholo' });
});

test('doubled noise words are dropped but doubled answers are kept', () => {
  assert.equal(isLikelyNoise('झाल झाल'), true);
  assert.equal(isLikelyNoise('um'), true);
  assert.equal(isLikelyNoise('Hmm.'), true);
  assert.equal(isLikelyNoise('haan haan'), false);
  assert.equal(isLikelyNoise('nahi nahi'), false);
});

test('goodbyes are recognised in the spellings whisper uses', () => {
  for (const phrase of ['bas', 'Okay, boss.', 'Oke, bas.', 'Okay, bus.', 'theek hai bas karo', 'बस']) assert.equal(isGoodbye(phrase), true, phrase);
  for (const phrase of ['bas ek file aur bana do', 'bus stand kahan hai', 'Chrome kholo']) assert.equal(isGoodbye(phrase), false, phrase);
});

test('Devanagari is read in Roman letters by the male voice', () => {
  assert.equal(romanForSpeech('ठीक है, VS Code खोल दिया। अब क्या करूँ?'), 'theek hai, VS Code khol diya. ab kya karoon?');
  assert.equal(romanForSpeech('Apply karun?'), 'Apply karun?');
});

test('undo requests are recognised in English, Hinglish and Hindi', async () => {
  const { isUndoRequest } = await import('../src/voice/shared/wake.ts');
  for (const text of ['undo', 'Undo karo', 'undo kar do.', 'revert the last change', 'Please undo that', 'badlaav wapas karo', 'pichla change wapas kar do', 'अनडू करो', 'बदलाव वापस करो']) {
    assert.equal(isUndoRequest(text), true, text);
  }
  for (const text of ['undo the rename in cart.js and add tests', 'how do I undo a git commit?', 'wapas aao', 'Chrome kholo']) {
    assert.equal(isUndoRequest(text), false, text);
  }
});


test('the twin called by name is reported, so that twin answers', () => {
  assert.equal(matchWakePhrase('Vyomara, Chrome kholo')?.twin, 'vyomara');
  assert.equal(matchWakePhrase('Vyom, test chala do')?.twin, 'vyom');
  assert.equal(matchWakePhrase('Hai, Vyomara, sun rahi ho')?.twin, 'vyomara');
  assert.equal(matchWakePhrase('View test chala do')?.twin, 'vyom', '"View" before a Hinglish request is Vyom');
  assert.equal(matchWakePhrase('View the logs in the terminal'), undefined, 'English "view" is not the name');
  const session = new VoiceSession();
  assert.deepEqual(session.decide('Vyomara, aaj ka mausam batao', false), { type: 'submit', text: 'aaj ka mausam batao', twin: 'vyomara' });
  assert.deepEqual(session.decide('Hello Vyom', false), { type: 'greet', twin: 'vyom' });
});

test('misheard forms of the names are fixed before the wake check (from a multi-voice test)', async () => {
  const { polishTranscript } = await import('../src/engines/stt/whisper-server.ts');
  const wake = (heard: string) => matchWakePhrase(polishTranscript(heard));
  for (const heard of ['Viyo maara, aaj ka mausam batao?', 'Hai, vya maara, sun rahi ho.', 'Vyohmaara, kram kholo.', 'Vaayomara, Chrome kolo.', 'Haveno maara, sun rahi ho.', 'Yah vyaamaara, sun rahi ho.'])
    assert.equal(wake(heard)?.twin, 'vyomara', heard);
  assert.equal(wake('Viyo maara, aaj ka mausam batao?')?.command, 'aaj ka mausam batao?', 'the name is not split into "Vyom maara"');
  for (const heard of ['Vyon test chala do.', 'Voom test chala do.', 'Vyaan test chalaadoo.'])
    assert.equal(wake(heard)?.twin, 'vyom', heard);
});
