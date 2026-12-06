/** Check before speak (spec §4.2): clause buffering, flushing, and vetoes in core/text/vetted-stream. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { clauseCut, VettedStream } from '../src/core/text/vetted-stream.ts';

test('streamed text is forwarded clause by clause, the tail only on flush', async () => {
  const out: string[] = [];
  const drafts: string[] = [];
  const stream = new VettedStream(text => out.push(text), draft => { drafts.push(draft); return true; });
  stream.push('Haan ');
  stream.push('bilkul. Kal ');
  assert.deepEqual(out, ['Haan bilkul.']);
  stream.push('milte hain');
  assert.deepEqual(out, ['Haan bilkul.']);
  assert.equal(await stream.flush(), true);
  assert.deepEqual(out, ['Haan bilkul.', ' Kal milte hain']);
  // The vetter sees the whole draft so far, so a secret split across clauses is still caught.
  assert.deepEqual(drafts, ['Haan bilkul.', 'Haan bilkul. Kal milte hain']);
});

test('a long clause ends at a comma after a few words, and a run with no boundary is cut at a space', () => {
  assert.equal(clauseCut('Arre, kya'), undefined);
  assert.equal(clauseCut('one two three four five six, seven'), 'one two three four five six,'.length);
  assert.equal(clauseCut('Line one\nline two'), 'Line one\n'.length);
  const long = `${'word '.repeat(40)}`.trim();
  const cut = clauseCut(long, 6, 50);
  assert.ok(cut !== undefined && cut <= 51 && long[cut - 1] === ' ');
});

test('a refused clause is not forwarded, and nothing after it is', async () => {
  const out: string[] = [];
  let vetoes = 0;
  const stream = new VettedStream(
    text => out.push(text),
    draft => !/Goa/u.test(draft),
    { onVeto: () => { vetoes += 1; } },
  );
  stream.push('Namaste. Aapka Goa plan hai. Aur ');
  stream.push('kuch? Sab theek.');
  assert.equal(await stream.flush(), false);
  assert.deepEqual(out, ['Namaste.']);
  assert.equal(stream.vetoed, true);
  assert.equal(vetoes, 1);
});

test('an async vetter keeps the order, and one that throws refuses (fail closed)', async () => {
  const out: string[] = [];
  const slow = new VettedStream(text => out.push(text), async draft => {
    await new Promise(resolve => setTimeout(resolve, draft.length % 3));
    return true;
  });
  slow.push('One. Two. Three. ');
  slow.push('Four.');
  assert.equal(await slow.flush(), true);
  assert.equal(out.join(''), 'One. Two. Three. Four.');

  const shown: string[] = [];
  const broken = new VettedStream(text => shown.push(text), () => { throw new Error('index unavailable'); });
  broken.push('Hello there. ');
  assert.equal(await broken.flush(), false);
  assert.deepEqual(shown, []);
});

test('whitespace between clauses passes without a check', async () => {
  const drafts: string[] = [];
  const out: string[] = [];
  const stream = new VettedStream(text => out.push(text), draft => { drafts.push(draft); return true; });
  stream.push('Done.\n\n');
  await stream.flush();
  assert.equal(out.join(''), 'Done.\n\n');
  assert.equal(drafts.length, 1);
});
