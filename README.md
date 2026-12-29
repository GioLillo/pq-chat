# Post-Quantum Chat (PQ Chat)

**An interactive demo of hybrid post-quantum key exchange: how two keys are combined into one, and what goes wrong when they are combined badly.**

A small chat shows what the key is for, and a Wireshark-style Inspector shows every byte. It is not a messaging app: Alice, Bob and Eve all live in the same page.

Alice and Bob agree on a session key using **two** key encapsulation mechanisms at once:

- **X25519**: classical elliptic-curve Diffie–Hellman. Battle-tested, but broken by a large quantum computer (Shor's algorithm).
- **ML-KEM-768**: the NIST post-quantum standard (FIPS 203), based on lattices (Module-LWE). Resists quantum attacks, but is much younger.

The two keys are merged into one with a **KEM combiner**, so that the session can stay secure as long as *at least one* of the two schemes holds. Browsers and CDNs already use this pair of schemes in TLS, combined in their own way. *At least one* is enough only if the combiner is a good one, and that is what this demo is about. Messages are then encrypted with **AES-256-GCM**, following the KEM/DEM paradigm of hybrid encryption.

> Educational project. **Not for real-world use.**
>
> ML-KEM, X25519 and SHA-3 come from the [noble](https://github.com/paulmillr) libraries, and AES-GCM from the browser; I did not implement them. `noble-curves` and `noble-hashes` have been independently audited, at the versions listed in their READMEs. `noble-post-quantum`, which provides ML-KEM, has only been audited by its own authors.

<!-- Screenshot placeholder: save a 1280×720 image as docs/screenshot.png, then replace this comment with:
![PQ Chat after a handshake, with the Inspector open](docs/screenshot.png)
-->

> **Status:** the interface is complete, the cryptographic functions are in progress (see the [roadmap](#roadmap)). Until they are finished, use [mock mode](#mock-mode) to see the interface.

## What you can see

- **Step 1, KEM:** an animated key exchange, told with padlocks (public keys), boxes (ciphertexts) and keys, with the technical names in small print. You can pause or skip it. It is an analogy: in X25519 the secret key comes out of the Diffie–Hellman computation, it is not chosen and then locked.
- **Step 2, DEM:** Alice and Bob chat under the shared key, and a column between them shows what Eve gets. Both run in the same browser page; nothing is sent over a real network.
- **Inspector:** a small Wireshark for the session ([details below](#the-inspector)).
- **Why two keys?** The "i" next to the scheme names opens a short illustrated answer, with the cost of each scheme: 2272 bytes per handshake for ML-KEM-768 (1184 public key + 1088 ciphertext), 64 for X25519. The combiner does not change it. Click either drawing for a short animated explanation of the scheme. These are simplified drawings with fixed examples, not implementations.
- **Combiner:** three ways to combine the two keys.

| Combiner | Formula | Robust? |
|---|---|---|
| XOR | `K₁ ⊕ K₂` | ✗ linear: with a decapsulation oracle, the broken half can be stripped off |
| Keys-only hash | `H(K₁ ‖ K₂)` | ✗ the ciphertexts are not bound: a tampered ciphertext can map to the same key |
| Ciphertext-binding | `H(label ‖ K₁ ‖ K₂ ‖ ct₁ ‖ ct₂)` | ✓ IND-CCA secure if either KEM is (Giacon–Heuer–Poettering 2018; Bindel et al. 2019) |

- **Attacks** (the interface is ready, the attacks come in Phase 5): each attack runs side by side against a weak combiner and the safe one, on keys made for the occasion. The page compares Eve's guess with the real key, byte by byte, and the combiner is drawn as a machine that breaks or holds. A failed attack means only that *this* attack did not work, not that the combiner is secure.

## The Inspector

It follows Wireshark's layout, and all its parts are drawn from the same list of packets:

- **Packet list**, coloured by protocol. The arrow keys move the selection.
- **Details tree** and **hex dump**, linked both ways: select a field to highlight its bytes, or click a byte to find its field. X25519 bytes are amber, ML-KEM bytes are violet.
- **Export JSON:** downloads all the captured packets, without the chat plaintext.

The **display filter** has a small language, combined with `&&`, `||`, `!` and brackets:

| Filter | Shows |
|---|---|
| `pqhs`, `pqmsg`, `oracle`, `local` | a protocol, or the events that were not sent |
| `src == alice`, `dst != bob` | sender or receiver |
| `type == encaps` | a packet type |
| `kem == mlkem` | packets that contain ML-KEM bytes |
| `len > 100`, `no <= 3`, `time < 2` | size, number, seconds since the start |

The protocols are invented for this project. Every frame is a 1-byte type followed by fields, each with a 2-byte big-endian length:

| Protocol | Type | Direction | Fields |
|---|---|---|---|
| PQHS | `0x01` KeyShare | Bob → Alice | pk₁, pk₂ |
| PQHS | `0x02` Encaps | Alice → Bob | ct₁, ct₂ |
| PQHS | KeyDerived | local, never sent | combiner and first 8 bytes of K |
| PQMSG | `0x10` Message | both | IV, ciphertext ‖ tag |
| ORACLE | `0xe1` OracleQuery | Eve → Bob | ct₁, ct₂ |
| ORACLE | `0xe2` OracleAnswer | Bob → Eve | key, or nothing if refused |

## How it works

```
Bob                                   Alice
(pk₁, sk₁) ← X25519.keygen
(pk₂, sk₂) ← ML-KEM.keygen
            ── pk₁, pk₂ ──────────▶
                                      (K₁, ct₁) ← X25519.encaps(pk₁)
                                      (K₂, ct₂) ← ML-KEM.encaps(pk₂)
            ◀────────── ct₁, ct₂ ──
K₁ ← X25519.decaps(sk₁, ct₁)
K₂ ← ML-KEM.decaps(sk₂, ct₂)
          K = H(label ‖ K₁ ‖ K₂ ‖ ct₁ ‖ ct₂)   (both sides)
          messages: AES-256-GCM under K
```

X25519 is not natively a KEM, so it is wrapped as one: `ct₁ = g^a` for a fresh secret `a`, and `K₁ = DH(a, pk₁)`.

## Run locally

```bash
git clone <this repo>
cd pq-chat
python3 -m http.server 8000
# then open http://localhost:8000
```

No build step and nothing to install. The libraries and fonts are loaded from CDNs, so you need an internet connection.

## Mock mode

`http://localhost:8000/?mock=1` shows the whole interface **without any real cryptography**, under a permanent banner:

- Keys and ciphertexts are random bytes of the correct sizes.
- "Decryption" returns the original text from a table.
- Attack results are scripted to match the theory and marked "Simulated". They prove nothing about the combiners.

The code is in `mock.js`, which is loaded only with `?mock=1`. Without it, a function that is not written yet shows a hint such as "Phase 1a: implement pqKeygen in crypto.js".

## Project structure

| File | Role |
|---|---|
| `index.html` | Page structure |
| `style.css` | Styling; the colour language is defined at the top |
| `doodles.svg` | The drawings behind the chat |
| `crypto.js` | The cryptography: KEMs, combiners, DEM |
| `attacks.js` | The attack demos and the decapsulation oracle (Phase 5) |
| `app.js` | The story of the handshake, chat, tabs, attacks |
| `ui/inspector.js` | Packet model, packet list, details tree, hex dump, export |
| `ui/filter.js` | The display filter language |
| `ui/stream.js` | The "What Eve sees" column |
| `ui/handshake-anim.js` | The animated key exchange: objects, movements, pause and skip |
| `ui/attack-lab.js` | The picture of an attack: two combiners side by side |
| `ui/scheme-tour.js` | The animated explanations of X25519 and ML-KEM |
| `ui/check-crypto.js` | Clear errors when `crypto.js` returns the wrong kind of value |
| `mock.js` | Mock mode: random bytes, no cryptography |

Colours have one meaning everywhere: blue is Alice, green is Bob, amber is X25519, violet is ML-KEM, red is the attacker.

## Roadmap

- [x] Phase 0: layout, libraries loaded
- [ ] Phase 1: the two KEMs (ML-KEM-768, X25519 wrapped as a KEM)
- [ ] Phase 2: combiners (xor / hash / ciphertext-binding)
- [ ] Phase 3: DEM (AES-256-GCM)
- [x] Phase 4: interface and Inspector
- [ ] Phase 5: combiner attack demos (interface ready, attacks to do)
- [ ] Phase 6: GitHub Pages + demo GIF

## References

- NIST, *FIPS 203: Module-Lattice-Based Key-Encapsulation Mechanism Standard*, 2024.
- F. Giacon, F. Heuer, B. Poettering, *KEM Combiners*, PKC 2018.
- N. Bindel, J. Brendel, M. Fischlin, B. Goncalves, D. Stebila, *Hybrid Key Encapsulation Mechanisms and Authenticated Key Exchange*, PQCrypto 2019.
- R. Cramer, V. Shoup, *Design and Analysis of Practical Public-Key Encryption Schemes Secure against Adaptive Chosen Ciphertext Attack*, SIAM J. Comput. 2003 (KEM/DEM).
