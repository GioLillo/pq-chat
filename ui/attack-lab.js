// ui/attack-lab.js: the picture of an attack. One "lane" per combiner, played side by side.
// It contains no attack logic: app.js tells each lane what happened, and the lane shows it.

import { sleep } from './handshake-anim.js';

const COMBINER = {
  xor: { name: 'XOR', safe: false, boxes: false },
  hash: { name: 'Keys-only hash', safe: false, boxes: false },
  bind: { name: 'Ciphertext-binding', safe: true, boxes: true },
};
const SHOWN_BYTES = 8;     // bytes of the keys drawn as cells
const ANIMATED_QUERIES = 2; // an attack may ask many questions: only the first ones are animated

const icon = (name, className = '') => `<svg class="${className}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const bust = who => `<svg class="bust ${who}" viewBox="0 0 200 200" aria-hidden="true"><use href="#face-${who}" width="200" height="200"/></svg>`;
const hex = byte => byte.toString(16).padStart(2, '0');

// eveOpensAmber: true in the attack where Eve has broken X25519
export function createLane(mode, { eveOpensAmber }) {
  const { name, safe, boxes } = COMBINER[mode];
  const out = boxes ? '' : 'left-out'; // inputs that this combiner ignores are drawn in grey
  const half = `<div class="half"><div class="inputs">
    ${icon('key', 'c-classic')}${icon('key', 'c-pq')}${icon('box', `c-classic ${out}`)}${icon('box', `c-pq ${out}`)}
    </div><small>${boxes ? 'keys and boxes count' : 'boxes are ignored'}</small></div>`;
  const el = document.createElement('article');
  el.className = 'lane';
  el.innerHTML = `
    <h3>${name}<span class="badge ${safe ? 'good' : 'bad'}">${icon(safe ? 'check' : 'cross')}${safe ? 'Safe' : 'Weak'}</span></h3>
    <div class="duel">
      <span class="track"></span>${bust('eve')}${bust('bob')}
      <div class="machine" aria-hidden="true">${half}${half}${icon('mixed-key', 'prize')}</div>
      ${eveOpensAmber ? icon('key', 'loot c-classic') : ''}
    </div>
    <p class="lane-step" role="status"></p>
    <div class="compare">
      <span>Shared key</span><div class="cells"></div>
      <span>Eve’s guess</span><div class="cells"></div>
    </div>`;
  const duel = el.querySelector('.duel');
  const [keyCells, guessCells] = el.querySelectorAll('.cells');

  // state: 'ready' | 'running' | 'broken' | 'held' | 'missed'
  const say = (state, title, detail = '') => {
    el.dataset.state = state;
    const strong = document.createElement('strong');
    strong.textContent = title;
    el.querySelector('.lane-step').replaceChildren(strong, detail);
  };

  // bytes: Uint8Array or null (unknown). When key is given, each byte is compared with it.
  // upTo: how many bytes to reveal
  const fill = (cells, bytes, key, upTo = SHOWN_BYTES) => {
    cells.replaceChildren(...Array.from({ length: SHOWN_BYTES }, (_, i) => {
      const cell = document.createElement('span');
      const shown = bytes && i < upTo;
      cell.textContent = shown ? hex(bytes[i] ?? 0) : '?';
      if (shown && key) cell.className = bytes[i] === key[i] ? 'same' : 'diff';
      return cell;
    }));
  };

  // Something travels between Eve (left) and Bob (right)
  const fly = async (what, className, from, to) => {
    duel.insertAdjacentHTML('beforeend', icon(what, `prop ${className}`));
    const prop = duel.lastElementChild;
    prop.style.left = `${from}%`;
    prop.getBoundingClientRect(); // so that the browser animates from here
    prop.style.left = `${to}%`;
    await sleep(1800);
    prop.remove();
  };

  let queries = 0;
  const lane = {
    el,
    reset() {
      queries = 0;
      say('ready', 'Ready');
      fill(keyCells, null);
      fill(guessCells, null);
    },
    async start(key) {
      fill(keyCells, key);
      fill(guessCells, null);
      say('running', 'Eve attacks', eveOpensAmber ? 'She already has the amber key.' : 'She has no key at all.');
      await sleep(2800);
    },
    async query() {
      if (++queries > ANIMATED_QUERIES) return;
      say('running', 'She sends boxes to Bob', 'The rules of this test let her ask Bob which key he finds.');
      await fly('box', 'c-eve', 14, 86);
    },
    async answer(refused) {
      if (queries > ANIMATED_QUERIES) return;
      say('running', refused ? 'Bob refuses' : 'Bob gives her the key he finds', refused ? '' : 'Does it help her?');
      await sleep(500);
      await fly(refused ? 'cross' : 'mixed-key', 'c-eve', 86, 14);
    },
    // working: what Eve is thinking about; why: one sentence that explains the result
    async verdict(key, guess, recovered, working, why) {
      say('running', 'She attacks the combiner', working);
      el.dataset.hit = ''; // the machine shakes
      await sleep(900);
      delete el.dataset.hit;
      await sleep(1600);
      // Her guess against the real key, one byte at a time
      say('running', 'She tries her guess', 'Is it the shared key?');
      for (let n = 1; n <= SHOWN_BYTES && guess; n++) {
        fill(guessCells, guess, key, n);
        await sleep(280);
      }
      await sleep(500);
      // One failed attack does not make a weak combiner safe: its lane stays grey
      if (recovered) say('broken', 'Combiner broken: Eve has the key', why);
      else if (safe) say('held', 'The combiner holds', why);
      else say('missed', 'This attack did not work', `${why} The combiner is still weak.`);
    },
    stopped(message) { say('ready', 'The code stopped', message); },
    note(title, detail) { say('ready', title, detail); },
  };
  lane.reset();
  return lane;
}
