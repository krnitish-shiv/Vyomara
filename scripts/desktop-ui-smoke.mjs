import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

if (process.platform !== 'darwin' || process.arch !== 'arm64') {
  throw new Error('The desktop UI smoke test requires macOS on Apple Silicon.');
}

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const temporaryRoot = mkdtempSync(join(tmpdir(), 'vyomara-desktop-ui-smoke-'));
const debugPortProbe = createServer();
await new Promise((resolveListen, rejectListen) => {
  debugPortProbe.once('error', rejectListen);
  debugPortProbe.listen(0, '127.0.0.1', resolveListen);
});
const address = debugPortProbe.address();
if (!address || typeof address === 'string') throw new Error('A local debug port could not be allocated.');
const debugPort = address.port;
await new Promise((resolveClose, rejectClose) => {
  debugPortProbe.close(error => error ? rejectClose(error) : resolveClose());
});

// An unfinished task from an "earlier run", so the continue card shows in Activity (padaav 0 ledger).
{
  const { DatabaseSync } = await import('node:sqlite');
  const { mkdirSync } = await import('node:fs');
  mkdirSync(join(temporaryRoot, 'app-data'), { recursive: true, mode: 0o700 });
  const ledger = new DatabaseSync(join(temporaryRoot, 'app-data', 'tasks.db'));
  ledger.exec(`CREATE TABLE IF NOT EXISTS task (
    id TEXT PRIMARY KEY, twin TEXT NOT NULL, request TEXT NOT NULL, session_id TEXT,
    created_at TEXT NOT NULL, state TEXT NOT NULL,
    facts_given TEXT, facts_to_lookup TEXT, facts_to_derive TEXT, guesses TEXT,
    plan TEXT, replans INTEGER NOT NULL DEFAULT 0, stall_count INTEGER NOT NULL DEFAULT 0,
    budget TEXT, spent TEXT NOT NULL DEFAULT '{"toolCalls":0,"wallSeconds":0}')`);
  ledger.prepare('INSERT INTO task (id, twin, request, created_at, state) VALUES (?, ?, ?, ?, ?)')
    .run('7d1f0c52-3a0e-4f7e-9a51-2f4f3c6a9b10', 'vyom', 'Fix the failing cart test', '2026-01-01T00:00:00.000Z', 'working');
  ledger.close();
  // A secret in Vyom's vault, kept from Vyomara, so the Memories panel shows vaults. Vyom (the
  // default twin) may know it, so his chats stream unvetted below (spec §4.2 check before speak).
  const memory = new DatabaseSync(join(temporaryRoot, 'app-data', 'memory.db'));
  memory.exec(`CREATE TABLE IF NOT EXISTS memory_item (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, owner TEXT NOT NULL, subject TEXT NOT NULL, visibility TEXT NOT NULL,
    heard_by TEXT NOT NULL, source TEXT NOT NULL, secret_from TEXT, text TEXT NOT NULL, text_raw TEXT, keywords TEXT,
    importance INTEGER NOT NULL, valence REAL, project TEXT, valid_from TEXT, valid_to TEXT,
    learned_at TEXT NOT NULL, last_accessed_at TEXT, access_count INTEGER NOT NULL DEFAULT 0,
    supersedes_id TEXT, derived_from_ids TEXT,
    user_pinned INTEGER NOT NULL DEFAULT 0, user_hidden INTEGER NOT NULL DEFAULT 0, deleted_at TEXT);
    CREATE TABLE IF NOT EXISTS memory_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  memory.prepare(`INSERT INTO memory_item (id, kind, owner, subject, visibility, heard_by, source, secret_from, text, importance, learned_at)
    VALUES ('m1', 'fact', 'vyom', 'user', 'private', '["vyom"]', 'user_said', '["vyomara"]', 'The user is planning a surprise gift for Vyomara.', 7, '2026-11-01T00:00:00.000Z')`).run();
  // Vyom's nightly diary entry (spec §4.5): private to him, shown only in Yaad-khana's Diary view.
  memory.prepare(`INSERT INTO memory_item (id, kind, owner, subject, visibility, heard_by, source, text, importance, learned_at, derived_from_ids)
    VALUES ('d1', 'diary', 'vyom', 'vyom', 'private', '["vyom"]', 'reflection', '2026-11-01. Aaj ka din: ek baat yaad rahi, jo main sambhal kar rakh raha hoon.', 4, '2026-11-01T22:00:00.000Z', '["m1"]')`).run();
  memory.close();
}

const child = spawn(
  resolve(projectRoot, 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'),
  [
    `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${join(temporaryRoot, 'electron-profile')}`,
    resolve(projectRoot, 'out/main/index.js'),
  ],
  {
    cwd: projectRoot,
    env: {
      // Editors such as VS Code set ELECTRON_RUN_AS_NODE, which makes Electron reject app flags.
      // The cloud helper's key and switch are dropped too: the panel must show "off, no key" and no cloud call may happen.
      ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !['ELECTRON_RUN_AS_NODE', 'COARENA_API_KEY', 'VYOM_CLOUD_HELPER'].includes(key))),
      VYOM_PROVIDER: 'placeholder',
      // Motion checks must not depend on which app is in front.
      VYOMARA_KEEP_ANIMATIONS: '1',
      VYOM_DATA_DIR: join(temporaryRoot, 'app-data'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);

let processOutput = '';
child.stdout.on('data', chunk => { processOutput = (processOutput + chunk).slice(-4_000); });
child.stderr.on('data', chunk => { processOutput = (processOutput + chunk).slice(-4_000); });

let socket;
let nextMessageId = 0;
const pending = new Map();
const checks = [];

function assert(condition, message) {
  if (!condition) throw new Error(`FAIL: ${message}`);
  checks.push(message);
}

async function waitFor(operation, description, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Electron exited while ${description}: ${processOutput}`);
    }
    const result = await operation();
    if (result) return result;
    await delay(100);
  }
  throw new Error(`Timed out while ${description}: ${processOutput}`);
}

async function send(method, params = {}) {
  const id = ++nextMessageId;
  return new Promise((resolveResponse, rejectResponse) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      const request = method === 'Runtime.evaluate' ? ` (${params.expression})` : '';
      rejectResponse(new Error(`DevTools request timed out: ${method}${request}`));
    }, 10_000);
    pending.set(id, {
      resolve: response => {
        clearTimeout(timer);
        resolveResponse(response);
      },
      reject: error => {
        clearTimeout(timer);
        rejectResponse(error);
      },
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

/** With VYOMARA_SMOKE_SHOTS=<dir>, saves a PNG of the window there (for looking at a screen by eye). */
async function shot(name) {
  const directory = process.env.VYOMARA_SMOKE_SHOTS;
  if (!directory) return;
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync: write } = await import('node:fs');
  write(join(directory, `${name}.png`), Buffer.from(data, 'base64'));
}

async function evaluate(expression) {
  const response = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (response.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
  }
  return response.result?.value;
}

async function clickButton(label) {
  const clicked = await evaluate(`(() => {
    const button = [...document.querySelectorAll('button')]
      .find(candidate => candidate.innerText.trim().endsWith(${JSON.stringify(label)}));
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`);
  if (!clicked) throw new Error(`Could not click enabled button "${label}".`);
}

async function typeText(text) {
  await send('Input.insertText', { text });
}

async function pressKey(key, code, windowsVirtualKeyCode) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
}


try {
  const target = await waitFor(async () => {
    try {
      const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      if (!response.ok) return undefined;
      const targets = await response.json();
      return targets.find(candidate => candidate.type === 'page' && candidate.webSocketDebuggerUrl && !String(candidate.url).includes('#pip'));
    } catch {
      return undefined;
    }
  }, 'waiting for Electron DevTools');

  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolveOpen, rejectOpen) => {
    socket.addEventListener('open', resolveOpen, { once: true });
    socket.addEventListener('error', rejectOpen, { once: true });
  });
  socket.addEventListener('message', event => {
    const response = JSON.parse(event.data);
    if (!response.id) return;
    const waiter = pending.get(response.id);
    if (!waiter) return;
    pending.delete(response.id);
    if (response.error) waiter.reject(new Error(response.error.message));
    else waiter.resolve(response.result);
  });

  await waitFor(
    async () => (await evaluate('document.body?.innerText ?? ""')).includes('Placeholder · no model'),
    'waiting for the desktop shell',
  );
  const voiceCapabilities = await evaluate(`(async () => ({
    speechSynthesis: typeof window.speechSynthesis === 'object',
    localVoices: window.speechSynthesis?.getVoices().filter(voice => voice.localService).length ?? 0,
    speechSetup: await window.vyomara.getSpeechSetupStatus(),
  }))()`);
  console.log(`Electron voice capabilities: ${JSON.stringify(voiceCapabilities)}`);
  assert(
    voiceCapabilities.speechSetup.listeningEnabled === false,
    'startup does not enable microphone capture without a saved user preference',
  );
  // First run: the twins introduce themselves (who, that they are AI, privacy, mic test).
  const intro = await waitFor(async () => (await evaluate(`document.querySelector('.onboarding')?.textContent ?? ''`)) || undefined, 'the first-run introduction');
  assert(
    intro.includes('STEP 1 OF 4') && intro.includes('Main Vyom hoon') && intro.includes('AI twins') &&
      await evaluate(`document.activeElement?.id === 'onboarding-title'`),
    'a fresh install opens with both twins introducing themselves, focus on the heading',
  );
  // Voice is best effort in the smoke; turn it off so the steps do not wait on speech.
  await evaluate(`[...document.querySelectorAll('.onboarding button')].find(button => button.textContent === 'Voice on').click()`);
  const nextStep = async expected => {
    await evaluate(`[...document.querySelectorAll('.onboarding button')].find(button => button.textContent === 'Next').click()`);
    return waitFor(async () => {
      const text = await evaluate(`document.querySelector('.onboarding')?.textContent ?? ''`);
      return text.includes(expected) ? text : undefined;
    }, expected);
  };
  const aiStep = await nextStep('STEP 2 OF 4');
  const privacyStep = await nextStep('STEP 3 OF 4');
  const micStep = await nextStep('STEP 4 OF 4');
  assert(
    aiStep.includes('They are AI, not people') && privacyStep.includes('isi Mac par') && privacyStep.includes('The cloud helper stays off'),
    'the introduction says plainly that the twins are AI and that data stays on the Mac',
  );
  assert(
    micStep.includes('Test the microphone') && await evaluate(`document.querySelector('.onboarding [role="meter"]') !== null`),
    'the last step offers a microphone test with a level meter',
  );
  await shot('onboarding');
  await evaluate(`[...document.querySelectorAll('.onboarding button')].find(button => button.textContent === 'Get started').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('.onboarding') === null`)) || undefined, 'the introduction to close');
  assert(await evaluate('window.vyomara.getOnboardingDone()'), 'finishing the introduction is remembered, so it shows only once');
  assert(
    await evaluate(`Boolean(document.querySelector('nav[aria-label="Main navigation"]') &&
      document.querySelector('aside[aria-label="Activity"]') &&
      document.querySelector('.welcome-card'))`),
    'assistant opens with navigation, chat-first welcome, and task activity',
  );
  assert(
    await evaluate(`document.querySelector('.welcome-card .twins-hero') !== null && document.querySelector('.welcome-card .twins-hero').style.position === ''`),
    'the welcome has the twins above the intro (shown when there is room)',
  );
  assert(
    await evaluate(`Boolean(!document.querySelector('.window-lights') &&
      document.querySelector('.topbar .brand-mark svg') &&
      !document.querySelector('.side-nav .brand'))`),
    'the top-left Vyomara logo remains without a duplicate brand in the sidebar',
  );
  assert(
    await evaluate(`(() => {
      const logo = document.querySelector('.topbar-wordmark');
      return logo?.tagName === 'IMG' &&
        logo.getAttribute('alt') === 'Vyomara' &&
        logo.complete &&
        logo.naturalWidth > 500 &&
        getComputedStyle(logo.parentElement?.querySelector('small')).display === 'none' &&
        document.querySelector('.welcome-brand-line')?.textContent === 'AI Twins. One Orbit. Your Control.';
    })()`),
    'welcome screen displays the brand tagline prominently once, not under the logo',
  );
  assert(
    await evaluate(`document.querySelector('.welcome-intro .welcome-kicker')?.textContent === 'YOUR PERSONAL AI ASSISTANT' &&
      document.querySelector('.welcome-intro h2')?.textContent === 'Tell Vyom what you need.' &&
      document.querySelector('.welcome-copy')?.textContent.includes('Vyom keeps you in control and shows its work') &&
    document.querySelector('.welcome-card .voice-orbit-status')?.classList.contains('visually-hidden') &&
    !document.querySelector('.welcome-card .voice-orbit-status')?.textContent.includes('Tap the orb') &&
    document.querySelector('.welcome-card .voice-orb-button') &&
    document.querySelectorAll('.welcome-card .voice-waveform').length === 2`),
    'welcome screen pairs its intro copy with the logo orb and paired waveforms',
  );
  assert(
    await evaluate(`(() => {
      const orb = document.querySelector('.welcome-card .voice-orb-button');
      const orbMark = orb?.querySelector('.voice-orb-mark svg');
      const current = orb?.querySelector('.voice-orb-current');
      const twins = [...(orb?.querySelectorAll('.orb-scene .twin') ?? [])];
      const logoWave = document.querySelector('.topbar .brand-mark .mark-wave-bar');
      return Boolean(logoWave && orbMark?.querySelector('.mark-wave-bar') &&
        current &&
        getComputedStyle(orb, '::after').display === 'none' &&
        twins.length === 2 &&
        twins.every(twin => getComputedStyle(twin).animationName.startsWith('twin-path')) &&
        getComputedStyle(twins[0]).animationDelay !== getComputedStyle(twins[1]).animationDelay &&
        orb.querySelectorAll('.twin-active').length === 1 &&
        orb.querySelectorAll('.twin-trail').length === 2 &&
        !orbMark.querySelector('rect[rx="18"]') &&
        !orb?.querySelector('.voice-orb-mic') &&
        getComputedStyle(logoWave).animationName === 'mark-wave' &&
        getComputedStyle(orbMark.querySelector('.mark-wave-bar')).animationName === 'mark-wave' &&
        getComputedStyle(current).animationName === 'inner-current-spin');
    })()`),
    'the center orb carries the twin planets (Vyom, Vyomara) with trails on one orbit, the chosen one ringed',
  );
  const firstCurrentTransform = await evaluate(
    `getComputedStyle(document.querySelector('.welcome-card .voice-orb-current')).transform`,
  );
  await delay(350);
  assert(
    await evaluate(
      `getComputedStyle(document.querySelector('.welcome-card .voice-orb-current')).transform !== ${JSON.stringify(firstCurrentTransform)}`,
    ),
    'a thin luminous current moves in a separate loop inside the larger orb',
  );
  const twinPositions = () => evaluate(
    `JSON.stringify([...document.querySelectorAll('.welcome-card .orb-scene .twin')].map(twin => getComputedStyle(twin).offsetDistance))`,
  );
  const firstTwinPositions = await twinPositions();
  await delay(350);
  assert(
    await twinPositions() !== firstTwinPositions,
    'the twin satellites travel their shared orbit around the orb',
  );
  // The assistant introduces itself aloud on launch (the waveform moves while it
  // speaks); stop it, then the waveform must rest.
  await waitFor(
    () => evaluate(`[...document.querySelectorAll('.voice-waveform i')].some(bar => getComputedStyle(bar).animationName !== 'none')`),
    'the launch greeting to start',
    4_000,
  ).catch(() => undefined);
  await evaluate('window.vyomara.stopSpeaking()');
  await waitFor(
    () => evaluate(`[...document.querySelectorAll('.voice-waveform i')].every(bar => getComputedStyle(bar).animationName === 'none')`),
    'the launch greeting to stop',
    5_000,
  ).catch(() => undefined);
  assert(
    await evaluate(`(() => [...document.querySelectorAll('.voice-waveform i')].every(bar =>
      getComputedStyle(bar).animationName === 'none'))()`),
    'side waveform bars stay still before voice listening starts',
  );
  // Vyomara pauses animations while its window is in the background, and a
  // test launched from a terminal starts behind it: bring the window forward.
  try {
    execFileSync('/usr/bin/osascript', ['-e', 'tell application id "com.github.Electron" to activate'], { timeout: 5_000 });
    await delay(600);
  } catch {
    // Without Apple Events the motion checks below can fail on an unfocused window.
  }
  const firstWaveformTransforms = await evaluate(`(() => {
    const orbit = document.querySelector('.welcome-card .voice-orbit');
    orbit.classList.add('voice-orbit-listening');
    return JSON.stringify([...orbit.querySelectorAll('.voice-waveform i')].map(bar => getComputedStyle(bar).transform));
  })()`);
  assert(
    await evaluate(`(() => [...document.querySelectorAll('.voice-waveform i')].every(bar =>
      getComputedStyle(bar).animationName === 'voice-wave'))()`),
    'both side waveforms animate only in the listening state',
  );
  await delay(350);
  assert(
    await evaluate(
      `JSON.stringify([...document.querySelectorAll('.welcome-card .voice-waveform i')].map(bar => getComputedStyle(bar).transform)) !== ${JSON.stringify(firstWaveformTransforms)}`,
    ),
    'both side waveforms visibly move while listening',
  );
  await evaluate(`document.querySelector('.welcome-card .voice-orbit').classList.remove('voice-orbit-listening')`);
  const idleTwins = await twinPositions();
  await delay(350);
  assert(
    await twinPositions() !== idleTwins,
    'the twin planets keep travelling their orbit when not listening',
  );
  assert(
    await evaluate(`document.documentElement.scrollHeight <= document.documentElement.clientHeight &&
      document.body.scrollHeight <= document.body.clientHeight &&
      document.querySelector('.message-list').scrollHeight <= document.querySelector('.message-list').clientHeight`),
    'the app fits the viewport and keeps conversation scrolling inside the message list',
  );
  const scrollbarLayout = await evaluate(`(() => {
      const list = document.querySelector('.message-list');
      const content = document.querySelector('.message-list-content');
      const conversation = document.querySelector('.conversation');
      const conversationStyle = getComputedStyle(conversation);
      const dividerEdge = conversation.getBoundingClientRect().right -
        Number.parseFloat(conversationStyle.borderRightWidth);
      const listStyle = getComputedStyle(list);
      const welcome = document.querySelector('.welcome-card').getBoundingClientRect();
      const listBounds = list.getBoundingClientRect();
      const contentBounds = content.getBoundingClientRect();
      const contentStyle = getComputedStyle(content);
      const contentCenter = contentBounds.left + Number.parseFloat(contentStyle.paddingLeft) +
        (contentBounds.width - Number.parseFloat(contentStyle.paddingLeft) -
          Number.parseFloat(contentStyle.paddingRight)) / 2;
      return {
        overflowY: listStyle.overflowY,
        overflowX: listStyle.overflowX,
        scrollbarWidth: listStyle.scrollbarWidth,
        webkitWidth: getComputedStyle(list, '::-webkit-scrollbar').width,
        listPaddingRight: listStyle.paddingRight,
        contentPaddingRight: getComputedStyle(content).paddingRight,
        contentWidth: content.getBoundingClientRect().width,
        listClientWidth: list.clientWidth,
        welcomeCenter: welcome.left + welcome.width / 2,
        contentCenter,
        listCenter: listBounds.left + listBounds.width / 2,
        listRight: list.getBoundingClientRect().right,
        dividerEdge,
      };
    })()`);
  assert(
    scrollbarLayout.overflowY === 'auto' &&
      scrollbarLayout.overflowX === 'hidden' &&
      scrollbarLayout.scrollbarWidth === 'thin' &&
      scrollbarLayout.webkitWidth === '2px' &&
      Number.parseFloat(scrollbarLayout.listPaddingRight) === 0 &&
      Number.parseFloat(scrollbarLayout.contentPaddingRight) > 20 &&
      Math.abs(scrollbarLayout.listRight - scrollbarLayout.dividerEdge) < 1 &&
      Math.abs(scrollbarLayout.contentWidth - scrollbarLayout.listClientWidth) < 1 &&
      Math.abs(scrollbarLayout.welcomeCenter - scrollbarLayout.contentCenter) < 1,
    `the 2px scrollbar aligns to the divider while the welcome content stays centered: ${JSON.stringify(scrollbarLayout)}`,
  );
  assert(
    await evaluate(`document.getElementById('prompt')?.placeholder === 'Message Vyom…' &&
      document.querySelector('.welcome-card .voice-orbit-status')?.classList.contains('visually-hidden') &&
      !document.querySelector('.composer-footer > span') &&
      document.querySelector('.privacy-note')?.classList.contains('visually-hidden')`),
    'empty chat accepts a typed or spoken message without a greeting barrier',
  );
  assert(
    await evaluate(`(() => {
      const button = document.querySelector('.welcome-card .voice-orb-button');
      return button?.type === 'button' &&
        button.getAttribute('aria-pressed') === 'false' &&
        button.getAttribute('aria-label')?.includes('listening') &&
        button.disabled === !${JSON.stringify(voiceCapabilities.speechSetup.runtimeAvailable)} &&
        getComputedStyle(button).cursor === (button.disabled ? 'not-allowed' : 'pointer') &&
        getComputedStyle(button).touchAction === 'manipulation';
    })()`),
    'welcome orb is a tactile, accessible button for safe offline voice listening',
  );
  const orbBounds = await evaluate(`(() => {
    const { x, y, width, height } = document.querySelector('.welcome-card .voice-orb-button').getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  })()`);
  await send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: orbBounds.x,
    y: orbBounds.y,
  });
  assert(
    await evaluate(`(() => {
      const button = document.querySelector('.welcome-card .voice-orb-button');
      return button.matches(':hover') &&
        getComputedStyle(button).transform !== 'none' &&
        getComputedStyle(button, '::before').boxShadow !== 'none';
    })()`),
    'orb gives clear visual feedback when hovered like an interactive button',
  );
  // The send button settles a moment after the welcome renders, so wait for it rather than sampling once.
  assert(
    await waitFor(async () => (await evaluate(`(() => {
      const microphone = document.querySelector('.composer .voice-input-button');
      const send = document.querySelector('.composer .send-button');
      return microphone?.type === 'button' &&
        send?.disabled === true &&
        microphone.getAttribute('aria-pressed') === 'false' &&
        microphone.getAttribute('aria-label') === 'Record a message' &&
        microphone.disabled === !${JSON.stringify(voiceCapabilities.speechSetup.runtimeAvailable)} &&
        microphone.getBoundingClientRect().width === 34 &&
        microphone.getBoundingClientRect().height === 34 &&
        document.querySelector('.composer').getBoundingClientRect().height <= 112 &&
        document.querySelector('#prompt').getBoundingClientRect().height <= 92;
    })()`)) || undefined, 'the compact composer').catch(() => false),
    'composer starts compact with the record button and a disabled send button when the message is empty',
  );
  const microphonePosition = await evaluate(`(() => {
    const { x, y, width, height } = document.querySelector('.composer .voice-input-button').getBoundingClientRect();
    return { x, y, width, height };
  })()`);
  assert(
    await evaluate(`document.querySelector('.tool-execution-card')?.innerText.includes('No task running')`),
    'current task panel reports the truthful idle state',
  );
  await evaluate('document.getElementById("prompt").focus()');
  await typeText('Can you help me?');
  assert(
    await evaluate(`(() => {
      const send = document.querySelector('.composer .send-button');
      const microphoneButton = document.querySelector('.composer .voice-input-button');
      if (!send || !microphoneButton || send.disabled) return false;
      const sendBox = send.getBoundingClientRect();
      const microphone = ${JSON.stringify(microphonePosition)};
      const now = microphoneButton.getBoundingClientRect();
      // Record sits above Send in a vertical rail inside the box; neither moves while typing.
      const box = document.querySelector('.composer').getBoundingClientRect();
      return sendBox.width === microphone.width && sendBox.height === microphone.height &&
        Math.abs(now.x - microphone.x) < 1 && Math.abs(now.y - microphone.y) < 1 &&
        Math.abs(sendBox.x - now.x) < 1 && sendBox.y > now.y + now.height - 1 &&
        sendBox.right <= box.right && sendBox.bottom <= box.bottom;
    })()`),
    'typing enables a same-size Send button below the record button, inside the message box',
  );
  assert(
    await evaluate(`document.querySelectorAll('.message-user').length === 0 &&
      !document.querySelector('.pending-state') &&
      document.getElementById('prompt').value === 'Can you help me?'`),
    'typed drafts remain in the composer until explicitly sent',
  );
  await pressKey('Enter', 'Enter', 13);
  await waitFor(
    () => evaluate(`Boolean(document.querySelector('.message-assistant .message-text')?.innerText.length > 0 &&
      document.querySelector('.pending-state'))`),
    'showing the first streamed assistant text before the response completes',
  );
  const firstStreamedText = await evaluate(`document.querySelector('.message-assistant .message-text').innerText`);
  await waitFor(
    () => evaluate(`Boolean(document.querySelector('.message-assistant .message-text')?.innerText !== ${JSON.stringify(firstStreamedText)} &&
      document.querySelector('.pending-state'))`),
    'appending later generated text while the assistant is still responding',
  );
  assert(
    await evaluate(`document.querySelector('.message-assistant .message-text')?.innerText.length > ${firstStreamedText.length} &&
      Boolean(document.querySelector('.pending-state'))`),
    'assistant response grows incrementally while generation remains active',
  );
  await waitFor(
    () => evaluate(`document.querySelector('.message-user .message-text')?.innerText === 'Can you help me?' &&
      document.querySelector('.message-assistant .message-text') &&
      !document.querySelector('.pending-state')`),
    'sending an arbitrary first message and receiving a reply without a greeting',
  );
  assert(
    await evaluate(`document.querySelectorAll('.message-user').length === 1 &&
      !document.querySelector('.session-badge') &&
      !document.querySelector('.conversation-heading') &&
      !document.querySelector('.welcome-intro') &&
      getComputedStyle(document.querySelector('.topbar-brand-copy small')).display !== 'none' &&
      document.querySelector('.topbar-brand-copy small')?.textContent === 'AI Twins. One Orbit. Your Control.' &&
      document.querySelector('.composer .voice-input-button') &&
      document.querySelector('.composer .send-button')?.disabled === true`),
    'first chat keeps only the brand tagline without extra welcome or save-status copy',
  );
  const orbLayout = await evaluate(`(() => {
      const shell = document.querySelector('.app-shell');
      const topbar = document.querySelector('.topbar');
      const workspace = document.querySelector('.workspace');
      const orb = document.querySelector('.topbar-orbit .voice-orb-button');
      const rails = document.querySelectorAll('.orbital-header-rails path');
      if (!shell || !topbar || !workspace || !orb || document.querySelector('.orbital-header-rails-pending')) return null;
      const topbarBounds = topbar.getBoundingClientRect();
      const workspaceBounds = workspace.getBoundingClientRect();
      const conversationBounds = document.querySelector('.conversation').getBoundingClientRect();
      const orbBounds = orb.getBoundingClientRect();
      const railsBounds = document.querySelector('.orbital-header-rails').getBoundingClientRect();
      const rail = rails[0];
      const railStart = rail.getPointAtLength(0);
      const railEnd = rail.getPointAtLength(rail.getTotalLength());
      const railMatrix = rail.getScreenCTM();
      const railStartX = railMatrix.a * railStart.x + railMatrix.c * railStart.y + railMatrix.e;
      const railEndX = railMatrix.a * railEnd.x + railMatrix.c * railEnd.y + railMatrix.e;
      let railCenter = railStart;
      for (let index = 1; index <= 1000; index++) {
        const point = rail.getPointAtLength(rail.getTotalLength() * index / 1000);
        if (point.y > railCenter.y) railCenter = point;
      }
      const railCenterX = railMatrix.a * railCenter.x + railMatrix.c * railCenter.y + railMatrix.e;
      const conversationCenterX = conversationBounds.left + conversationBounds.width / 2;
      const topbarBorderLeft = Number.parseFloat(getComputedStyle(topbar).borderLeftWidth);
      const topbarBorderRight = Number.parseFloat(getComputedStyle(topbar).borderRightWidth);
      const curveGap = railMatrix.b * railCenter.x + railMatrix.d * railCenter.y + railMatrix.f - orbBounds.bottom;
      return {
        active: shell.classList.contains('app-shell-chat-active'),
        welcomeHidden: !document.querySelector('.welcome-card') && !document.querySelector('.welcome-intro') &&
          !document.querySelector('.conversation-heading'),
        railCount: rails.length,
        dividerHidden: getComputedStyle(topbar).borderBottomColor === 'rgba(0, 0, 0, 0)' ||
          Number.parseFloat(getComputedStyle(topbar).borderBottomColor.split(',').at(-1)) === 0,
        orbCentered: Math.abs(orbBounds.left + orbBounds.width / 2 - conversationCenterX) < 1,
        railCentered: Math.abs(railCenterX - conversationCenterX) < 1,
        railSpansHeader: Math.abs(railsBounds.left - (topbarBounds.left + topbarBorderLeft)) < 1 &&
          Math.abs(railsBounds.right - (topbarBounds.right - topbarBorderRight)) < 1 &&
          Math.abs(railStartX - railsBounds.left) < 1 && Math.abs(railEndX - railsBounds.right) < 1,
        curveBelowDivider: railCenter.y > railStart.y,
        curveGap,
        curveNearOrb: curveGap >= 8 && curveGap < 20,
        orbLift: orbBounds.top + orbBounds.height / 2 - (topbarBounds.bottom - 24),
        overlapsWorkspace: orbBounds.bottom > workspaceBounds.top,
        zOrder: [getComputedStyle(topbar).zIndex, getComputedStyle(workspace).zIndex],
      };
    })()`);
  assert(
    Boolean(orbLayout?.active && orbLayout.welcomeHidden && orbLayout.railCount === 1 &&
      orbLayout.dividerHidden && orbLayout.orbCentered && orbLayout.railCentered && orbLayout.curveBelowDivider &&
      orbLayout.railSpansHeader && orbLayout.curveNearOrb &&
      Math.abs(orbLayout.orbLift) <= 1 && orbLayout.overlapsWorkspace &&
      Number(orbLayout.zOrder[0]) > Number(orbLayout.zOrder[1])),
    `the straight divider becomes one centered curve below the orb when chat begins: ${JSON.stringify(orbLayout)}`,
  );
  const originalViewport = await evaluate('({ width: window.innerWidth, height: window.innerHeight })');
  const responsiveCurveResults = [];
  for (const width of [1440, 1024, 800]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height: originalViewport.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const responsiveLayout = await waitFor(
      async () => {
        const layout = await evaluate(`(() => {
        const topbar = document.querySelector('.topbar');
        const orb = document.querySelector('.topbar-orbit .voice-orb-button');
        const rail = document.querySelector('.orbital-header-rails path');
        const svg = document.querySelector('.orbital-header-rails');
        const conversation = document.querySelector('.conversation');
        if (!topbar || !orb || !rail || !svg || !conversation ||
          svg.classList.contains('orbital-header-rails-pending') || window.innerWidth !== ${width}) return null;
        const orbBounds = orb.getBoundingClientRect();
        const conversationBounds = conversation.getBoundingClientRect();
        const svgBounds = svg.getBoundingClientRect();
        const matrix = rail.getScreenCTM();
        const start = rail.getPointAtLength(0);
        const end = rail.getPointAtLength(rail.getTotalLength());
        let deepest = start;
        for (let index = 1; index <= 500; index++) {
          const point = rail.getPointAtLength(rail.getTotalLength() * index / 500);
          if (point.y > deepest.y) deepest = point;
        }
        const centerX = matrix.a * deepest.x + matrix.c * deepest.y + matrix.e;
        const curveY = matrix.b * deepest.x + matrix.d * deepest.y + matrix.f;
        const startX = matrix.a * start.x + matrix.c * start.y + matrix.e;
        const endX = matrix.a * end.x + matrix.c * end.y + matrix.e;
        return {
          width: window.innerWidth,
          geometryMatches: Math.abs(svg.viewBox.baseVal.width - svg.clientWidth) < 1,
          centered: Math.abs(centerX - conversationBounds.left - conversationBounds.width / 2) < 2,
          endpoints: Math.abs(startX - svgBounds.left) < 1 && Math.abs(endX - svgBounds.right) < 1,
          nearOrb: curveY - orbBounds.bottom >= 8 && curveY - orbBounds.bottom < 20,
        };
      })()`);
        return layout?.geometryMatches ? layout : null;
      },
      `waiting for the orb curve at ${width}px`,
    );
    responsiveCurveResults.push(responsiveLayout);
  }
  await send('Emulation.clearDeviceMetricsOverride');
  await waitFor(
    () => evaluate(`window.innerWidth === ${originalViewport.width}`),
    'restoring the original desktop viewport',
  );
  assert(
    responsiveCurveResults.every(layout => layout.centered && layout.endpoints && layout.nearOrb),
    `the responsive curve stays centered and connected at narrow and wide sizes: ${JSON.stringify(responsiveCurveResults)}`,
  );
  await waitFor(
    () => evaluate('document.activeElement?.id === "prompt"'),
    'restoring composer focus after the first response completes',
  );
  assert(
    await evaluate('document.activeElement?.id === "prompt"'),
    'composer focus returns after sending the first message with Enter',
  );
  assert(
    await evaluate(`document.querySelector('.message-user')?.classList.contains('message-user') &&
      document.querySelector('.message-assistant')?.classList.contains('message-assistant')`),
    'chat messages distinguish the user and Vyom in the conversation layout',
  );
  await evaluate('document.getElementById("prompt").focus()');
  await typeText('How are you?');
  await pressKey('Enter', 'Enter', 13);
  await waitFor(
    () => evaluate(`document.querySelectorAll('.message-user').length === 2 &&
      document.querySelectorAll('.message-assistant').length === 2 &&
      !document.querySelector('.pending-state')`),
    'continuing the same chat with a normal follow-up message',
  );
  await waitFor(
    () => evaluate('document.activeElement?.id === "prompt"'),
    'restoring composer focus after the follow-up response completes',
  );
  assert(
    await evaluate('document.activeElement?.id === "prompt"'),
    'composer stays focused after an Enter-submitted follow-up',
  );
  await typeText('Tell me one more thing.');
  await evaluate('document.querySelector(".send-button").click()');
  await waitFor(
    () => evaluate(`document.querySelectorAll('.message-user').length === 3 &&
      document.querySelectorAll('.message-assistant').length === 3 &&
      !document.querySelector('.pending-state')`),
    'sending another chat message with the send button',
  );
  await waitFor(
    () => evaluate('document.activeElement?.id === "prompt"'),
    'restoring composer focus after clicking Send',
  );
  assert(
    await evaluate('document.activeElement?.id === "prompt"'),
    'composer focus returns after clicking Send',
  );
  const composerFocusStyle = await evaluate(`(() => {
    const textarea = document.querySelector('.composer textarea');
    const composer = document.querySelector('.composer');
    return {
      textareaOutline: getComputedStyle(textarea).outlineStyle,
      textareaResize: getComputedStyle(textarea).resize,
      composerBorder: getComputedStyle(composer).borderTopColor,
    };
  })()`);
  assert(
    composerFocusStyle.textareaOutline === 'none' &&
      composerFocusStyle.textareaResize === 'none' &&
      composerFocusStyle.composerBorder !== 'rgb(48, 56, 70)',
    'composer uses one subtle focus treatment without the textarea box or resize handle',
  );
  assert(
    await evaluate(`document.documentElement.scrollHeight <= document.documentElement.clientHeight &&
      document.body.scrollHeight <= document.body.clientHeight`),
    'longer conversations do not create an outer page scrollbar',
  );
  // Reply feedback: 👎 opens a note; the rating and note land in feedback.db as an eval candidate.
  await evaluate(`[...document.querySelectorAll('.message-assistant')].at(-1).querySelector('button[aria-label="Bad reply"]').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('.reply-feedback-note input') !== null`)) || undefined, 'the feedback note');
  await evaluate(`(() => {
    const input = document.querySelector('.reply-feedback-note input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'placeholder reply, not useful');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate(`document.querySelector('.reply-feedback-note button[type="submit"]').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('.reply-feedback-status')?.textContent ?? ''`)).includes('Thanks') || undefined, 'the feedback thanks');
  const { DatabaseSync: FeedbackDatabase } = await import('node:sqlite');
  const feedbackDb = new FeedbackDatabase(join(temporaryRoot, 'app-data', 'feedback.db'));
  const savedFeedback = feedbackDb.prepare("SELECT rating, note, prompt, reply FROM feedback WHERE rating = 'down'").all();
  feedbackDb.close();
  assert(
    savedFeedback.length === 1 && savedFeedback[0].note === 'placeholder reply, not useful' && savedFeedback[0].prompt === 'Tell me one more thing.' && String(savedFeedback[0].reply).includes('Placeholder'),
    '👎 with a note on a reply is saved with its request as an eval candidate',
  );
  assert(await evaluate(`document.activeElement?.getAttribute('aria-label') === 'Bad reply'`), 'sending the note puts focus back on the 👎 button');
  await evaluate(`document.getElementById('prompt').focus()`);
  const farmaanCard = await evaluate(`document.querySelector('aside[aria-label="Activity"] .farmaan-card')?.textContent ?? ''`);
  assert(
    farmaanCard.includes('TASK') && farmaanCard.includes('Tell me one more thing.') && /of \d+ tool calls/u.test(farmaanCard),
    'Activity shows the last task with its budget used',
  );
  assert(
    await evaluate(`document.querySelector('.conversation .twin-stage') === null && document.querySelector('.side-nav .persona-current-name')?.textContent === 'Vyom'`),
    'the assistant picker sits at the top of the sidebar (Vyom), with no stage over the chat',
  );
  if (readdirSync(join(projectRoot, 'src/renderer/src/ui/assets/twins')).filter(name => /^(vyom|vyomara)\.(png|webp|jpg)$/u.test(name)).length === 2) {
    const header = await evaluate(`(() => {
      const twins = [...document.querySelectorAll('.topbar-twins .topbar-twin')].map(item => item.getBoundingClientRect());
      const orb = document.querySelector('.topbar-twins .voice-orbit').getBoundingClientRect();
      const line = document.querySelector('.topbar').getBoundingClientRect().bottom;
      // The artwork fades out at the bottom, so its box may end a little below the line the figure rests on.
      const bases = twins.map(twin => twin.bottom);
      return { display: getComputedStyle(document.querySelector('.topbar-twins')).display, twins: twins.length, left: twins[0]?.right <= orb.left - 30, right: twins[1]?.left >= orb.right + 30, level: Math.abs((twins[0]?.top ?? 0) - (twins[1]?.top ?? 1)) < 1, onLine: bases.every(bottom => bottom - line >= -2 && bottom - line <= 8), names: document.querySelectorAll('.topbar-twins .topbar-twin-name').length };
    })()`);
    assert(header.display === 'flex' && header.twins === 2 && header.left && header.right && header.level && header.onLine && header.names === 0, `in a conversation the twins (no names) stand side by side with the header orb, apart from it, resting on the header line (${JSON.stringify(header)})`);
  }
  if (readdirSync(join(projectRoot, 'src/renderer/src/ui/assets/twins')).filter(name => /^(vyom|vyomara)\.(png|webp|jpg)$/u.test(name)).length === 2) {
    const twinButtons = await evaluate(`[...document.querySelectorAll('.topbar-twins button.topbar-twin')].map(button => [button.getAttribute('title'), button.getAttribute('aria-pressed')])`);
    assert(
      JSON.stringify(twinButtons) === JSON.stringify([['Vyom is talking to you', 'true'], ['Talk to Vyomara', 'false']]),
      `the header twins are buttons, the chosen one pressed (${JSON.stringify(twinButtons)})`,
    );
  }
  await evaluate(`document.querySelector('.side-nav .persona-current').click()`);
  const twinOptions = await waitFor(async () => {
    const names = await evaluate(`[...document.querySelectorAll('#persona-menu .persona-menu-item strong')].map(item => item.textContent)`);
    return names.length === 2 ? names : undefined;
  }, 'the assistant menu');
  assert(twinOptions.join() === 'Vyom,Vyomara', 'the assistant menu lists both twins');
  await pressKey('Escape', 'Escape', 27);
  await waitFor(async () => (await evaluate(`document.querySelector('#persona-menu') === null`)) || undefined, 'the assistant menu to close');
  await shot('main');
  await pressKey('Tab', 'Tab', 9);
  const initialFocus = await evaluate(`({
    outline: getComputedStyle(document.activeElement).outlineStyle,
    width: getComputedStyle(document.activeElement).outlineWidth,
  })`);
  assert(initialFocus.outline === 'solid' && initialFocus.width === '2px', 'keyboard focus has a visible outline');

  assert(
    await evaluate(`document.querySelector('.side-nav .pip-toggle input[role="switch"]')?.getAttribute('aria-label') === 'Show Mini Vyom over other apps'`),
    'the sidebar keeps the Mini Vyom switch at the bottom, above New conversation',
  );
  const railLabels = await evaluate(`[...document.querySelectorAll('.side-nav .side-nav-text')].map(label => label.textContent)`);
  assert(
    JSON.stringify(railLabels) === JSON.stringify(['Activity', 'Conversations', 'Memory', 'Twins', 'Models', 'Permissions', 'Settings', 'New conversation']) &&
      await evaluate(`document.querySelector('.side-nav .sidebar-search') === null`),
    `the sidebar has a button for every page (work, your data, setup), then New conversation at the bottom (${railLabels.join(', ')})`,
  );
  const conversationsButton = `[...document.querySelectorAll('.side-nav .side-nav-item')].find(button => button.textContent.includes('Conversations'))`;
  await evaluate(`${conversationsButton}.click()`);
  await waitFor(() => evaluate('document.getElementById("history-panel") !== null'), 'opening Conversations');
  assert(
    await evaluate('document.activeElement?.textContent.trim() === "Conversations"'),
    'Conversations opens in the right panel with focus on its heading',
  );
  assert(
    await evaluate(`(() => {
      const trigger = ${conversationsButton};
      return trigger?.getAttribute('aria-expanded') === 'true' &&
        trigger.getAttribute('aria-controls') === 'history-panel';
    })()`),
    'the Conversations button exposes expanded state and panel relationship',
  );
  // Pin and rename the open conversation from its card.
  const card = `document.querySelector('#history-panel .history-card-current')`;
  const actions = await evaluate(`[...${card}.querySelectorAll('.history-card-action, .history-card-delete')].map(button => button.getAttribute('title'))`);
  assert(actions.join() === 'Pin to the top,Rename,Delete this conversation', `each conversation can be pinned, renamed or deleted (${actions.join()})`);
  await evaluate(`${card}.querySelector('.history-card-action[title="Pin to the top"]').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#history-panel .history-group-title')?.textContent === 'Pinned'`)) || undefined, 'the pinned group');
  await evaluate(`${card}.querySelector('.history-card-action[title="Rename"]').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#history-panel .history-rename') !== null`)) || undefined, 'the rename box');
  await evaluate(`(() => {
    const input = document.querySelector('#history-panel .history-rename');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Chai plans');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  })()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#history-panel .history-card-current .history-card-title-text')?.textContent === 'Chai plans'`)) || undefined, 'the renamed conversation');
  assert(true, 'pinning moves the conversation under Pinned, and renaming it in place keeps the new name');
  await shot('conversations');
  await evaluate(`${conversationsButton}.focus()`);
  await pressKey('Escape', 'Escape', 27);
  await waitFor(
    () => evaluate(`document.getElementById('history-panel') === null`),
    'closing Conversations with Escape',
  );
  const historyRestoredFocus = await evaluate(`({
    text: document.activeElement?.innerText,
  })`);
  assert(
    historyRestoredFocus.text?.includes('Conversations') === true,
    `Escape restores focus to the Conversations button: ${JSON.stringify(historyRestoredFocus)}`,
  );

  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  const motion = await evaluate(`(() => {
    const element = document.createElement('div');
    element.style.cssText = 'animation-name:pulse;animation-duration:1s;transition-duration:2s;scroll-behavior:smooth';
    document.body.append(element);
    const style = getComputedStyle(element);
    const result = {
      prefers: matchMedia('(prefers-reduced-motion: reduce)').matches,
      animation: style.animationDuration,
      iterations: style.animationIterationCount,
      transition: style.transitionDuration,
      scroll: style.scrollBehavior,
    };
    element.remove();
    return result;
  })()`);
  assert(
    motion.prefers &&
      motion.animation === '1e-05s' &&
      motion.iterations === '1' &&
      motion.transition === '1e-05s' &&
      motion.scroll === 'auto',
    'reduced-motion preference disables animation and smooth scrolling',
  );

  // Spec §13: the chats above were traced; the activity drawer lists them and opens one span tree.
  const traceCount = await waitFor(async () => {
    const count = await evaluate(`(() => {
      const card = document.querySelector('aside[aria-label="Activity"] section[aria-label="Traces"]');
      if (!card) return 0;
      card.querySelector('.trace-refresh').click();
      return card.querySelectorAll('.trace-row').length;
    })()`);
    return count > 0 ? count : undefined;
  }, 'the trace list');
  await evaluate(`document.querySelector('section[aria-label="Traces"] .trace-row').click()`);
  const spanKinds = await waitFor(async () => {
    const kinds = await evaluate(`(() => {
      const list = document.querySelector('section[aria-label="Traces"] .trace-spans');
      return list ? [...list.querySelectorAll('.trace-span-kind')].map(item => item.textContent) : [];
    })()`);
    return kinds.length > 0 ? kinds : undefined;
  }, 'a trace span tree');
  assert(
    traceCount > 0 && spanKinds.includes('door') && spanKinds.includes('route') && spanKinds.includes('model'),
    'the activity drawer lists recent request traces and opens a span tree with door, route and model spans',
  );
  assert(
    await evaluate(`window.vyomara.getTrace('not-a-trace-id').then(() => false, () => true)`),
    'the trace IPC refuses a malformed trace id',
  );
  await evaluate(`document.querySelector('section[aria-label="Traces"] .trace-row').click()`);

  const unfinished = await waitFor(async () => {
    const text = await evaluate(`document.querySelector('.unfinished-task')?.textContent ?? ''`);
    return text.includes('Fix the failing cart test') ? text : undefined;
  }, 'the unfinished-task card');
  assert(
    unfinished.includes('Continue') &&
      await evaluate(`document.querySelector('.conversation .unfinished-task') === null && document.querySelector('aside[aria-label="Activity"] .unfinished-task') !== null`),
    'an unfinished task from an earlier run is offered with Continue in the Activity panel, not as a banner over the chat',
  );
  await evaluate(`document.querySelector('.unfinished-dismiss').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('.unfinished-task') === null`)) || undefined, 'the card to close');
  assert(true, 'dismissing the unfinished task removes its card');

  // Settings: engines (health, mode, memory bar, breakers under Advanced), voices, proactive messages, privacy, introduction.
  await evaluate(`[...document.querySelectorAll('.side-nav-item')].find(button => button.textContent.includes('Settings')).click()`);
  const saltanat = await waitFor(async () => {
    const text = await evaluate(`document.querySelector('#saltanat-panel')?.textContent ?? ''`);
    return text.includes('Ollama') ? text : undefined;
  }, 'the Settings page');
  assert(
    saltanat.includes('Engines') && saltanat.includes('held by models') && saltanat.includes('Proactive messages') && saltanat.includes('Today: 0 of 3') && saltanat.includes('Voices') && saltanat.includes('Mode:') && saltanat.includes('Cloud helper is off') && saltanat.includes('Replay the introduction') &&
      !saltanat.includes('More settings') && !saltanat.includes('Mini window') &&
      await evaluate(`document.querySelector('#saltanat-panel details.saltanat-advanced .saltanat-breakers') !== null && document.activeElement?.textContent === 'Settings'`),
    'Settings shows Ollama health, the mode, the memory bar, breakers under Advanced, voices, proactive messages (0 of 3 today), privacy and the introduction (no duplicate links or Mini switch), focus on its heading',
  );
  await shot('saltanat');
  // Activity is the default panel: its chip closes the open page and shows it.
  const activityChip = `[...document.querySelectorAll('.side-nav .side-nav-item')].find(button => button.textContent.includes('Activity'))`;
  assert(await evaluate(`!${activityChip}.classList.contains('side-nav-item-active')`), 'while Settings is open the Activity chip is not highlighted');
  await evaluate(`${activityChip}.click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#saltanat-panel') === null && document.querySelector('aside[aria-label="Activity"]') !== null && ${activityChip}.classList.contains('side-nav-item-active')`)) || undefined, 'Activity from its chip');
  assert(true, 'the Activity chip closes Settings and shows Activity, highlighted');
  // Escape closes Settings like every other page.
  await evaluate(`[...document.querySelectorAll('.side-nav-item')].find(button => button.textContent.includes('Settings')).click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#saltanat-panel') !== null`)) || undefined, 'Settings again');
  await pressKey('Escape', 'Escape', 27);
  await waitFor(async () => (await evaluate(`document.querySelector('#saltanat-panel') === null`)) || undefined, 'Settings to close with Escape');
  assert(true, 'Escape closes Settings');
  await evaluate(`[...document.querySelectorAll('.side-nav-item')].find(button => button.textContent.includes('Settings')).click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#saltanat-panel .saltanat-mode button') !== null`)) || undefined, 'Settings for Change');
  await evaluate(`[...document.querySelectorAll('#saltanat-panel .saltanat-mode button')].find(button => button.textContent === 'Change').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#models-panel') !== null && document.querySelector('#saltanat-panel') === null`)) || undefined, 'Models from Settings');
  assert(true, 'Change beside the mode opens Models in place of Settings');
  await evaluate(`[...document.querySelectorAll('.side-nav-item')].find(button => button.textContent.includes('Memory')).click()`);
  const memoriesText = await waitFor(async () => {
    const text = await evaluate(`document.querySelector('#memories-panel')?.textContent ?? ''`);
    return text.includes('surprise gift') ? text : undefined;
  }, 'Memory');
  assert(
    memoriesText.includes('Private') && memoriesText.includes('kept from Vyomara') && memoriesText.includes('heard by Vyom') && memoriesText.includes('you said'),
    'Memory opens on Vyom’s tab with his private vault and each item’s provenance (who heard it, how, kept from whom)',
  );
  await evaluate(`document.querySelector('#memory-tab-vyomara').click()`);
  const vyomaraTab = await waitFor(async () => {
    const state = await evaluate(`({ selected: document.querySelector('#memory-tab-vyomara')?.getAttribute('aria-selected'), text: document.querySelector('#memory-tabpanel')?.textContent ?? '' })`);
    return state.selected === 'true' ? state : undefined;
  }, 'Vyomara’s tab');
  assert(!vyomaraTab.text.includes('surprise gift'), 'Vyomara’s tab does not show what is kept from her');
  await evaluate(`document.querySelector('#memory-tab-vyom').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#memory-tabpanel')?.textContent ?? ''`)).includes('surprise gift') || undefined, 'Vyom’s tab again');
  await evaluate(`document.querySelector('#memories-panel button[aria-label^="Pin:"]').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#memories-panel .memory-pinned button[aria-pressed="true"]') !== null`)) || undefined, 'the pinned memory');
  assert(true, 'Pin marks a memory as pinned');
  await evaluate(`document.querySelector('#memories-panel button[aria-label^="Edit:"]').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#memories-panel .memory-edit input') !== null`)) || undefined, 'the memory editor');
  await evaluate(`(() => {
    const input = document.querySelector('#memories-panel .memory-edit input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'The user is planning a surprise gift and a cake for Vyomara.');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate(`document.querySelector('#memories-panel .memory-edit button[type="submit"]').click()`);
  const editedText = await waitFor(async () => {
    const text = await evaluate(`document.querySelector('#memory-tabpanel')?.textContent ?? ''`);
    return text.includes('and a cake') ? text : undefined;
  }, 'the edited memory');
  await shot('yaad-khana');
  assert(editedText.includes('you edited') && editedText.includes('kept from Vyomara'), 'Edit saves the new wording, marks it as edited by you, and keeps it private');
  const memoryActions = await evaluate(`[...document.querySelectorAll('#memories-panel .memory-actions button')].map(button => button.textContent)`);
  assert(memoryActions.includes('Export all') && memoryActions.includes('Forget today'), 'Memory offers Export all and Forget today');
  await evaluate(`[...document.querySelectorAll('#memories-panel .memory-actions button')].find(button => button.textContent === 'Forget today').click()`);
  const forgetConfirm = await waitFor(async () => {
    const text = await evaluate(`document.querySelector('#memories-panel .memory-actions')?.textContent ?? ''`);
    return text.includes('Forget everything learned today?') ? text : undefined;
  }, 'the Forget today confirmation');
  assert(forgetConfirm.includes('Cancel'), 'Forget today asks to confirm before forgetting anything');
  await evaluate(`[...document.querySelectorAll('#memories-panel .memory-actions button')].find(button => button.textContent === 'Cancel').click()`);
  await waitFor(async () => (await evaluate(`[...document.querySelectorAll('#memories-panel .memory-actions button')].some(button => button.textContent === 'Export all')`)) || undefined, 'the memory actions after Cancel');
  assert(true, 'cancelling Forget today keeps every memory');
  assert(!(await evaluate(`document.querySelector('#memory-tabpanel')?.textContent ?? ''`)).includes('sambhal kar'), 'diary entries are not listed among memories');
  await evaluate(`[...document.querySelectorAll('#memories-panel .memory-views button')].find(button => button.textContent.startsWith('Diary')).click()`);
  const diaryText = await waitFor(async () => {
    const text = await evaluate(`document.querySelector('#memory-tabpanel')?.textContent ?? ''`);
    return text.includes('sambhal kar rakh raha hoon') ? text : undefined;
  }, 'Vyom’s diary');
  await shot('yaad-khana-diary');
  assert(diaryText.includes('Hide') && diaryText.includes('Forget'), 'the Diary view shows Vyom’s entry with Hide and Forget');
  await evaluate(`document.querySelector('#memory-tab-vyomara').click()`);
  const herDiary = await waitFor(async () => {
    const state = await evaluate(`({ selected: document.querySelector('#memory-tab-vyomara')?.getAttribute('aria-selected'), text: document.querySelector('#memory-tabpanel')?.textContent ?? '' })`);
    return state.selected === 'true' ? state.text : undefined;
  }, 'Vyomara’s diary');
  assert(!herDiary.includes('sambhal kar rakh raha') && herDiary.includes('no diary entries yet'), 'Vyomara’s diary does not show Vyom’s entry');
  await evaluate(`document.querySelector('#memory-tab-vyom').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#memory-tabpanel')?.textContent ?? ''`)).includes('sambhal kar') || undefined, 'Vyom’s diary again');
  await evaluate(`document.querySelector('#memories-panel button[aria-label^="Hide diary entry"]').click()`);
  const hiddenDiary = await waitFor(async () => {
    const text = await evaluate(`document.querySelector('#memory-tabpanel')?.textContent ?? ''`);
    return text.includes('Hidden entry') ? text : undefined;
  }, 'the hidden diary entry');
  assert(!hiddenDiary.includes('sambhal kar') && hiddenDiary.includes('Show'), 'Hide folds the diary entry away and offers Show');
  await evaluate(`document.querySelector('#memories-panel button[aria-label^="Show diary entry"]').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#memory-tabpanel')?.textContent ?? ''`)).includes('sambhal kar') || undefined, 'the shown diary entry');
  assert(true, 'Show brings the diary entry back');
  await evaluate(`[...document.querySelectorAll('#memories-panel .memory-views button')].find(button => button.textContent === 'Memories').click()`);

  // ⌘K (Meta = 4 in CDP modifiers) opens the palette; Escape closes it without closing the open panel.
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 4 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 4 });
  await waitFor(async () => (await evaluate(`document.activeElement?.classList.contains('palette-input') === true`)) || undefined, 'the command palette');
  await evaluate(`(() => {
    const input = document.querySelector('.palette-input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'twins');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const paletteTop = await waitFor(async () => (await evaluate(`document.querySelector('.palette-option-active .palette-label')?.textContent ?? ''`)) || undefined, 'palette results');
  assert(paletteTop === 'Twins', `⌘K opens the command palette and typing finds Twins first (${paletteTop})`);
  await pressKey('Escape', 'Escape', 27);
  await waitFor(async () => (await evaluate(`document.querySelector('.palette') === null`)) || undefined, 'the palette to close');
  assert(await evaluate(`document.querySelector('#memories-panel') !== null`), 'Escape closes the palette and leaves the open panel alone');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 4 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 4 });
  await waitFor(async () => (await evaluate(`document.activeElement?.classList.contains('palette-input') === true`)) || undefined, 'the command palette again');
  await evaluate(`(() => {
    const input = document.querySelector('.palette-input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'surprise');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const memoryHit = await waitFor(async () => (await evaluate(`document.querySelector('.palette-option-active')?.textContent ?? ''`)).includes('surprise gift') || undefined, 'a memory in the palette');
  await shot('palette');
  await pressKey('Enter', 'Enter', 13);
  await waitFor(async () => (await evaluate(`document.querySelector('.palette') === null && document.querySelector('#memories-panel') !== null`)) || undefined, 'Memory from the palette');
  assert(memoryHit, 'the palette finds memories and Enter opens Memory');

  const incognitoOff = await evaluate(`document.querySelector('.composer .composer-incognito')?.getAttribute('aria-pressed')`);
  await evaluate(`document.querySelector('.composer .composer-incognito').click()`);
  const incognitoNote = await waitFor(async () => {
    const state = await evaluate(`({
      pressed: document.querySelector('.composer .composer-incognito')?.getAttribute('aria-pressed'),
      note: document.querySelector('.composer .composer-incognito-note')?.textContent ?? '',
    })`);
    return state.pressed === 'true' ? state : undefined;
  }, 'the incognito switch');
  assert(
    incognitoOff === 'false' && incognitoNote.note.includes('this conversation writes no memory'),
    'the composer has an Incognito switch, off by default, that says this conversation writes no memory',
  );
  await evaluate(`document.querySelector('.composer .composer-incognito').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('.composer .composer-incognito')?.getAttribute('aria-pressed') === 'false'`)) || undefined, 'incognito to switch off');
  assert(true, 'the Incognito switch turns off again');

  await evaluate(`[...document.querySelectorAll('.side-nav-item')].find(button => button.textContent.includes('Permissions')).click()`);
  const cloudSwitch = await waitFor(async () => {
    const state = await evaluate(`(() => {
      const row = document.querySelector('#permissions-panel .cloud-helper-row');
      const input = row?.querySelector('input[role=switch]');
      if (!row || !input || input.disabled) return undefined;
      return { checked: input.checked, name: input.getAttribute('aria-label'), text: row.textContent };
    })()`);
    return state ?? undefined;
  }, 'the cloud helper switch');
  assert(
    cloudSwitch.name === 'Cloud helper' && cloudSwitch.checked === false &&
      cloudSwitch.text.includes('Memory, secrets and files never leave this Mac') &&
      cloudSwitch.text.includes('Key: not set') && !cloudSwitch.text.includes('Today left'),
    'Permissions has a Cloud helper switch, off by default, that says what stays on the Mac and that the key is missing',
  );

  await evaluate(`[...document.querySelectorAll('.side-nav-item')].find(button => button.textContent.includes('Models')).click()`);
  const workMode = await waitFor(async () => {
    const state = await evaluate(`(() => {
      const section = document.querySelector('#models-panel #work-mode');
      if (!section) return undefined;
      return {
        modes: [...section.querySelectorAll('[role=radio]')].map(button => ({ text: button.textContent, checked: button.getAttribute('aria-checked') })),
        detail: section.querySelector('#work-mode-detail')?.textContent ?? '',
      };
    })()`);
    return state ?? undefined;
  }, 'the work mode switch');
  assert(
    workMode.modes.length === 2 &&
      workMode.modes.some(mode => mode.text === 'Voice + work' && mode.checked === 'true') &&
      workMode.modes.some(mode => mode.text === 'Deep work' && mode.checked === 'false') &&
      workMode.detail.startsWith('Voice + work:'),
    'Models shows the work mode switch (spec §9.2), Voice + work by default, with Deep work one visible click away',
  );

  await evaluate(`[...document.querySelectorAll('.side-nav-item')].find(button => button.textContent.includes('Twins')).click()`);
  const identity = await waitFor(async () => {
    const state = await evaluate(`(() => {
      const panel = document.querySelector('#identity-panel');
      if (!panel || !panel.querySelector('.identity-preview')) return undefined;
      return {
        twins: [...panel.querySelectorAll('[role=radiogroup][aria-label=Twin] [role=radio]')].map(button => button.textContent),
        save: [...panel.querySelectorAll('button')].some(button => button.textContent === 'Save'),
        headingFocused: document.activeElement === panel.querySelector('h2'),
        preview: panel.querySelector('.identity-preview').textContent,
      };
    })()`);
    return state?.preview ? state : undefined;
  }, 'the identity card panel');
  assert(
    identity.twins.includes('Vyom') && identity.twins.includes('Vyomara') && identity.save && identity.headingFocused,
    'Twins opens with both twins, a Save button and focus on its heading',
  );
  await evaluate(`[...document.querySelectorAll('#identity-panel [role=radio]')].find(button => button.textContent === 'Vyomara').click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('#identity-panel .identity-preview')?.textContent ?? ''`)).includes('Vyomara, female') || undefined, 'Vyomara’s card');
  assert(true, 'switching to Vyomara shows her card in the preview');

  // Evolving self (spec §3.2): the note, an owner edit logged in the changelog, and Revert.
  const selfStart = await waitFor(async () => {
    const state = await evaluate(`(() => {
      const section = document.querySelector('#identity-panel .identity-self');
      const text = section?.querySelector('textarea');
      if (!section || !text || text.value === '') return undefined;
      return { value: text.value, empty: section.textContent.includes('No changes yet'), aria: section.getAttribute('aria-label') };
    })()`);
    return state ?? undefined;
  }, 'the evolving self section');
  assert(
    selfStart.empty && selfStart.aria.includes('Vyomara') && !/[ऀ-ॿ]/u.test(selfStart.value),
    'Twins shows Vyomara’s evolving self in Roman script with an empty changelog',
  );
  await evaluate(`(() => {
    const text = document.querySelector('#identity-panel .identity-self textarea');
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(text, 'Vyomara ab gardening seekh rahi hai.');
    text.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await evaluate(`[...document.querySelectorAll('#identity-panel .identity-self button')].find(button => button.textContent === 'Save self note').click()`);
  await waitFor(async () => (await evaluate(`[...document.querySelectorAll('#identity-panel .identity-change')].length === 1`)) || undefined, 'the changelog entry');
  assert(
    await evaluate(`document.querySelector('#identity-panel .identity-change')?.textContent.includes('You')`),
    'saving the self note adds a changelog entry by the owner',
  );
  await evaluate(`[...document.querySelectorAll('#identity-panel .identity-change button')].find(button => button.textContent === 'Revert').click()`);
  const reverted = await waitFor(async () => {
    const state = await evaluate(`(() => {
      const section = document.querySelector('#identity-panel .identity-self');
      if (!section || section.querySelectorAll('.identity-change').length !== 2) return undefined;
      return { value: section.querySelector('textarea').value, marked: section.textContent.includes('Reverted') };
    })()`);
    return state ?? undefined;
  }, 'the revert');
  assert(reverted.value === selfStart.value && reverted.marked, 'Revert puts the earlier self note back and logs the revert');

  // Mood (spec §5): words and a cause under the twin picker, never numbers.
  const moodLine = await waitFor(async () => {
    const text = await evaluate(`document.querySelector('#identity-panel .identity-mood .mood-line')?.textContent ?? ''`);
    return text ? { text, title: await evaluate(`document.querySelector('#identity-panel .identity-mood .mood-line').getAttribute('title')`) } : undefined;
  }, 'the mood line');
  assert(
    moodLine.title.startsWith('Mood: ') && !/\d/u.test(moodLine.text) && !/[ऀ-ॿ]/u.test(moodLine.text)
      && await evaluate(`document.querySelector('.side-nav .mood-line') === null`),
    'the Twins panel shows the twin’s mood with a label, in words, without numbers or Devanagari',
  );

  // Last: a new conversation's welcome shows both twins' portraits above the intro when the artwork is bundled, and nothing otherwise.
  const artwork = readdirSync(join(projectRoot, 'src/renderer/src/ui/assets/twins')).filter(name => /^(vyom|vyomara)\.(png|webp|jpg)$/u.test(name)).length === 2;
  await evaluate(`document.querySelector('.side-nav-new-chat')?.click()`);
  await waitFor(async () => (await evaluate(`document.querySelector('.welcome-card') !== null`)) || undefined, 'the welcome after New conversation');
  await evaluate(`document.querySelector('.unfinished-dismiss')?.click()`);
  if (artwork) {
    const shown = await waitFor(async () => (await evaluate(`[...document.querySelectorAll('.welcome-card .twins-hero .twin-portrait')].filter(portrait => portrait.querySelector('img')).length === 2
      && document.querySelector('.twins-hero').getBoundingClientRect().top >= document.querySelector('.message-list').getBoundingClientRect().top`)) || undefined, 'the twins above the intro');
    assert(shown, 'the welcome shows both twins’ portraits above the intro, fully inside the view, without moving the intro');
    await delay(800);
    await shot('welcome-twins');
  } else {
    assert(
      await evaluate(`document.querySelector('.welcome-card .twins-hero')?.hidden === true && document.querySelectorAll('.topbar .twin-portrait').length === 0`),
      'without the twins’ artwork the welcome and header show no twins',
    );
  }

  console.log('Desktop UI accessibility smoke checks: PASS');
  checks.forEach((check, index) => console.log(`${index + 1}. PASS ${check}`));
} finally {
  if (socket?.readyState === WebSocket.OPEN) socket.close();
  if (child.exitCode === null) {
    child.kill('SIGTERM');
    await Promise.race([
      new Promise(resolveExit => child.once('exit', resolveExit)),
      delay(7_000),
    ]);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
  rmSync(temporaryRoot, { recursive: true, force: true });
}
