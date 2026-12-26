// ui/stream.js: "Follow stream". Lists only the messages of the session, with what an
// eavesdropper sees next to what Alice and Bob see.
//
// The plaintext is handed over by app.js and lives only in this view. It is never part
// of a captured packet, so it cannot end up in the Inspector or in the JSON export.

const rows = document.getElementById('stream-rows');
const empty = document.getElementById('stream-empty');

export function clearStream() {
  rows.replaceChildren();
  empty.hidden = false;
}

// packet: the captured packet; ciphertext: Uint8Array; plaintext: string
export function addToStream(packet, ciphertext, plaintext) {
  empty.hidden = true;
  const cell = (text, className = '') => {
    const td = document.createElement('td');
    td.className = className;
    td.textContent = text;
    return td;
  };
  const tr = document.createElement('tr');
  tr.append(
    cell(packet.no),
    cell(packet.src, `who ${packet.src.toLowerCase()}`),
    cell(Array.from(ciphertext, b => b.toString(16).padStart(2, '0')).join(' '), 'stream-hex'),
    cell(plaintext, 'stream-text'),
  );
  rows.append(tr);
  const pane = document.getElementById('pane-stream');
  pane.scrollTop = pane.scrollHeight;
}
