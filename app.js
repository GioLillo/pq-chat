// app.js: the "face" of PQ Chat. Wires the buttons, the chat and the Inspector to crypto.js.
// You don't need to change it for phases 1-3.

import { sleep, startStep, finishSteps, stopSteps, flyPackets } from './ui/handshake-anim.js';
import { clearCapture, capture, captureLocal, exportCapture } from './ui/inspector.js';
import { checked } from './ui/check-crypto.js';
import { clearStream, addToStream } from './ui/stream.js';

const $ = id => document.getElementById(id);

// C holds the crypto functions: crypto.js normally, mock.js only with ?mock=1.
// It is loaded at startup (bottom of this file) with a dynamic import, so that a CDN
// failure can be shown in the page. A static import would stop this whole file.
const MOCK = new URLSearchParams(location.search).get('mock') === '1';
let C = null;
let attacks = null;   // attacks.js, or the fake ones from mock.js
let session = null; // { K, mode, ... } after the handshake

// ---------- Messages for the user (hints and errors) ----------

// kind: 'ok' | 'todo' | 'err'
function showMessage(kind, title, detail = '') {
  $('message').className = `message ${kind}`;
  $('message-title').textContent = title; // inserted as text, never parsed as HTML
  $('message-detail').textContent = detail;
  $('message').hidden = false;
}
const hideMessage = () => { $('message').hidden = true; };

// Scroll only the panel itself. (scrollIntoView would also move the whole page.)
function scrollToEnd(box) {
  box.scrollTop = box.scrollHeight;
}

// ---------- Bytes on the wire ----------

// Bars on a linear scale, so lengths can be compared directly.
let sizesShown = false;

function showSizes({ classic, pq }) {
  const max = Math.max(classic.pk, classic.ct, pq.pk, pq.ct);
  // The bars grow only on first display. The tab may still be hidden: the browser
  // starts a CSS animation when the element becomes visible, so nothing is missed.
  const grow = sizesShown ? '' : 'grow';
  sizesShown = true;
  const row = (label, bytes, kind) => `
    <div class="bar-row">
      <span>${label}</span>
      <div class="bar-track"><div class="bar ${kind} ${grow}" style="width:${100 * bytes / max}%"></div></div>
      <span class="bar-value">${bytes} B</span>
    </div>`;
  const classicTotal = classic.pk + classic.ct;
  const pqTotal = pq.pk + pq.ct;
  $('sizes').innerHTML = `
    <div>
      <h3>Public key (Bob → Alice)</h3>
      ${row('X25519', classic.pk, 'classic')}${row('ML-KEM-768', pq.pk, 'pq')}
      <h3>Ciphertext (Alice → Bob)</h3>
      ${row('X25519', classic.ct, 'classic')}${row('ML-KEM-768', pq.ct, 'pq')}
    </div>
    <p class="sizes-total">
      <strong>${(pqTotal / classicTotal).toFixed(1)}×</strong>
      <span>as many bytes for post-quantum:<br><b class="c-pq">${pqTotal} B</b> vs <b class="c-classic">${classicTotal} B</b> per handshake</span>
    </p>`;
  for (const bar of $('sizes').querySelectorAll('.grow')) {
    bar.addEventListener('animationend', () => bar.classList.remove('grow'), { once: true });
  }
}

// ---------- Chat ----------

const ICON = name => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;

// Adds a message to the panel of `owner`; `from` is its author.
function bubble(owner, from, text) {
  const d = document.createElement('div');
  d.className = `bubble ${from} ${owner === from ? 'me' : 'them'}`;
  d.textContent = text;
  const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const meta = document.createElement('div');
  meta.className = 'bubble-meta';
  meta.innerHTML = `${ICON('lock')}<span class="sr-only">Encrypted, </span>${time}`;
  d.append(meta);
  $(`${owner}-msgs`).append(d);
  scrollToEnd($(`${owner}-msgs`));
}

// A centred line in both chats, e.g. when a new session starts.
function notice(text) {
  for (const who of ['alice', 'bob']) {
    const d = document.createElement('div');
    d.className = 'notice';
    d.innerHTML = ICON('check');
    d.append(text);
    $(`${who}-msgs`).append(d);
    scrollToEnd($(`${who}-msgs`));
  }
}

// ---------- Network panel ----------

const COMBINER_NAME = { xor: 'XOR', hash: 'key hash', bind: 'ciphertext-binding' };
const selectedMode = () => document.querySelector('input[name="combiner"]:checked').value;

// state: 'idle' | 'running' | 'secure' (style.css colours the wire accordingly)
function setStage(state, title, detail = '') {
  $('stage').dataset.state = state;
  $('stage-title').textContent = title;
  $('stage-detail').textContent = detail;
}

// ---------- Tabs ----------

const tabs = [...document.querySelectorAll('#tabs [role="tab"]')];

function selectTab(tab) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', on);
    t.tabIndex = on ? 0 : -1; // Tab enters the bar once, arrows move inside it
    $(t.getAttribute('aria-controls')).hidden = !on;
  }
}

$('tabs').addEventListener('click', e => {
  const tab = e.target.closest('[role="tab"]');
  if (tab) selectTab(tab);
});
$('tabs').addEventListener('keydown', e => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const next = tabs[(tabs.indexOf(document.activeElement) + step + tabs.length) % tabs.length];
  selectTab(next);
  next.focus();
});

// ---------- Errors ----------

// Which phase of the project each function belongs to.
const PHASE = {
  makeOracle: '5', attackXor: '5', attackHash: '5', // these three are in attacks.js
  pqKeygen: '1a', pqEncaps: '1a', pqDecaps: '1a',
  classicKeygen: '1b', classicEncaps: '1b', classicDecaps: '1b',
  combine: '2',
  demEncrypt: '3', demDecrypt: '3',
};

// Unfinished functions throw "TODO: name": show a friendly next step, not a crash.
function showError(err) {
  const name = /^TODO: (\w+)/.exec(err.message)?.[1];
  if (name) {
    const phase = PHASE[name] ? `Phase ${PHASE[name]}: ` : '';
    showMessage('todo', `${phase}implement ${name} in ${PHASE[name] === '5' ? 'attacks.js' : 'crypto.js'}`, 'The TODO comments above the function describe what it must return.');
  } else {
    showMessage('err', 'Error:', err.message);
    console.error(err);
  }
}

// Browsers drop the keyboard focus when the focused button is disabled. Call this before
// disabling it; the returned function gives the focus back, unless it has moved elsewhere.
function keepFocus() {
  const focused = document.activeElement;
  return () => { if (document.activeElement === document.body) focused.focus({ preventScroll: true }); };
}

// ---------- Handshake (phases 1-2) ----------

const STEP_MS = 450; // how long each step stays on screen before it runs

async function handshake() {
  clearCapture();
  clearStream();
  hideMessage();
  const restoreFocus = keepFocus();
  $('btn-handshake').disabled = true; // one handshake at a time
  session = null;                     // the old key is gone: no chat until the new one is ready
  enableChat(false);
  refreshAttacks();
  const mode = selectedMode();
  const combinerText = `Combiner: ${COMBINER_NAME[mode]}`;
  // Lights up a step, says in words what happens, and leaves time to read it
  const step = (name, text) => {
    startStep(name);
    setStage('running', text, combinerText);
    return sleep(STEP_MS);
  };
  try {
    // 1) Bob generates both key pairs and publishes the public keys
    //    (ML-KEM first, so that the TODO hints follow the order of the phases)
    await step('keygen', 'Bob generates two key pairs');
    const bobPQ = C.pqKeygen();
    const bobClassic = C.classicKeygen();
    capture({
      src: 'Bob', dst: 'Alice', type: 'KeyShare', title: 'Key Share', info: 'KeyShare: pk₁, pk₂',
      parts: [
        { name: 'X25519 public key (pk₁)', bytes: bobClassic.pk, kem: 'classic' },
        { name: 'ML-KEM-768 public key (pk₂)', bytes: bobPQ.pk, kem: 'pq' },
      ],
    });
    await flyPackets('bob', [
      { label: 'X25519 pk₁', bytes: bobClassic.pk.length, kind: 'classic' },
      { label: 'ML-KEM pk₂', bytes: bobPQ.pk.length, kind: 'pq' },
    ]);

    // 2) Alice encapsulates under both
    await step('encaps', 'Alice encapsulates to both keys');
    const a2 = C.pqEncaps(bobPQ.pk);
    const a1 = C.classicEncaps(bobClassic.pk);
    capture({
      src: 'Alice', dst: 'Bob', type: 'Encaps', title: 'Encapsulation', info: 'Encaps: ct₁, ct₂',
      parts: [
        { name: 'X25519 ciphertext (ct₁)', bytes: a1.ct, kem: 'classic' },
        { name: 'ML-KEM-768 ciphertext (ct₂)', bytes: a2.ct, kem: 'pq' },
      ],
    });
    await flyPackets('alice', [
      { label: 'X25519 ct₁', bytes: a1.ct.length, kind: 'classic' },
      { label: 'ML-KEM ct₂', bytes: a2.ct.length, kind: 'pq' },
    ]);

    // 3) Bob decapsulates
    await step('decaps', 'Bob recovers K₁ and K₂');
    const K2bob = C.pqDecaps(bobPQ.sk, a2.ct);
    const K1bob = C.classicDecaps(bobClassic.sk, a1.ct);

    // 4) Both combine
    await step('combine', 'Both combine K₁ and K₂ into K');
    const Kalice = C.combine(mode, a1.K, a2.K, a1.ct, a2.ct);
    const Kbob = C.combine(mode, K1bob, K2bob, a1.ct, a2.ct);
    if (!C.equal(Kalice, Kbob)) throw new Error('Alice and Bob have different keys!');
    captureLocal({
      src: 'Local', dst: '–', proto: 'PQHS', type: 'KeyDerived', title: 'Key Derived', info: `KeyDerived: ${COMBINER_NAME[mode]}`,
      rows: [`Combiner: ${COMBINER_NAME[mode]} (${mode})`, `Session key K, first 8 bytes: ${C.toHex(Kalice, 8)}`],
    });

    showSizes({
      classic: { pk: bobClassic.pk.length, ct: a1.ct.length },
      pq: { pk: bobPQ.pk.length, ct: a2.ct.length },
    });

    // Keep everything: the phase 5 attacks need it too
    session = { K: Kalice, mode, bobClassic, bobPQ, a1, a2 };
    refreshAttacks();
    enableChat(true);
    finishSteps();
    setStage('secure', 'Secure channel', `Alice and Bob share K. Combiner: ${COMBINER_NAME[mode]}`);
    notice(`Secure channel ready (${COMBINER_NAME[mode]})`);
  } catch (e) {
    session = null;
    enableChat(false);
    stopSteps();
    setStage('idle', 'Handshake stopped', 'The message below says why.');
    showError(e);
  } finally {
    $('btn-handshake').disabled = false;
    restoreFocus();
  }
}

// ---------- Messages (phase 3) ----------

const GCM_TAG = 16; // AES-GCM appends a 16-byte tag to the ciphertext

async function send(from, to) {
  const input = $(`${from}-input`);
  const text = input.value.trim();
  if (!text || !session) return;
  const current = session; // a new handshake may replace the session while we wait
  try {
    const packet = await C.demEncrypt(current.K, text);
    if (session !== current) return;
    input.value = ''; // only now: if encryption fails, the text is not lost
    bubble(from, from, text);
    const [src, dst] = from === 'alice' ? ['Alice', 'Bob'] : ['Bob', 'Alice'];
    const captured = capture({
      src, dst, type: 'Message', title: 'Encrypted Message', info: 'Message: iv, ciphertext‖tag (AES-256-GCM)',
      parts: [
        { name: 'IV', bytes: packet.iv },
        { name: 'Ciphertext‖tag', bytes: packet.c, split: packet.c?.length >= GCM_TAG ? [
          { name: 'Ciphertext', bytes: packet.c.length - GCM_TAG },
          { name: 'Authentication tag', bytes: GCM_TAG },
        ] : undefined },
      ],
    });
    addToStream(captured, packet.c, text);
    await sleep(300);
    const received = await C.demDecrypt(current.K, packet);
    bubble(to, from, received);
    hideMessage();
  } catch (e) {
    showError(e);
  }
}

function enableChat(on) {
  for (const who of ['alice', 'bob']) {
    $(`${who}-input`).disabled = !on;
    $(`${who}-form`).querySelector('button').disabled = !on;
  }
}

// ---------- Attacks (phase 5) ----------
// The logic is in attacks.js. Here: the cards, the packets in the Inspector, the verdict.

const ATTACKS = [
  { card: $('attack-xor'), name: 'attackXor', needsSk1: true },
  { card: $('attack-hash'), name: 'attackHash', needsSk1: false },
];

// A function counts as missing while its code still contains the TODO throw line.
const isMissing = name => /^\s*throw new Error\(['"`]TODO/m.test(attacks[name]);

// Sets every card to: soon | waiting (no session) | ready. Also clears old results.
function refreshAttacks() {
  if (!attacks) return;
  for (const { card, name } of ATTACKS) {
    const missing = ['makeOracle', name].filter(isMissing);
    const state = missing.length ? 'soon' : session ? 'ready' : 'waiting';
    card.dataset.state = state;
    const button = card.querySelector('button');
    button.disabled = state !== 'ready';
    button.textContent = state === 'soon' ? 'Coming soon' : 'Run attack';
    card.querySelector('.attack-note').textContent = {
      soon: `Missing in attacks.js: ${missing.join(', ')}`,
      waiting: 'Run a handshake first.',
      ready: session && `Target: this session (${COMBINER_NAME[session.mode]})`,
    }[state];
    card.querySelector('.attack-result').replaceChildren();
  }
}

async function runAttack({ card, name, needsSk1 }) {
  const { K, mode, bobClassic, bobPQ, a1, a2 } = session;
  const buttons = [$('btn-handshake'), ...ATTACKS.map(a => a.card.querySelector('button'))];
  const wasDisabled = buttons.map(b => b.disabled);
  const restoreFocus = keepFocus();
  buttons.forEach(b => { b.disabled = true; });
  hideMessage();

  // Everything is passed as a copy: attack code may modify bytes in place
  const copy = bytes => bytes.slice();
  const challenge = () => ({ ct1: copy(a1.ct), ct2: copy(a2.ct) });
  const eve = { mode, pk1: copy(bobClassic.pk), pk2: copy(bobPQ.pk), ...challenge() };
  if (needsSk1) eve.sk1 = copy(bobClassic.sk);

  try {
    const answer = attacks.makeOracle({ mode, sk1: copy(bobClassic.sk), sk2: copy(bobPQ.sk) }, challenge());
    let queries = 0;
    // Eve gets the oracle through this wrapper, which shows each query and answer
    const oracle = async (ct1, ct2) => {
      queries++;
      capture({
        src: 'Eve', dst: 'Bob', type: 'OracleQuery', title: 'Query', info: `Oracle query ${queries}: ct₁, ct₂`,
        parts: [
          { name: 'X25519 ciphertext (ct₁)', bytes: ct1, kem: 'classic' },
          { name: 'ML-KEM-768 ciphertext (ct₂)', bytes: ct2, kem: 'pq' },
        ],
      });
      const key = await answer(copy(ct1), copy(ct2));
      capture({
        src: 'Bob', dst: 'Eve', type: 'OracleAnswer', title: key === null ? 'Refused' : 'Answer',
        info: `Oracle answer ${queries}: ${key === null ? 'refused' : 'K for that query'}`,
        parts: key === null ? [] : [{ name: 'Key', bytes: key }],
      });
      return key;
    };

    const guess = await attacks[name](eve, oracle);
    if (guess !== null && !(guess instanceof Uint8Array)) {
      throw new Error(`${name} must return a Uint8Array or null.`);
    }
    showVerdict(card, guess !== null && C.equal(guess, K), guess === null, mode, queries);
  } catch (e) {
    card.dataset.state = 'ready'; // an error in the code is not a failed attack
    card.querySelector('.attack-result').replaceChildren();
    showError(e);
  } finally {
    buttons.forEach((b, i) => { b.disabled = wasDisabled[i]; });
    restoreFocus();
  }
}

function showVerdict(card, recovered, gaveUp, mode, queries) {
  card.dataset.state = recovered ? 'recovered' : 'failed';
  const title = document.createElement('strong');
  title.textContent = recovered ? '🔴 Eve recovered the key' : '🟢 Attack failed';
  const detail = document.createElement('span');
  const why = recovered ? 'Her guess equals the session key.'
    : gaveUp ? 'She gave up without a guess.' : 'Her guess is not the session key.';
  detail.textContent = `${MOCK ? 'Simulated result. ' : ''}${why} Combiner: ${COMBINER_NAME[mode]}, `
    + `oracle queries: ${queries}.`;
  card.querySelector('.attack-result').replaceChildren(title, detail);
}

for (const attack of ATTACKS) {
  attack.card.querySelector('button').addEventListener('click', () => runAttack(attack));
}

// ---------- Startup ----------

$('btn-handshake').addEventListener('click', handshake);
$('alice-form').addEventListener('submit', e => { e.preventDefault(); send('alice', 'bob'); });
$('bob-form').addEventListener('submit', e => { e.preventDefault(); send('bob', 'alice'); });
// Downloads the captured packets as a JSON file
$('btn-export').addEventListener('click', () => {
  const capture = {
    application: 'PQ Chat',
    exportedAt: new Date().toISOString(),
    mock: MOCK, // true: random bytes, no real cryptography
    packets: exportCapture(),
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(capture, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = MOCK ? 'pq-chat-capture-mock.json' : 'pq-chat-capture.json';
  link.click();
  URL.revokeObjectURL(url);
});
// Expanded, the dock covers the chats and the Inspector uses Wireshark's stacked layout
$('btn-expand').addEventListener('click', () => {
  const on = document.body.classList.toggle('dock-expanded');
  $('btn-expand').setAttribute('aria-pressed', on);
  $('btn-expand').textContent = on ? 'Collapse' : 'Expand';
});
$('combiners').addEventListener('change', () => {
  // The current session keeps the combiner it was created with
  if (session) $('stage-detail').textContent = selectedMode() === session.mode
    ? `Alice and Bob share K. Combiner: ${COMBINER_NAME[session.mode]}`
    : `Still using ${COMBINER_NAME[session.mode]}. Run the handshake again to switch.`;
});

$('mock-banner').hidden = !MOCK;

// Loads a module, or returns null and explains the problem in the message bar.
async function load(file) {
  try {
    return await import(file);
  } catch (e) {
    console.error(e);
    showMessage('err', `${file.slice(2)} could not be loaded.`, e instanceof SyntaxError
      ? `Syntax error: ${e.message}. The browser console (F12) shows the line.`
      : 'Check your connection (the libraries come from a CDN) and the browser console (F12).');
    return null;
  }
}

const cryptoModule = await load(MOCK ? './mock.js' : './crypto.js');
if (cryptoModule) {
  C = checked(cryptoModule);
  if (MOCK) {
    showMessage('ok', 'Mock mode.', 'Random bytes of the correct sizes. Start a handshake to preview the UI.');
  } else if (C.librariesLoaded) {
    showMessage('ok', 'Phase 0 complete.', 'The ML-KEM, X25519 and SHA3 libraries are loaded. Next step: crypto.js, Phase 1.');
  } else {
    showMessage('err', 'The libraries are incomplete.', 'Check the imports at the top of crypto.js.');
  }
  attacks = MOCK ? C.mockAttacks : await load('./attacks.js');
}
$('btn-handshake').disabled = !C?.librariesLoaded;
refreshAttacks();
