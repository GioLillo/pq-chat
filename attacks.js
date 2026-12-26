// attacks.js: the attack demos (phase 5).
// You write the three functions marked TODO. The UI around them is ready (see "Attacks"
// in app.js): it runs them against the current session, whatever its combiner is.
//
// While a function still throws its TODO error, its card shows "Coming soon".
// Delete the throw line when the function is finished.
// Import what you need from './crypto.js'.
//
// Names used below (all values are Uint8Array):
//   pk1, sk1, ct1   X25519
//   pk2, sk2, ct2   ML-KEM-768
//   K               the session key Eve wants (32 bytes)


// The decapsulation oracle: Bob's side of the security game. Eve may ask it to
// decapsulate ciphertexts of her choice.
//
//   secrets:    { mode, sk1, sk2 }   mode is 'xor' | 'hash' | 'bind'
//   challenge:  { ct1, ct2 }         the ciphertexts of the session under attack
//
// Returns a function  oracle(ct1, ct2)  that returns
//   - the combined key K for those ciphertexts (Uint8Array), or
//   - null if the query is not allowed. Which queries must be refused, and why, is part
//     of the security definition: that decision is yours.
export function makeOracle(secrets, challenge) {
  // TODO
  throw new Error('TODO: makeOracle');
}


// Attack A: X25519 is broken, for example by a quantum computer.
//
//   eve:     { mode, pk1, pk2, ct1, ct2, sk1 }
//            what Eve saw on the wire, plus sk1: this models "X25519 is broken"
//   oracle:  async (ct1, ct2) => K | null
//            your oracle, wrapped by the UI so that every query appears in the Inspector.
//            Call it with await.
//
// Returns Eve's guess for the session key (Uint8Array), or null if she gives up.
// The UI compares the guess with the real key, so do not check it here.
export async function attackXor(eve, oracle) {
  // TODO
  throw new Error('TODO: attackXor');
}


// Attack B: Eve tampers with a ciphertext.
//
//   eve:     { mode, pk1, pk2, ct1, ct2 }   only what Eve saw on the wire
//   oracle:  as in Attack A
//
// Returns Eve's guess for the session key (Uint8Array), or null if she gives up.
export async function attackHash(eve, oracle) {
  // TODO
  throw new Error('TODO: attackHash');
}
