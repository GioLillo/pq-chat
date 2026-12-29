// ui/stream.js: the "What Eve sees" column of the chat. Every message appears here as an
// eavesdropper gets it: scrambled bytes. The plaintext is never passed to this file.

const box = document.getElementById('eve-msgs');
const SHOWN = 32; // bytes shown per message; the Inspector has them all

export function clearStream() { box.replaceChildren(); }

// packet: the captured packet; ciphertext: Uint8Array
export function addToStream(packet, ciphertext) {
  const line = document.createElement('div');
  line.className = 'scrambled';
  const title = document.createElement('b');
  title.textContent = `${packet.src} → ${packet.dst}`;
  const hex = Array.from(ciphertext.subarray(0, SHOWN), b => b.toString(16).padStart(2, '0')).join(' ');
  line.append(title, hex + (ciphertext.length > SHOWN ? ' …' : ''));
  box.append(line);
  box.scrollTop = box.scrollHeight;
}
