// Fractional order keys: strings that sort lexicographically, with a new key
// always available between any two. Inserting or moving one bookmark only
// changes that bookmark's key, so siblings don't need to be re-synced.

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE = DIGITS.length;

function digit(char) {
  const value = DIGITS.indexOf(char);
  if (value < 0) {
    throw new Error(`Invalid order key character: ${char}`);
  }
  return value;
}

// Midpoint of a < b, where '' means the start and null means the end. Keys
// never end in '0', which guarantees there's always room before them.
function midpoint(a, b) {
  if (b !== null) {
    let n = 0;
    while ((a[n] || '0') === b[n]) {
      n += 1;
    }
    if (n > 0) {
      return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
    }
  }
  const low = a ? digit(a[0]) : 0;
  const high = b !== null ? digit(b[0]) : BASE;
  if (high - low > 1) {
    return DIGITS[Math.round((low + high) / 2)];
  }
  if (b !== null && b.length > 1) {
    return b.slice(0, 1);
  }
  return DIGITS[low] + midpoint(a.slice(1), null);
}

// Appending and prepending step one digit instead of halving, so adding
// bookmarks to the end of a folder one by one keeps keys short.
function keyAfter(a) {
  if (!a) {
    return midpoint('', null);
  }
  const d = digit(a[0]);
  return d < BASE - 1 ? DIGITS[d + 1] : DIGITS[d] + keyAfter(a.slice(1));
}

function keyBefore(b) {
  const d = digit(b[0]);
  if (d > 1) {
    return DIGITS[d - 1];
  }
  return d === 1 ? `0${midpoint('', null)}` : `0${keyBefore(b.slice(1))}`;
}

export function keyBetween(a = null, b = null) {
  if (a !== null && b !== null && a >= b) {
    throw new Error(`Order keys out of order: ${a} >= ${b}`);
  }
  if (a !== null && b === null) {
    return keyAfter(a);
  }
  if (a === null && b !== null) {
    return keyBefore(b);
  }
  return midpoint(a ?? '', b);
}

// n keys spread evenly between a and b, so bulk inserts stay short.
export function keysBetween(a, b, n) {
  if (n <= 0) {
    return [];
  }
  const mid = keyBetween(a, b);
  const left = keysBetween(a, mid, Math.floor((n - 1) / 2));
  const right = keysBetween(mid, b, n - 1 - left.length);
  return [...left, mid, ...right];
}

export function isOrderKey(value) {
  return typeof value === 'string' && value.length > 0 && !value.endsWith('0') && [...value].every((c) => DIGITS.includes(c));
}

// Total order used everywhere: key first, guid to break (rare) ties when two
// devices pick the same key concurrently.
export function compareOrder(a, b) {
  if (a.order !== b.order) {
    return a.order < b.order ? -1 : 1;
  }
  return a.guid < b.guid ? -1 : a.guid > b.guid ? 1 : 0;
}

// Given siblings in their local order, keeps as many existing keys as possible
// (the longest increasing run) and assigns new keys to the rest.
export function assignOrderKeys(items) {
  const keys = items.map((item) => (isOrderKey(item.order) ? item.order : null));

  // Longest strictly increasing subsequence over the existing keys, O(n log n).
  const tails = [];
  const tailIndex = [];
  const prev = new Array(items.length).fill(-1);
  keys.forEach((key, i) => {
    if (key === null) {
      return;
    }
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < key) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    tails[lo] = key;
    tailIndex[lo] = i;
    prev[i] = lo > 0 ? tailIndex[lo - 1] : -1;
  });
  const keep = new Set();
  for (let i = tailIndex[tails.length - 1] ?? -1; i >= 0; i = prev[i]) {
    keep.add(i);
  }

  const result = keys.map((key, i) => (keep.has(i) ? key : null));
  let i = 0;
  while (i < result.length) {
    if (result[i] !== null) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < result.length && result[j] === null) {
      j += 1;
    }
    const fresh = keysBetween(i > 0 ? result[i - 1] : null, j < result.length ? result[j] : null, j - i);
    fresh.forEach((key, k) => {
      result[i + k] = key;
    });
    i = j;
  }
  return result;
}
