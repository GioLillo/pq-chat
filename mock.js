// mock.js: MOCK MODE, NO REAL CRYPTOGRAPHY.
//
// A stand-in for crypto.js, used only to preview the UI. app.js loads it only when
// the URL contains ?mock=1; it is never used by default.
//
// It exports the same names as crypto.js, but:
//   - every key and ciphertext is just random bytes OF THE CORRECT SIZE;
//   - "decaps", "combine" and "decrypt" compute nothing: they look up in a table (a Map)
//     what the matching call produced earlier. That is why Alice and Bob always agree.

// The byte helpers are not cryptography, so the real ones are reused.
import { toHex } from './crypto.js';
export { concat, xor, equal, toHex, LABEL, librariesLoaded } from './crypto.js';

// Real sizes in bytes (the ML-KEM-768 ones are from FIPS 203).
const SIZE = {
  key: 32,
  x25519: { pk: 32, sk: 32, ct: 32 },
  mlkem: { pk: 1184, sk: 2400, ct: 1088 },
  gcm: { iv: 12, tag: 16 },
};

const random = n => crypto.getRandomValues(new Uint8Array(n));
const hex = bytes => toHex(bytes, Infinity); // full hex string, used as a table key

// ---------- The two fake KEMs ----------

const keysByCt = new Map(); // ct (hex) -> the K handed out by the fake encaps

const fakeKeygen = size => ({ pk: random(size.pk), sk: random(size.sk) });

function fakeEncaps(size) {
  const K = random(SIZE.key);
  const ct = random(size.ct);
  keysByCt.set(hex(ct), K);
  return { K, ct };
}

// Unknown ciphertext: return an unrelated random key.
const fakeDecaps = ct => keysByCt.get(hex(ct)) ?? random(SIZE.key);

export const pqKeygen = () => fakeKeygen(SIZE.mlkem);
export const pqEncaps = pk => fakeEncaps(SIZE.mlkem);
export const pqDecaps = (sk, ct) => fakeDecaps(ct);

export const classicKeygen = () => fakeKeygen(SIZE.x25519);
export const classicEncaps = pk => fakeEncaps(SIZE.x25519);
export const classicDecaps = (sk, ct) => fakeDecaps(ct);

// ---------- The fake combiner ----------

const combined = new Map(); // inputs -> random K, so that equal inputs give equal outputs

export function combine(mode, K1, K2, ct1, ct2) {
  const inputs = [mode, ...[K1, K2, ct1, ct2].map(hex)].join('|');
  if (!combined.has(inputs)) combined.set(inputs, random(SIZE.key));
  return combined.get(inputs);
}

// ---------- The fake DEM ----------

const plaintexts = new Map(); // c (hex) -> the original text

export async function demEncrypt(K, plaintext) {
  const length = new TextEncoder().encode(plaintext).length; // bytes, not characters
  const c = random(length + SIZE.gcm.tag);
  plaintexts.set(hex(c), plaintext);
  return { iv: random(SIZE.gcm.iv), c };
}

export async function demDecrypt(K, { iv, c }) {
  if (!plaintexts.has(hex(c))) throw new Error('Mock decryption: unknown ciphertext');
  return plaintexts.get(hex(c));
}

// ---------- Fake attacks ----------
// Same names as attacks.js. They attack nothing: Eve sends one random query, then the
// outcome is SCRIPTED to be the one expected from the theory. A "successful" attack is
// simply handed the real key; a failed one guesses at random.

const realKeys = new Map(); // ct1 (hex) -> the key of that session

const scripted = winsAgainst => async (eve, oracle) => {
  await oracle(random(SIZE.x25519.ct), random(SIZE.mlkem.ct));
  return eve.mode === winsAgainst ? realKeys.get(hex(eve.ct1)) : random(SIZE.key);
};

export const mockAttacks = {
  makeOracle({ mode, sk1, sk2 }, { ct1, ct2 }) {
    realKeys.set(hex(ct1), combine(mode, classicDecaps(sk1, ct1), pqDecaps(sk2, ct2), ct1, ct2));
    return () => random(SIZE.key);
  },
  attackXor: scripted('xor'),
  attackHash: scripted('hash'),
};
