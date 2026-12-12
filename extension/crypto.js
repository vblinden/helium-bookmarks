import { WORDLIST } from './wordlist.js';

const TEXT = new TextEncoder();
const WORD_SET = new Set(WORDLIST);
const NAMESPACE = 'helium-bookmarks:v2';

export function normalizePhrase(phrase) {
  return String(phrase || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ');
}

export function generatePhrase() {
  // 32 bytes → 24 BIP39 words (256-bit entropy).
  const entropy = crypto.getRandomValues(new Uint8Array(32));
  return entropyToMnemonic(entropy);
}

export function isValidPhrase(phrase) {
  const words = normalizePhrase(phrase).split(' ');
  // New chains are 24 words; 12-word phrases still validate for older joins.
  if (words.length !== 12 && words.length !== 24) {
    return false;
  }
  if (findInvalidWord(words)) {
    return false;
  }

  try {
    mnemonicToEntropy(normalizePhrase(phrase));
    return true;
  } catch {
    return false;
  }
}

// Keys come from the phrase's entropy through HKDF, one label per purpose, so
// the server (which sees chainId and authToken) learns nothing about encKey.
// First word that isn't in the BIP39 list, for inline feedback while typing.
export function findInvalidWord(words) {
  return words.find((word) => word && !WORD_SET.has(word)) || null;
}

export async function deriveSyncKeys(phrase) {
  const normalized = normalizePhrase(phrase);
  if (!isValidPhrase(normalized)) {
    throw new Error('That sync phrase is not valid. Check every word and try again.');
  }

  const ikm = await crypto.subtle.importKey(
    'raw',
    mnemonicToEntropy(normalized),
    'HKDF',
    false,
    ['deriveBits', 'deriveKey'],
  );
  const params = (label) => ({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: TEXT.encode(NAMESPACE),
    info: TEXT.encode(label),
  });

  const chainId = bytesToHex(new Uint8Array(await crypto.subtle.deriveBits(params('chain-id'), ikm, 256)));
  const authToken = bytesToHex(new Uint8Array(await crypto.subtle.deriveBits(params('auth-token'), ikm, 256)));
  const encKey = await crypto.subtle.deriveKey(
    params('record-key'),
    ikm,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );

  return { chainId, authToken, encKey, phrase: normalized };
}

const PAD_BLOCK = 256;

// `context` (chain + record guid) is bound as associated data, so the server
// can't swap or replay ciphertexts between records. Plaintext is padded to a
// multiple of PAD_BLOCK so ciphertext length doesn't reveal URL length.
export async function encryptPayload(encKey, payload, context) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const json = JSON.stringify(payload);
  const padded = json + ' '.repeat((PAD_BLOCK - (TEXT.encode(json).length % PAD_BLOCK)) % PAD_BLOCK);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: TEXT.encode(context) },
    encKey,
    TEXT.encode(padded),
  );
  const packed = new Uint8Array(iv.length + encrypted.byteLength);
  packed.set(iv, 0);
  packed.set(new Uint8Array(encrypted), iv.length);
  return bytesToBase64(packed);
}

export async function decryptPayload(encKey, ciphertext, context) {
  const packed = base64ToBytes(ciphertext);
  if (packed.length < 29) {
    throw new Error('Ciphertext is too short');
  }
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: packed.slice(0, 12), additionalData: TEXT.encode(context) },
    encKey,
    packed.slice(12),
  );
  return JSON.parse(new TextDecoder().decode(decrypted));
}

function bytesToHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function entropyToMnemonic(entropy) {
  const checksumBits = checksum(entropy).slice(0, (entropy.length * 8) / 32);
  const bits = bytesToBits(entropy) + checksumBits;
  const words = [];
  for (let i = 0; i < bits.length; i += 11) {
    const index = parseInt(bits.slice(i, i + 11), 2);
    words.push(WORDLIST[index]);
  }
  return words.join(' ');
}

function mnemonicToEntropy(mnemonic) {
  const words = mnemonic.split(' ');
  const bits = words.map((word) => {
    const index = WORDLIST.indexOf(word);
    if (index < 0) {
      throw new Error('Unknown word');
    }
    return index.toString(2).padStart(11, '0');
  }).join('');

  const divider = Math.floor(bits.length / 33) * 32;
  const entropyBits = bits.slice(0, divider);
  const checksumBits = bits.slice(divider);
  const entropy = bitsToBytes(entropyBits);
  const expected = checksum(entropy).slice(0, checksumBits.length);
  if (checksumBits !== expected) {
    throw new Error('Invalid checksum');
  }
  return entropy;
}

function checksum(entropy) {
  // SHA-256 via sync SubtleCrypto isn't available; use a tiny sync sha256.
  return bytesToBits(sha256(entropy));
}

function bytesToBits(bytes) {
  return [...bytes].map((b) => b.toString(2).padStart(8, '0')).join('');
}

function bitsToBytes(bits) {
  const bytes = new Uint8Array(bits.length / 8);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  return bytes;
}

function bytesToBase64(bytes) {
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// Compact SHA-256 for BIP39 checksum (sync).
function sha256(data) {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);

  const bytes = new Uint8Array(data);
  const bitLen = bytes.length * 8;
  const withPad = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  withPad.set(bytes);
  withPad[bytes.length] = 0x80;
  const view = new DataView(withPad.buffer);
  view.setUint32(withPad.length - 4, bitLen >>> 0);
  view.setUint32(withPad.length - 8, Math.floor(bitLen / 0x100000000));

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < withPad.length; i += 64) {
    for (let j = 0; j < 16; j += 1) {
      w[j] = view.getUint32(i + j * 4);
    }
    for (let j = 16; j < 64; j += 1) {
      const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let j = 0; j < 64; j += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[j] + w[j]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0);
  outView.setUint32(4, h1);
  outView.setUint32(8, h2);
  outView.setUint32(12, h3);
  outView.setUint32(16, h4);
  outView.setUint32(20, h5);
  outView.setUint32(24, h6);
  outView.setUint32(28, h7);
  return out;
}
