// crypto.js: the "brain" of PQ Chat.
// You write the functions marked TODO (phases 1-3). The helpers at the bottom are ready to use.
//
// Libraries (loaded from a CDN, nothing to install):
//   ML-KEM-768 -> @noble/post-quantum   https://github.com/paulmillr/noble-post-quantum
//   X25519     -> @noble/curves         https://github.com/paulmillr/noble-curves
//   SHA3-256   -> @noble/hashes         https://github.com/paulmillr/noble-hashes
// If an import fails, check the exact file name in the library's README.

import { ml_kem768 } from 'https://esm.sh/@noble/post-quantum@0.5/ml-kem.js';
import { x25519 } from 'https://esm.sh/@noble/curves@2/ed25519.js';
import { sha3_256 } from 'https://esm.sh/@noble/hashes@2/sha3.js';

// Phase 0: check that the libraries are loaded.
export const librariesLoaded =
  typeof ml_kem768?.keygen === 'function' &&
  typeof x25519?.getSharedSecret === 'function' &&
  typeof sha3_256 === 'function';


// ===================================================================
// PHASE 1a: post-quantum KEM (ML-KEM-768)
// The library already is a KEM: you only need to wrap it with uniform names.
// Every function returns Uint8Array values.
// ===================================================================

export function pqKeygen() {
  // TODO: use ml_kem768.keygen() -> { publicKey, secretKey }
  // return { pk: ..., sk: ... };
  throw new Error('TODO: pqKeygen');
}

export function pqEncaps(pk) {
  // TODO: use ml_kem768.encapsulate(pk) -> { cipherText, sharedSecret }
  // return { K: ..., ct: ... };
  throw new Error('TODO: pqEncaps');
}

export function pqDecaps(sk, ct) {
  // TODO: use ml_kem768.decapsulate(ct, sk) -> the key K (32 bytes)
  throw new Error('TODO: pqDecaps');
}


// ===================================================================
// PHASE 1b: classical KEM from X25519 (Diffie-Hellman)
// Here you build the KEM yourself:
//   keygen:  Bob picks a secret b, publishes B = g^b
//   encaps:  Alice picks a one-time secret a; ct = g^a, K = DH(a, B)
//   decaps:  Bob computes K = DH(b, ct)
// Useful functions: x25519.utils.randomSecretKey(), x25519.getPublicKey(sk),
//                   x25519.getSharedSecret(sk, pk)
// ===================================================================

export function classicKeygen() {
  // TODO
  throw new Error('TODO: classicKeygen');
}

export function classicEncaps(pk) {
  // TODO
  throw new Error('TODO: classicEncaps');
}

export function classicDecaps(sk, ct) {
  // TODO
  throw new Error('TODO: classicDecaps');
}


// ===================================================================
// PHASE 2: the combiner (Lecture 11)
//   'xor'  -> K1 ⊕ K2
//   'hash' -> SHA3-256(K1 ‖ K2)
//   'bind' -> SHA3-256(LABEL ‖ K1 ‖ K2 ‖ ct1 ‖ ct2)   (Def. 49, Thm. 11.5)
// Ready-made helpers: xor(a, b), concat(...arrays), LABEL
// ===================================================================

export const LABEL = new TextEncoder().encode('PQChat-v1');

export function combine(mode, K1, K2, ct1, ct2) {
  // TODO
  throw new Error('TODO: combine');
}


// ===================================================================
// PHASE 3: the DEM (Lecture 8): AES-256-GCM from the browser (crypto.subtle)
//   encrypt: random 12-byte iv, then crypto.subtle.encrypt
//   decrypt: crypto.subtle.decrypt (throws an error if the ciphertext was tampered with)
// These functions are "async": use await.
// ===================================================================

export async function demEncrypt(K, plaintext /* string */) {
  // TODO: 1) const key = await crypto.subtle.importKey('raw', K, 'AES-GCM', false, ['encrypt'])
  //       2) const iv = crypto.getRandomValues(new Uint8Array(12))
  //       3) const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key,
  //                                     new TextEncoder().encode(plaintext)))
  //       4) return { iv, c }
  throw new Error('TODO: demEncrypt');
}

export async function demDecrypt(K, { iv, c }) {
  // TODO: mirror demEncrypt, with ['decrypt'] and new TextDecoder().decode(...)
  throw new Error('TODO: demDecrypt');
}


// ===================================================================
// Ready-made helpers (not cryptography, just byte handling)
// ===================================================================

export function concat(...arrays) {
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let off = 0;
  for (const a of arrays) { out.set(a, off); off += a.length; }
  return out;
}

export function xor(a, b) {
  if (a.length !== b.length) throw new Error('xor: different lengths');
  return a.map((x, i) => x ^ b[i]);
}

export function equal(a, b) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export function toHex(bytes, max = 24) {
  const h = Array.from(bytes.slice(0, max), b => b.toString(16).padStart(2, '0')).join('');
  return bytes.length > max ? h + '…' : h;
}
