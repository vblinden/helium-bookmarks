import { decryptPayload, deriveSyncKeys, encryptPayload, generatePhrase, isValidPhrase, normalizePhrase } from './crypto.js';
import { assignOrderKeys, compareOrder, isOrderKey, keyBetween } from './ordering.js';

const DEFAULT_API_BASE = 'https://bookmarks.vblinden.dev';
const SYNC_ALARM = 'helium-bookmarks-sync';
// The server's maximum. Larger batches keep a first sync of a big library
// within its per-minute request limit.
const PUSH_BATCH_SIZE = 500;
const DEBOUNCE_MS = 2000;
const MAX_ROUNDS = 3;
const WATCH_RETRY_MS = 30_000;
const OTHER_ROOT = 'root:other';

// Chromium's permanent folders. They exist on every device, so they get fixed
// guids instead of being synced as records.
const ROOT_TYPES = { 1: 'bookmarks-bar', 2: 'other', 3: 'mobile' };

let syncing = false;
let rerunRequested = false;
let applyingRemote = false;
let importing = false;
let debounceTimer = null;
let cachedKeys = null;
let watching = false;

// Last local edit time per Chromium node id, from bookmark events. Used as the
// timestamp of a local change when two devices edit the same field. Persisted
// so edits made offline or before the worker restarts keep their real time.
const EDIT_TIME_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const editTimes = new Map();
const editTimesLoaded = chrome.storage.local.get('editTimes').then(({ editTimes: saved }) => {
  for (const [id, time] of Object.entries(saved || {})) {
    if (!editTimes.has(id)) {
      editTimes.set(id, time);
    }
  }
});
let editTimesWrite = Promise.resolve();

function noteEdits(ids) {
  const now = Date.now();
  ids.forEach((id) => editTimes.set(String(id), now));
  for (const [id, time] of editTimes) {
    if (now - time > EDIT_TIME_TTL_MS) {
      editTimes.delete(id);
    }
  }
  editTimesWrite = editTimesWrite.then(() => chrome.storage.local.set({ editTimes: Object.fromEntries(editTimes) }));
}

// ---------------------------------------------------------------------------
// Lifecycle

chrome.runtime.onInstalled.addListener(async () => {
  // The long poll delivers changes within seconds; the alarm only restarts it
  // after the service worker was stopped, and catches anything it missed.
  await chrome.alarms.create(SYNC_ALARM, { periodInMinutes: 1 });
  const { apiBaseUrl } = await chrome.storage.local.get('apiBaseUrl');
  if (!apiBaseUrl) {
    await chrome.storage.local.set({ apiBaseUrl: DEFAULT_API_BASE });
  }
  // State from the v1 protocol can't be migrated: ids were device-local.
  await chrome.storage.local.remove(['idMap', 'cursor', 'dirty', 'phraseConfirmed']);
  void syncNow().then(watchForChanges);
});

chrome.runtime.onStartup.addListener(() => void syncNow().then(watchForChanges));

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC_ALARM) {
    void syncNow().then(watchForChanges);
  }
});

['onCreated', 'onChanged', 'onMoved', 'onRemoved'].forEach((event) => {
  chrome.bookmarks[event].addListener((id) => {
    if (!applyingRemote) {
      noteEdits([id]);
    }
    scheduleSync();
  });
});
chrome.bookmarks.onChildrenReordered.addListener((_id, { childIds }) => {
  if (!applyingRemote) {
    noteEdits(childIds);
  }
  scheduleSync();
});
chrome.bookmarks.onImportBegan.addListener(() => {
  importing = true;
});
chrome.bookmarks.onImportEnded.addListener(() => {
  importing = false;
  scheduleSync();
});

function scheduleSync() {
  if (applyingRemote || importing) {
    return;
  }
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => void syncNow(), DEBOUNCE_MS);
}

// ---------------------------------------------------------------------------
// Messages from the popup and settings page

const handlers = {
  'get-status': () => getStatus(),
  'create-phrase': async () => {
    await chrome.storage.local.set({ pendingPhrase: generatePhrase() });
    return getStatus({ includePending: true });
  },
  'cancel-setup': async () => {
    await chrome.storage.local.remove('pendingPhrase');
    return getStatus();
  },
  'confirm-phrase': async () => {
    const { pendingPhrase } = await chrome.storage.local.get('pendingPhrase');
    if (!pendingPhrase) {
      throw new Error('No sync phrase to confirm. Start again.');
    }
    await activate(pendingPhrase);
    const result = await syncNow();
    void watchForChanges();
    return { ...result, ...(await getStatus()) };
  },
  join: async ({ phrase }) => {
    const normalized = normalizePhrase(phrase);
    if (!isValidPhrase(normalized)) {
      throw new Error('That sync phrase is not valid. Check every word and try again.');
    }
    await activate(normalized);
    const result = await syncNow();
    void watchForChanges();
    return { ...result, ...(await getStatus()) };
  },
  'sync-now': async () => ({ ...(await syncNow()), ...(await getStatus()) }),
  'reveal-phrase': async () => {
    const { phrase } = await chrome.storage.local.get('phrase');
    if (!phrase) {
      throw new Error('Sync is not set up on this device.');
    }
    return { phrase };
  },
  'turn-off': async () => {
    await clearLocal();
    return getStatus();
  },
  'delete-remote': async () => {
    await api('/api/chain', { method: 'DELETE' });
    await clearLocal();
    return getStatus();
  },
  'set-api-base': async ({ apiBaseUrl }) => {
    await chrome.storage.local.set({ apiBaseUrl: normalizeBase(apiBaseUrl) });
    return getStatus();
  },
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  const handler = handlers[message?.type];
  if (!handler) {
    return false;
  }
  Promise.resolve(handler(message))
    .then(sendResponse)
    .catch((error) => sendResponse({ error: error.message || String(error) }));
  return true;
});

function broadcastStatus() {
  getStatus()
    .then((status) => chrome.runtime.sendMessage({ type: 'status-changed', status }))
    .catch(() => {
      // No popup open.
    });
}

async function getStatus({ includePending = false } = {}) {
  const data = await chrome.storage.local.get([
    'authToken',
    'pendingPhrase',
    'apiBaseUrl',
    'lastSyncAt',
    'lastSyncError',
    'syncState',
  ]);
  const records = Object.values(data.syncState?.records || {});
  const mode = data.authToken ? 'active' : data.pendingPhrase ? 'reveal' : 'setup';

  return {
    mode,
    pendingPhrase: mode === 'reveal' || includePending ? data.pendingPhrase || null : null,
    apiBaseUrl: normalizeBase(data.apiBaseUrl),
    lastSyncAt: data.lastSyncAt || null,
    lastSyncError: data.lastSyncError || null,
    syncing,
    stats: {
      bookmarks: records.filter((r) => !r.folder).length,
      folders: records.filter((r) => r.folder).length,
      undecryptable: Object.keys(data.syncState?.undecryptable || {}).length,
      waiting: Object.keys(data.syncState?.waiting || {}).length,
    },
  };
}

// ---------------------------------------------------------------------------
// Setup

async function activate(phrase) {
  const keys = await deriveSyncKeys(phrase);
  const base = await apiBase();

  let response;
  try {
    response = await fetch(`${base}/api/chains`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${keys.authToken}`,
      },
      body: JSON.stringify({ chain_id: keys.chainId }),
    });
  } catch {
    throw new Error(`Can't reach the sync server at ${base}. Check that it's running, or change it in Settings.`);
  }
  if (!response.ok) {
    throw new Error(`The sync server refused this phrase (${response.status}).`);
  }

  cachedKeys = keys;
  await chrome.storage.local.set({
    phrase: keys.phrase,
    chainId: keys.chainId,
    authToken: keys.authToken,
    syncState: emptyState(),
    lastSyncAt: null,
    lastSyncError: null,
  });
  await chrome.storage.local.remove('pendingPhrase');
}

async function clearLocal() {
  cachedKeys = null;
  editTimes.clear();
  await chrome.storage.local.remove([
    'editTimes',
    'phrase',
    'pendingPhrase',
    'chainId',
    'authToken',
    'syncState',
    'lastSyncAt',
    'lastSyncError',
  ]);
}

async function getKeys() {
  if (!cachedKeys) {
    const { phrase } = await chrome.storage.local.get('phrase');
    if (!phrase) {
      throw new Error('Sync phrase missing. Set up sync again.');
    }
    cachedKeys = await deriveSyncKeys(phrase);
  }
  return cachedKeys;
}

// ---------------------------------------------------------------------------
// Server

function normalizeBase(value) {
  return String(value || DEFAULT_API_BASE).trim().replace(/\/+$/, '') || DEFAULT_API_BASE;
}

async function apiBase() {
  const { apiBaseUrl } = await chrome.storage.local.get('apiBaseUrl');
  return normalizeBase(apiBaseUrl);
}

async function api(path, options = {}) {
  const base = await apiBase();
  const { authToken } = await chrome.storage.local.get('authToken');
  if (!authToken) {
    throw new Error('Sync is not set up on this device.');
  }

  let response;
  try {
    response = await fetch(`${base}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
    });
  } catch {
    throw new Error(`Can't reach the sync server at ${base}.`);
  }

  if (response.status === 401) {
    throw new Error('The server no longer knows this sync phrase. Its data may have been deleted from another device.');
  }
  if (response.status === 429) {
    const wait = Number(response.headers.get('Retry-After')) || 60;
    throw new Error(`Too many sync requests. Trying again in about ${Math.ceil(wait / 60)} min.`);
  }
  if (!response.ok) {
    let detail = '';
    try {
      detail = (await response.json()).message || '';
    } catch {
      // Not JSON.
    }
    throw new Error(detail || `The sync server returned an error (${response.status}).`);
  }
  return response.status === 204 ? null : response.json();
}

// ---------------------------------------------------------------------------
// Sync
//
// Each record's payload is { parent, order, folder, title, url, t }, where
// `order` is a fractional key among its siblings and `t` holds the edit time
// of each field group (title, url, loc = parent + order).
//
// Per record we keep `base`: the payload as last agreed with the server.
// Comparing base with the local tree shows what changed here; comparing base
// with an incoming record shows what changed elsewhere. Groups changed on one
// side are taken from that side; groups changed on both sides go to the newer
// edit. Edits beat deletes, and anything that loses its folder is moved to
// Other bookmarks instead of disappearing.

const GROUPS = {
  title: (p) => p.title,
  url: (p) => p.url ?? null,
  loc: (p) => `${p.parent}\n${p.order}`,
};
const GROUP_NAMES = Object.keys(GROUPS);

function emptyState() {
  return { cursor: 0, records: {}, byChrome: {}, waiting: {}, undecryptable: {}, pendingTimes: {} };
}

async function loadState() {
  const { syncState } = await chrome.storage.local.get('syncState');
  return { ...emptyState(), ...(syncState || {}) };
}

async function saveState(state) {
  await chrome.storage.local.set({ syncState: state });
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function syncNow() {
  if (syncing) {
    rerunRequested = true;
    return { ok: true, queued: true };
  }
  const { authToken } = await chrome.storage.local.get('authToken');
  if (!authToken) {
    return { ok: false, error: 'Sync is not set up yet.' };
  }

  syncing = true;
  broadcastStatus();
  try {
    await editTimesLoaded;
    do {
      rerunRequested = false;
      for (let round = 0; round < MAX_ROUNDS; round += 1) {
        await pull();
        const conflicts = await push();
        if (!conflicts) {
          break;
        }
      }
    } while (rerunRequested);

    const lastSyncAt = new Date().toISOString();
    await chrome.storage.local.set({ lastSyncAt, lastSyncError: null });
    return { ok: true, lastSyncAt };
  } catch (error) {
    const message = error.message || String(error);
    await chrome.storage.local.set({ lastSyncError: message });
    console.error('Sync failed', error);
    return { ok: false, error: message };
  } finally {
    syncing = false;
    broadcastStatus();
  }
}

// Long poll: the server answers as soon as another device pushes. Each loop
// calls an extension API, which keeps the service worker alive while sync is
// on; if it's stopped anyway, the alarm starts the loop again.
async function watchForChanges() {
  if (watching) {
    return;
  }
  watching = true;
  try {
    for (;;) {
      const { authToken, syncState } = await chrome.storage.local.get(['authToken', 'syncState']);
      if (!authToken) {
        return;
      }
      try {
        const response = await api(`/api/bookmarks/changes?since=${syncState?.cursor || 0}`);
        if (response?.changed) {
          const result = await syncNow();
          if (!result.ok) {
            await delay(WATCH_RETRY_MS);
          }
        }
      } catch {
        await delay(WATCH_RETRY_MS);
      }
    }
  } finally {
    watching = false;
  }
}

async function readRoots() {
  const [root] = await chrome.bookmarks.getTree();
  const byGuid = {};
  const byChrome = {};
  for (const node of root.children || []) {
    const type = node.folderType || ROOT_TYPES[node.id];
    if (type) {
      byGuid[`root:${type}`] = node.id;
      byChrome[node.id] = `root:${type}`;
    }
  }
  return { tree: root, byGuid, byChrome };
}

function changedGroups(payload, base) {
  if (!base) {
    return GROUP_NAMES;
  }
  return GROUP_NAMES.filter((g) => GROUPS[g](payload) !== GROUPS[g](base));
}

function copyGroup(target, source, group) {
  if (group === 'loc') {
    target.parent = source.parent;
    target.order = source.order;
  } else {
    target[group] = source[group] ?? null;
  }
}

// Records written by 0.3 stored a sibling index instead of an order key.
// Convert it to a key that sorts the same way; the next push from a device
// that has the record rewrites it in the current format.
function upgradePayload(p) {
  if (p && typeof p.index === 'number' && p.order === undefined) {
    const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    let n = Math.max(0, Math.floor(p.index));
    let encoded = '';
    for (let i = 0; i < 3; i += 1) {
      encoded = digits[n % 62] + encoded;
      n = Math.floor(n / 62);
    }
    const { index, ...rest } = p;
    return { ...rest, order: `V${encoded}V` };
  }
  return p;
}

function isPayload(p) {
  return p && typeof p.parent === 'string' && isOrderKey(p.order) && typeof p.title === 'string' && typeof p.folder === 'boolean';
}

function stamp(state, guid, chromeId, group) {
  state.pendingTimes[guid] ??= {};
  state.pendingTimes[guid][group] ??= editTimes.get(String(chromeId)) ?? Date.now();
}

async function getNode(id) {
  try {
    const [node] = await chrome.bookmarks.get(id);
    return node;
  } catch {
    return null;
  }
}

// The local tree as payloads, keyed by guid. New nodes get a random guid, and
// order keys are kept wherever the local order still agrees with them.
function snapshot(roots, state) {
  const nodes = new Map();
  const visit = (folder, parentGuid) => {
    const children = (folder.children || []).filter((child) => !child.unmodifiable);
    const items = children.map((child) => {
      let guid = state.byChrome[child.id];
      if (!guid) {
        guid = crypto.randomUUID();
        state.byChrome[child.id] = guid;
      }
      return { guid, child, order: state.records[guid]?.base?.order ?? null };
    });
    const orders = assignOrderKeys(items);
    items.forEach(({ guid, child }, i) => {
      nodes.set(guid, {
        chromeId: child.id,
        payload: {
          parent: parentGuid,
          order: orders[i],
          folder: !child.url,
          title: child.title || '',
          url: child.url || null,
        },
      });
      if (child.children) {
        visit(child, guid);
      }
    });
  };
  for (const rootNode of roots.tree.children || []) {
    const rootGuid = roots.byChrome[rootNode.id];
    if (rootGuid) {
      visit(rootNode, rootGuid);
    }
  }
  return nodes;
}

async function pull() {
  const state = await loadState();
  const { chainId, encKey } = await getKeys();
  // Local edits as of the start of the pull, for merge decisions. Updated as
  // remote changes are applied.
  const local = snapshot(await readRoots(), state);

  let hasMore = true;
  while (hasMore) {
    const page = await api(`/api/bookmarks/sync?since=${state.cursor}`);
    const upserts = [];

    for (const record of page.records || []) {
      const guid = record.client_guid;
      delete state.undecryptable[guid];
      delete state.waiting[guid];
      if (record.deleted) {
        await applyDelete(state, local, guid, record.version);
        continue;
      }
      try {
        const payload = upgradePayload(await decryptPayload(encKey, record.ciphertext, `${chainId}:${guid}`));
        if (!isPayload(payload)) {
          throw new Error('Unsupported record format');
        }
        upserts.push({ guid, version: record.version, payload });
      } catch (error) {
        state.undecryptable[guid] = record.version;
        console.warn('Could not read record', guid, error);
      }
    }

    for (const [guid, item] of Object.entries(state.waiting)) {
      upserts.push({ guid, ...item });
    }
    state.waiting = {};
    await applyUpserts(state, local, upserts);

    state.cursor = page.cursor;
    hasMore = page.has_more;
    if (!hasMore) {
      await rescueWaiting(state, local);
    }
    await saveState(state);
  }
}

async function applyDelete(state, local, guid, version) {
  const known = state.records[guid];
  if (!known) {
    return;
  }
  const node = await getNode(known.chromeId);
  if (!node) {
    delete state.records[guid];
    delete state.byChrome[known.chromeId];
    return;
  }

  const mine = local.get(guid);
  if (!mine || changedGroups(mine.payload, known.base).length) {
    // Edited here since the last sync: keep it, and push it back up.
    state.records[guid] = { ...known, version, base: null };
    return;
  }

  if (!node.url) {
    await rescueChildren(state, local, node.id);
  }
  applyingRemote = true;
  try {
    await chrome.bookmarks.removeTree(node.id);
  } catch {
    // Already gone.
  } finally {
    applyingRemote = false;
  }
  delete state.records[guid];
  delete state.byChrome[known.chromeId];
  local.delete(guid);
}

// Before removing a folder deleted elsewhere, move out anything inside it
// that is new or edited here, so local work isn't lost.
async function rescueChildren(state, local, folderId) {
  const roots = await readRoots();
  for (const child of await chrome.bookmarks.getChildren(folderId)) {
    const guid = state.byChrome[child.id];
    const known = state.records[guid];
    const mine = local.get(guid);
    if (!known || !mine || changedGroups(mine.payload, known.base).length) {
      await moveToOther(state, local, roots, guid, child.id);
    } else if (!child.url) {
      await rescueChildren(state, local, child.id);
    }
  }
}

async function moveToOther(state, local, roots, guid, chromeId) {
  const otherId = roots.byGuid[OTHER_ROOT];
  const last = (await chrome.bookmarks.getChildren(otherId))
    .map((s) => local.get(state.byChrome[s.id])?.payload.order)
    .filter(Boolean)
    .sort()
    .pop();
  applyingRemote = true;
  try {
    await chrome.bookmarks.move(chromeId, { parentId: otherId });
  } finally {
    applyingRemote = false;
  }
  if (guid) {
    const entry = local.get(guid);
    if (entry) {
      entry.payload = { ...entry.payload, parent: OTHER_ROOT, order: keyBetween(last ?? null, null) };
    }
    state.pendingTimes[guid] ??= {};
    state.pendingTimes[guid].loc = Date.now();
  }
}

// Decides what an incoming record should look like locally.
function merge(state, local, { guid, payload: remote }) {
  const known = state.records[guid];
  if (!known?.base) {
    return remote;
  }
  const remoteChanged = changedGroups(remote, known.base);
  const mine = local.get(guid);
  if (!mine) {
    // Deleted here. A real edit elsewhere brings it back; otherwise the local
    // delete stands and is pushed next.
    return remoteChanged.length ? remote : null;
  }

  const target = { ...remote };
  const times = state.pendingTimes[guid] || {};
  for (const group of changedGroups(mine.payload, known.base)) {
    if (!remoteChanged.includes(group)) {
      copyGroup(target, mine.payload, group);
      stamp(state, guid, mine.chromeId, group);
      continue;
    }
    const localTime = times[group] ?? editTimes.get(String(mine.chromeId)) ?? Date.now();
    if (localTime > (remote.t?.[group] ?? 0)) {
      copyGroup(target, mine.payload, group);
      stamp(state, guid, mine.chromeId, group);
    } else if (state.pendingTimes[guid]) {
      delete state.pendingTimes[guid][group];
    }
  }
  for (const group of remoteChanged) {
    if (state.pendingTimes[guid] && GROUPS[group](target) === GROUPS[group](remote)) {
      delete state.pendingTimes[guid][group];
    }
  }
  return target;
}

async function applyUpserts(state, local, upserts, { rescue = false } = {}) {
  if (!upserts.length) {
    return;
  }
  const roots = await readRoots();
  const chromeIdOf = (guid) => roots.byGuid[guid] || state.records[guid]?.chromeId;

  const items = [];
  for (const upsert of upserts) {
    const merged = merge(state, local, upsert);
    const target = merged && upsert.override ? { ...merged, ...upsert.override } : merged;
    if (!target) {
      state.records[upsert.guid] = { ...state.records[upsert.guid], version: upsert.version, base: upsert.payload };
      continue;
    }
    items.push({ ...upsert, target });
  }

  let remaining = items.sort((a, b) => compareOrder({ ...a.target, guid: a.guid }, { ...b.target, guid: b.guid }));
  applyingRemote = true;
  try {
    while (remaining.length) {
      const ready = [];
      for (const item of remaining) {
        const parentId = chromeIdOf(item.target.parent);
        if (parentId && (await getNode(parentId))) {
          ready.push(item);
        }
      }
      if (!ready.length) {
        break;
      }
      for (const item of ready) {
        await applyUpsert(state, local, item, chromeIdOf(item.target.parent), rescue);
      }
      remaining = remaining.filter((item) => !ready.includes(item));
    }
  } finally {
    applyingRemote = false;
  }

  for (const { guid, version, payload } of remaining) {
    state.waiting[guid] = { version, payload };
  }
}

async function applyUpsert(state, local, { guid, version, payload, target }, parentId, rescue) {
  const known = state.records[guid];
  let node = known ? await getNode(known.chromeId) : null;
  const siblings = await chrome.bookmarks.getChildren(parentId);

  if (!node) {
    // Adopt an identical bookmark that isn't synced yet instead of creating a
    // duplicate, e.g. the same default bookmarks on a newly joined device.
    node = siblings.find(
      (s) =>
        !state.records[state.byChrome[s.id]] &&
        !s.url === target.folder &&
        s.title === target.title &&
        (s.url || null) === (target.url ?? null),
    ) || null;
  }

  // Final position among the siblings other than this node: after the last
  // sibling whose key sorts before ours.
  const others = siblings.filter((s) => s.id !== node?.id);
  let index = 0;
  others.forEach((s, i) => {
    const order = local.get(state.byChrome[s.id])?.payload.order;
    if (order && compareOrder({ order, guid: state.byChrome[s.id] }, { order: target.order, guid }) < 0) {
      index = i + 1;
    }
  });

  try {
    if (node) {
      const changes = {};
      if (node.title !== target.title) {
        changes.title = target.title;
      }
      if (!target.folder && node.url !== target.url) {
        changes.url = target.url;
      }
      if (Object.keys(changes).length) {
        await chrome.bookmarks.update(node.id, changes);
      }
      const current = siblings.findIndex((s) => s.id === node.id);
      if (node.parentId !== parentId || current !== index) {
        // Within one folder Chromium counts the target index before removing
        // the node, so moving it down needs one extra slot.
        const sameParent = node.parentId === parentId;
        await chrome.bookmarks.move(node.id, { parentId, index: sameParent && index >= current ? index + 1 : index });
      }
    } else {
      node = await chrome.bookmarks.create({
        parentId,
        index,
        title: target.title,
        ...(target.folder ? {} : { url: target.url }),
      });
    }
  } catch (error) {
    // Typically a move into its own subtree after concurrent moves; resolved
    // by rescueWaiting once the pull is complete.
    console.warn('Could not apply remote bookmark', guid, error.message);
    state.waiting[guid] = { version, payload };
    return;
  }

  if (known && known.chromeId !== node.id) {
    delete state.byChrome[known.chromeId];
  }
  state.byChrome[node.id] = guid;
  state.records[guid] = { chromeId: node.id, version, base: payload, folder: payload.folder };
  local.set(guid, { chromeId: node.id, payload: target });
  if (rescue) {
    state.pendingTimes[guid] ??= {};
    state.pendingTimes[guid].loc = Date.now();
  }
}

// After a complete pull, records still waiting can never be placed where they
// say: their folder was deleted, or concurrent moves formed a loop. Put them
// in Other bookmarks; the next push moves them there on every device.
async function rescueWaiting(state, local) {
  for (let round = 0; round < 50 && Object.keys(state.waiting).length; round += 1) {
    const waiting = Object.entries(state.waiting).map(([guid, item]) => ({ guid, ...item }));
    const waitingGuids = new Set(waiting.map((w) => w.guid));
    let stranded = waiting.filter((w) => !waitingGuids.has(w.payload.parent));
    if (!stranded.length) {
      stranded = [waiting[0]];
    }
    state.waiting = {};

    const roots = await readRoots();
    let last = (await chrome.bookmarks.getChildren(roots.byGuid[OTHER_ROOT]))
      .map((s) => local.get(state.byChrome[s.id])?.payload.order)
      .filter(Boolean)
      .sort()
      .pop() ?? null;
    const rescued = stranded.map((item) => {
      last = keyBetween(last, null);
      return { ...item, rescueOrder: last };
    });

    // Rescued records keep their remote payload as base, so the local
    // difference (new parent) is pushed like any local move.
    await applyUpserts(
      state,
      local,
      rescued.map(({ guid, version, payload, rescueOrder }) => ({
        guid,
        version,
        payload,
        override: { parent: OTHER_ROOT, order: rescueOrder },
      })),
      { rescue: true },
    );
    await applyUpserts(state, local, waiting.filter((w) => !stranded.includes(w)));
  }
}

// Returns true when the server rejected some changes as stale.
async function push() {
  const state = await loadState();
  const { chainId, encKey } = await getKeys();
  const local = snapshot(await readRoots(), state);

  const changes = [];
  for (const [guid, { chromeId, payload }] of local) {
    const known = state.records[guid];
    const groups = changedGroups(payload, known?.base);
    if (!groups.length) {
      delete state.pendingTimes[guid];
      continue;
    }
    groups.forEach((g) => stamp(state, guid, chromeId, g));
    const t = {};
    for (const g of GROUP_NAMES) {
      t[g] = groups.includes(g) ? state.pendingTimes[guid][g] : (known?.base?.t?.[g] ?? 0);
    }
    const full = { ...payload, t };
    changes.push({
      guid,
      chromeId,
      payload: full,
      change: {
        client_guid: guid,
        ciphertext: await encryptPayload(encKey, full, `${chainId}:${guid}`),
        base_version: known ? known.version : null,
      },
    });
  }
  for (const [guid, known] of Object.entries(state.records)) {
    if (!local.has(guid)) {
      changes.push({ guid, deleted: true, change: { client_guid: guid, deleted: true, base_version: known.version } });
    }
  }

  const liveChromeIds = new Set([...local.values()].map((n) => n.chromeId));
  for (const chromeId of Object.keys(state.byChrome)) {
    if (!liveChromeIds.has(chromeId) && !state.records[state.byChrome[chromeId]]) {
      delete state.byChrome[chromeId];
    }
  }

  let conflicts = false;
  for (let i = 0; i < changes.length; i += PUSH_BATCH_SIZE) {
    const batch = changes.slice(i, i + PUSH_BATCH_SIZE);
    const response = await api('/api/bookmarks/sync', {
      method: 'POST',
      body: JSON.stringify({ changes: batch.map((c) => c.change) }),
    });
    const accepted = new Map((response.records || []).map((r) => [r.client_guid, r]));

    for (const item of batch) {
      const record = accepted.get(item.guid);
      if (!record) {
        continue;
      }
      delete state.pendingTimes[item.guid];
      if (item.deleted || record.deleted) {
        const known = state.records[item.guid];
        if (known) {
          delete state.byChrome[known.chromeId];
        }
        delete state.records[item.guid];
      } else {
        state.records[item.guid] = {
          chromeId: item.chromeId,
          version: record.version,
          base: item.payload,
          folder: item.payload.folder,
        };
      }
    }

    // If our writes were the only ones since the cursor, skip pulling them back.
    const seqs = (response.records || []).map((r) => r.seq).sort((a, b) => a - b);
    if (seqs.length && seqs.every((seq, k) => seq === state.cursor + 1 + k)) {
      state.cursor = seqs[seqs.length - 1];
    }
    conflicts = conflicts || (response.conflicts || []).length > 0;
    await saveState(state);
  }
  if (!changes.length) {
    await saveState(state);
  }
  return conflicts;
}
