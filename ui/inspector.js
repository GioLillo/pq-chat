// ui/inspector.js: a small Wireshark. It records packets and shows them in three linked
// panes: packet list, details tree, hex dump. It contains no cryptography: it only
// frames and displays the bytes that crypto.js returned.
//
// ---------- Frame format (invented for this project) ----------
//
//   offset 0        1 byte    message type (see TYPES)
//   then, for each field:
//                   2 bytes   length of the field, big-endian (so at most 65535;
//                             the chat inputs stop at 1000 characters)
//                   n bytes   the field itself
//
//   Example, Encaps:  02 | 00 20 | ct1 (32 B) | 04 40 | ct2 (1088 B)   = 1125 bytes
//
// ---------- Packet model ----------
//
//   { no, time, src, dst, proto, type, info,
//     kems,     // Set of 'x25519' / 'mlkem': which KEMs have bytes in this packet
//     onWire,   // false for local events, which have no bytes
//     bytes,    // the whole frame (Uint8Array)
//     fields }  // tree of { text, start, end, kem?, children? }
//
// Every field stores WHERE its bytes are in the frame (start included, end excluded).
// This is what links the tree and the hex dump: both speak in offsets.

import { compileFilter } from './filter.js';

const TYPES = {
  KeyShare: { tag: 0x01, proto: 'PQHS' },
  Encaps: { tag: 0x02, proto: 'PQHS' },
  Message: { tag: 0x10, proto: 'PQMSG' },
  OracleQuery: { tag: 0xe1, proto: 'ORACLE' },  // attack demos: Eve -> Bob
  OracleAnswer: { tag: 0xe2, proto: 'ORACLE' }, // attack demos: Bob -> Eve
};
const PROTO_NAME = {
  PQHS: 'PQ Handshake Protocol (PQHS)',
  PQMSG: 'PQ Message Protocol (PQMSG)',
  ORACLE: 'Decapsulation Oracle (ORACLE)',
};
const LENGTH_BYTES = 2;

const $ = id => document.getElementById(id);
const hex = (n, digits) => n.toString(16).padStart(digits, '0');
const plural = n => `${n} byte${n === 1 ? '' : 's'}`;

const KEM_NAME = { classic: 'x25519', pq: 'mlkem' }; // colour class -> name in filters

export const packets = [];
let startTime = 0;
let selected = null;      // the packet shown in the tree and in the hex dump
let userSelected = false; // until the user picks a row, the selection follows new packets

// ===================================================================
// Recording
// ===================================================================

// Empties the capture and restarts the clock.
export function clearCapture() {
  packets.length = 0;
  startTime = performance.now();
  selected = null;
  userSelected = false;
  $('packet-rows').replaceChildren();
  updateCount();
  renderDetails();
}

// Records a packet sent on the wire, and returns it.
//   parts: [{ name, bytes, kem?: 'classic' | 'pq', split?: [{ name, bytes: length }] }]
//   split names the sub-ranges of a field, e.g. ciphertext and tag.
export function capture({ src, dst, type, title, info, parts }) {
  const { tag, proto } = TYPES[type];
  for (const { name, bytes } of parts) {
    if (!(bytes instanceof Uint8Array)) {
      throw new Error(`${name} is not a Uint8Array. Check the function that returns it.`);
    }
  }

  const size = 1 + parts.reduce((n, p) => n + LENGTH_BYTES + p.bytes.length, 0);
  const bytes = new Uint8Array(size);
  bytes[0] = tag;
  const tree = [{ text: `Type: ${type} (0x${hex(tag, 2)})`, start: 0, end: 1 }];

  let at = 1;
  for (const part of parts) {
    const length = part.bytes.length;
    const value = at + LENGTH_BYTES; // where the field's own bytes begin
    new DataView(bytes.buffer).setUint16(at, length); // big-endian by default
    bytes.set(part.bytes, value);

    const children = [{ text: `Length: ${length}`, start: at, end: value }];
    let from = value;
    for (const piece of part.split ?? [{ name: 'Value', bytes: length }]) {
      const to = from + piece.bytes;
      children.push({ text: `${piece.name}: ${preview(bytes.subarray(from, to))}`, start: from, end: to, kem: part.kem });
      from = to;
    }
    tree.push({ text: `${part.name}: ${plural(length)}`, start: at, end: from, kem: part.kem, children });
    at = from;
  }

  const fields = [{ text: `${PROTO_NAME[proto]}, ${title}`, start: 0, end: size, open: true, children: tree }];
  const kems = new Set(parts.filter(p => p.kem).map(p => KEM_NAME[p.kem]));
  return add({ src, dst, proto, type, info, kems, onWire: true, bytes, fields });
}

// Records something that happened locally and was NOT sent. rows: lines for the tree.
export function captureLocal({ src, dst, proto, type, title, info, rows }) {
  const children = [...rows, 'Local event: not sent on the wire'].map(text => ({ text, start: 0, end: 0 }));
  const fields = [{ text: `${PROTO_NAME[proto]}, ${title}`, start: 0, end: 0, open: true, children }];
  return add({ src, dst, proto, type, info: `${info} [local, not sent]`, kems: new Set(), onWire: false, bytes: new Uint8Array(0), fields });
}

function preview(bytes, max = 12) {
  const text = Array.from(bytes.subarray(0, max), b => hex(b, 2)).join('');
  return text + (bytes.length > max ? '…' : '');
}

function add(packet) {
  packet.no = packets.length + 1;
  packet.time = (performance.now() - startTime) / 1000;
  const { no, src, dst, bytes, onWire } = packet;
  const size = onWire ? plural(bytes.length) : 'local event, 0 bytes on the wire';
  packet.fields.unshift({
    text: `Frame ${no}: ${size}`, start: 0, end: bytes.length, children: [
      { text: `Time since session start: ${packet.time.toFixed(6)} s`, start: 0, end: 0 },
      { text: `Source: ${src}`, start: 0, end: 0 },
      { text: `Destination: ${dst}`, start: 0, end: 0 },
    ],
  });
  packets.push(packet);
  addRow(packet);
  updateCount();
  if (!userSelected && (onWire || !selected) && filter(packet)) selectPacket(packet);
  return packet;
}

// ===================================================================
// Pane 1: packet list
// ===================================================================

function addRow(packet) {
  const tr = document.createElement('tr');
  tr.className = `${packet.proto.toLowerCase()} ${packet.onWire ? '' : 'local'} ${[packet.src, packet.dst].includes('Eve') ? 'attacker' : ''}`;
  tr.dataset.no = packet.no;
  tr.hidden = !filter(packet);
  tr.tabIndex = packets.length === 1 ? 0 : -1;
  tr.setAttribute('aria-selected', 'false');
  const cells = [
    packet.no, packet.time.toFixed(6), packet.src, packet.dst, packet.proto,
    packet.onWire ? packet.bytes.length : '–', packet.info,
  ];
  for (const text of cells) {
    const td = document.createElement('td');
    td.textContent = text;
    if (['Alice', 'Bob', 'Eve'].includes(text)) td.className = `who ${text.toLowerCase()}`;
    tr.append(td);
  }
  tr.lastChild.title = packet.info; // the column may be cut off
  $('packet-rows').append(tr);
  const list = $('packet-list');
  if (!userSelected) list.scrollTop = list.scrollHeight;
}

function selectPacket(packet) {
  selected = packet;
  for (const tr of $('packet-rows').children) {
    const on = Number(tr.dataset.no) === packet.no;
    tr.setAttribute('aria-selected', on);
    tr.tabIndex = on ? 0 : -1; // Tab enters the list once, arrows move inside it
    if (on) scrollInside($('packet-list'), tr);
  }
  renderDetails();
}

$('packet-rows').addEventListener('click', e => pickRow(e.target.closest('tr')));
$('packet-rows').addEventListener('keydown', e => {
  const row = e.target.closest('tr');
  const visible = [...$('packet-rows').children].filter(tr => !tr.hidden);
  const at = visible.indexOf(row);
  const next = {
    ArrowDown: visible[at + 1] ?? row, ArrowUp: visible[at - 1] ?? row,
    Home: visible[0], End: visible.at(-1),
    Enter: row, ' ': row,
  }[e.key];
  if (next === undefined) return; // not one of our keys
  e.preventDefault();
  pickRow(next);
});

function pickRow(tr) {
  if (!tr) return;
  userSelected = true;
  tr.focus({ preventScroll: true });
  selectPacket(packets.find(p => p.no === Number(tr.dataset.no)));
}

// ===================================================================
// Display filter (the language itself is in filter.js)
// ===================================================================

let filter = () => true;

$('filter').addEventListener('input', () => {
  const box = $('filter');
  try {
    filter = compileFilter(box.value);
    box.dataset.state = box.value.trim() ? 'valid' : '';
    box.setAttribute('aria-invalid', 'false');
  } catch (e) {
    // Invalid, perhaps only half typed: say why and keep the last valid filter
    box.dataset.state = 'invalid';
    box.setAttribute('aria-invalid', 'true');
    $('filter-status').textContent = e.message;
    return;
  }
  for (const tr of $('packet-rows').children) tr.hidden = !filter(packets[tr.dataset.no - 1]);
  updateCount();
  // If the selected packet is now hidden, move to the first visible one
  if (!selected || !filter(selected)) {
    const first = packets.find(filter);
    if (first) selectPacket(first);
  }
});

function updateCount() {
  const shown = packets.filter(filter).length;
  if ($('filter').dataset.state !== 'invalid') {
    $('filter-status').textContent = shown === packets.length
      ? `${shown} packet${shown === 1 ? '' : 's'}` : `${shown} of ${packets.length} packets`;
  }
  $('packet-empty').hidden = shown > 0;
  $('packet-empty').textContent = packets.length
    ? 'No packet matches this filter.' : 'No packets yet. Start a handshake to capture some.';
  $('btn-export').disabled = packets.length === 0;
}

// ===================================================================
// Export
// ===================================================================

// The capture as a plain object for JSON: all the packets, whatever the filter shows.
// Only the fields listed here are exported, with bytes written as hex.
export function exportCapture() {
  const field = ({ text, start, end, children }) => ({ text, start, end, children: children?.map(field) });
  return packets.map(({ no, time, src, dst, proto, type, info, onWire, bytes, fields }) => ({
    no, time: Number(time.toFixed(6)), src, dst, proto, type, info, onWire,
    length: bytes.length,
    hex: preview(bytes, Infinity),
    fields: fields.map(field),
  }));
}

// ===================================================================
// Pane 2: details tree
// ===================================================================

let nodes = [];         // the tree of the selected packet, flattened: [{ field, li, parent }]
let selectedNode = null;

function renderDetails() {
  nodes = [];
  selectedNode = null;
  $('tree').replaceChildren();
  $('tree-empty').hidden = selected !== null;
  if (selected) {
    $('tree').append(...selected.fields.map(f => treeItem(f, null)));
    nodes[0].li.tabIndex = 0;
  }
  renderHex();
}

function treeItem(field, parent) {
  const li = document.createElement('li');
  li.setAttribute('role', 'treeitem');
  li.setAttribute('aria-selected', 'false');
  li.tabIndex = -1;
  const node = { field, li, parent };
  nodes.push(node);

  const row = document.createElement('div');
  row.className = `tree-row ${field.kem ?? ''}`;
  row.textContent = field.text;
  li.append(row);

  if (field.children) {
    const group = document.createElement('ul');
    group.setAttribute('role', 'group');
    group.append(...field.children.map(child => treeItem(child, node)));
    li.append(group);
    setOpen(node, Boolean(field.open));
  }
  return li;
}

function setOpen(node, open) {
  node.li.setAttribute('aria-expanded', open);
  node.li.querySelector('ul').hidden = !open;
}
const isOpen = node => node.li.getAttribute('aria-expanded') === 'true';

function selectNode(node, { focus = false } = {}) {
  for (let p = node.parent; p; p = p.parent) setOpen(p, true); // make sure it is visible
  for (const n of nodes) {
    n.li.setAttribute('aria-selected', n === node);
    n.li.tabIndex = n === node ? 0 : -1;
  }
  selectedNode = node;
  if (focus) node.li.focus({ preventScroll: true });
  scrollInside($('tree-pane'), node.li.firstChild);
  highlight(node.field.start, node.field.end);
}

const nodeOf = el => nodes.find(n => n.li === el.closest('li'));

$('tree').addEventListener('click', e => {
  const node = nodeOf(e.target);
  if (!node) return;
  // The triangle occupies the left edge of the row, before the text
  const row = node.li.firstChild;
  const onTriangle = e.clientX < row.getBoundingClientRect().left + parseFloat(getComputedStyle(row).paddingLeft);
  if (node.field.children && onTriangle) setOpen(node, !isOpen(node));
  selectNode(node, { focus: true });
});
$('tree').addEventListener('dblclick', e => {
  const node = nodeOf(e.target);
  if (node?.field.children) setOpen(node, !isOpen(node));
});
$('tree').addEventListener('keydown', e => {
  const node = nodeOf(e.target);
  const visible = nodes.filter(n => n.li.offsetParent !== null);
  const at = visible.indexOf(node);
  const canOpen = Boolean(node.field.children);
  const go = target => target && selectNode(target, { focus: true });
  switch (e.key) {
    case 'ArrowDown': go(visible[at + 1]); break;
    case 'ArrowUp': go(visible[at - 1]); break;
    case 'Home': go(visible[0]); break;
    case 'End': go(visible.at(-1)); break;
    case 'ArrowRight': canOpen && !isOpen(node) ? setOpen(node, true) : canOpen && go(visible[at + 1]); break;
    case 'ArrowLeft': canOpen && isOpen(node) ? setOpen(node, false) : go(node.parent); break;
    case 'Enter': case ' ': go(node); break;
    default: return;
  }
  e.preventDefault();
});

// ===================================================================
// Pane 3: hex dump
// ===================================================================

let byteCells = []; // byteCells[offset] = [hex element, ASCII element]
let highlighted = [0, 0];

function renderHex() {
  byteCells = [];
  highlighted = [0, 0];
  $('hex').replaceChildren();
  $('hex-pane').scrollTop = 0;
  $('hex-empty').hidden = !selected || selected.onWire;
  if (!selected) return;

  const { bytes } = selected;
  const kemAt = kemByOffset(selected);
  const cell = (text, i) => {
    const span = document.createElement('span');
    span.textContent = text;
    span.dataset.at = i;
    if (kemAt[i]) span.className = kemAt[i];
    return span;
  };

  for (let row = 0; row < bytes.length; row += 16) {
    const line = document.createElement('div');
    const offset = document.createElement('span');
    offset.className = 'offset';
    offset.textContent = `${hex(row, 4)}  `;
    const ascii = [];
    line.append(offset);
    for (let i = row; i < row + 16; i++) {
      if (i === row + 8) line.append(' '); // gap in the middle, as Wireshark does
      if (i >= bytes.length) { line.append('   '); continue; }
      const b = bytes[i];
      const h = cell(`${hex(b, 2)} `, i);
      const a = cell(b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.', i);
      byteCells[i] = [h, a];
      line.append(h);
      ascii.push(a);
    }
    line.append(' ', ...ascii);
    $('hex').append(line);
  }
}

// Which KEM each byte belongs to, so that the dump can use the amber / violet colours.
function kemByOffset(packet) {
  const map = [];
  const visit = f => {
    if (f.kem && !f.children) map.fill(f.kem, f.start, f.end);
    f.children?.forEach(visit);
  };
  map.length = packet.bytes.length;
  packet.fields.forEach(visit);
  return map;
}

function highlight(start, end) {
  const paint = ([from, to], on) => {
    for (let i = from; i < to; i++) for (const el of byteCells[i]) el.classList.toggle('hit', on);
  };
  paint(highlighted, false);
  highlighted = [start, end];
  paint(highlighted, true);
  if (end > start) scrollInside($('hex-pane'), byteCells[start][0].parentNode);
}

// Clicking a byte selects the smallest field that contains it.
$('hex').addEventListener('click', e => {
  const at = Number(e.target.dataset.at ?? NaN);
  if (Number.isNaN(at)) return;
  const size = n => n.field.end - n.field.start;
  const containing = nodes.filter(n => n.field.start <= at && at < n.field.end);
  selectNode(containing.reduce((best, n) => (size(n) < size(best) ? n : best)));
});

// ===================================================================

// Scrolls only `box`, just enough to show `el`. (scrollIntoView would also move the page.)
function scrollInside(box, el) {
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const top = b.top + (box.querySelector('thead')?.offsetHeight ?? 0); // sticky header
  if (r.top < top) box.scrollTop -= top - r.top;
  else if (r.bottom > b.top + box.clientHeight) box.scrollTop += r.bottom - b.top - box.clientHeight;
}
