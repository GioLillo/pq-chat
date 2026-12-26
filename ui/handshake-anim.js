// ui/handshake-anim.js: everything that moves in the network panel during a handshake.
// It knows nothing about cryptography: app.js tells it which step is running and
// which packets (label + size) to fly along the wire.

const FLIGHT_MS = 800;   // time for a packet to cross the wire
const STAGGER_MS = 150;  // delay between two packets sent together

// Packets are drawn to scale: one 4-pixel stripe for every 32 bytes.
// So an X25519 value is 1 stripe and an ML-KEM-768 public key is 37.
const BYTES_PER_STRIPE = 32;
const STRIPE_PX = 4;

export const sleep = ms => new Promise(r => setTimeout(r, ms));

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- Step indicator ----------

const steps = [...document.querySelectorAll('#steps li')];

// Marks one step as active and all the previous ones as done.
export function startStep(name) {
  const current = steps.findIndex(li => li.dataset.step === name);
  steps.forEach((li, i) => setStep(li, i < current ? 'done' : i === current ? 'active' : ''));
}

export function finishSteps() { steps.forEach(li => setStep(li, 'done')); }

// The handshake failed: mark the step that was running.
export function stopSteps() {
  const active = steps.find(li => li.dataset.state === 'active');
  if (active) setStep(active, 'stopped');
}

function setStep(li, state) {
  li.dataset.state = state;
  if (state === 'active') li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
  li.querySelector('.sr-only').textContent = { done: ' (done)', stopped: ' (stopped here)' }[state] ?? '';
}

// ---------- Packets on the wire ----------

// Flies packets from one side to the other; the promise resolves when all have arrived.
//   from:    'alice' (left) or 'bob' (right)
//   packets: [{ label, bytes, kind: 'classic' | 'pq' }]
export async function flyPackets(from, packets) {
  const wire = document.getElementById('wire');

  const envelopes = packets.map((packet, i) => {
    const el = document.createElement('div');
    el.className = `packet ${packet.kind}`; // style.css: classic above the wire, pq below
    el.setAttribute('aria-hidden', 'true');
    const body = document.createElement('span');
    body.className = 'packet-body';
    body.style.width = `${Math.ceil(packet.bytes / BYTES_PER_STRIPE) * STRIPE_PX}px`;
    const label = document.createElement('span');
    label.className = 'packet-label';
    label.textContent = `${packet.label} · ${packet.bytes} B`;
    el.append(body, label);
    wire.append(el);

    const end = Math.max(0, wire.clientWidth - el.offsetWidth);
    const x = from === 'alice' ? [0, end] : [end, 0];
    if (reducedMotion()) {
      el.style.transform = `translateX(${end / 2}px)`; // no movement: just show it halfway
    } else {
      el.animate([
        { transform: `translateX(${x[0]}px)`, opacity: 0 },
        { opacity: 1, offset: .12 },
        { opacity: 1, offset: .88 },
        { transform: `translateX(${x[1]}px)`, opacity: 0 },
      ], { duration: FLIGHT_MS, delay: i * STAGGER_MS, easing: 'ease-in-out', fill: 'both' });
    }
    return el;
  });

  // A timer instead of the animations' own "finished" promise: browsers pause animations
  // in background tabs, and the handshake must not get stuck there.
  await sleep(FLIGHT_MS + (packets.length - 1) * STAGGER_MS);
  envelopes.forEach(el => el.remove());
}
