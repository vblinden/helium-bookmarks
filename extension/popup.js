import { findInvalidWord, isValidPhrase, normalizePhrase } from './crypto.js';

const $ = (id) => document.getElementById(id);
const panels = { setup: $('setup'), reveal: $('reveal'), join: $('join-panel'), active: $('active') };
const CLIPBOARD_CLEAR_MS = 60_000;

let joinOpen = false;
let current = null;

async function ask(type, payload = {}) {
  try {
    const response = await chrome.runtime.sendMessage({ type, ...payload });
    return response ?? {};
  } catch (error) {
    return { error: error.message || String(error) };
  }
}

function showError(message) {
  $('error').textContent = message || '';
  $('error').classList.toggle('hidden', !message);
}

function setSubtitle(text, tone = '') {
  $('subtitle-text').textContent = text;
  $('subtitle').dataset.tone = tone;
}

function renderPhrase(el, phrase) {
  el.textContent = phrase;
}

function render(status) {
  if (status.error && !status.mode) {
    showError(status.error);
    return;
  }
  current = status;
  Object.values(panels).forEach((el) => el.classList.add('hidden'));
  $('turn-off').classList.toggle('hidden', status.mode !== 'active');
  // The 24 words need the room; the footer isn't useful mid-setup anyway.
  document.querySelector('footer').classList.toggle('hidden', status.mode === 'reveal');
  $('server').textContent = hostOf(status.apiBaseUrl);
  $('server').title = status.apiBaseUrl;

  if (status.mode === 'active') {
    renderActive(status);
    return;
  }

  showError(status.error || '');
  if (status.mode === 'reveal' && status.pendingPhrase) {
    panels.reveal.classList.remove('hidden');
    renderPhrase($('phrase-grid'), status.pendingPhrase);
    setSubtitle('Save your sync phrase');
    return;
  }
  if (joinOpen) {
    panels.join.classList.remove('hidden');
    setSubtitle('Join existing sync');
    $('phrase-input').focus();
    return;
  }
  panels.setup.classList.remove('hidden');
  setSubtitle('Sync is off');
}

function renderActive(status) {
  panels.active.classList.remove('hidden');
  const { bookmarks, folders, undecryptable, waiting } = status.stats;
  $('stat-bookmarks').textContent = `${bookmarks.toLocaleString()} ${bookmarks === 1 ? 'bookmark' : 'bookmarks'}`;
  $('stat-detail').textContent = `in ${folders.toLocaleString()} ${folders === 1 ? 'folder' : 'folders'}`;

  const problems = [];
  if (undecryptable) {
    problems.push(`${undecryptable} synced ${plural(undecryptable, 'item')} couldn't be decrypted and ${undecryptable === 1 ? 'was' : 'were'} skipped.`);
  }
  if (waiting) {
    problems.push(`${waiting} ${plural(waiting, 'item')} ${waiting === 1 ? 'is' : 'are'} waiting for ${waiting === 1 ? 'its' : 'their'} folder to sync.`);
  }
  $('sync-warning').textContent = problems.join(' ');
  $('sync-warning').classList.toggle('hidden', !problems.length);

  const error = status.error || status.lastSyncError;
  showError(error || '');
  $('sync').disabled = status.syncing;
  $('sync').textContent = status.syncing ? 'Syncing…' : 'Sync now';

  if (status.syncing) {
    setSubtitle('Syncing…', 'busy');
  } else if (error) {
    setSubtitle('Sync problem', 'error');
  } else if (status.lastSyncAt) {
    setSubtitle(`Up to date · ${relativeTime(status.lastSyncAt)}`, 'ok');
  } else {
    setSubtitle('Waiting for first sync', 'busy');
  }
}

function plural(n, word) {
  return n === 1 ? word : `${word}s`;
}

function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return url || '';
  }
}

const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
function relativeTime(iso) {
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  if (Number.isNaN(seconds)) {
    return 'never';
  }
  if (Math.abs(seconds) < 45) {
    return 'just now';
  }
  const units = [
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size || unit === 'minute') {
      return rtf.format(Math.round(seconds / size), unit);
    }
  }
  return '';
}

async function copyPhrase(phrase, button) {
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(phrase);
    button.textContent = 'Copied';
    setTimeout(() => {
      button.textContent = label;
    }, 1500);
    // The popup closes as soon as it loses focus, so if this still runs the
    // user hasn't copied anything else since.
    setTimeout(() => {
      navigator.clipboard.writeText('').catch(() => {});
    }, CLIPBOARD_CLEAR_MS);
  } catch {
    showError("Couldn't copy. Select the words and copy them yourself.");
  }
}

async function run(button, work) {
  button.disabled = true;
  showError('');
  try {
    render(await work());
  } finally {
    button.disabled = false;
  }
}

// --- Setup ---------------------------------------------------------------

$('create').addEventListener('click', (e) => run(e.currentTarget, () => ask('create-phrase')));

$('cancel-setup').addEventListener('click', (e) => run(e.currentTarget, () => ask('cancel-setup')));

$('copy-phrase').addEventListener('click', (e) => copyPhrase(current?.pendingPhrase || '', e.currentTarget));

$('saved-check').addEventListener('change', () => {
  $('confirm-phrase').disabled = !$('saved-check').checked;
});

$('confirm-phrase').addEventListener('click', async (e) => {
  setSubtitle('Starting sync…', 'busy');
  await run(e.currentTarget, () => ask('confirm-phrase'));
  $('confirm-phrase').disabled = !$('saved-check').checked;
});

// --- Join ----------------------------------------------------------------

$('show-join').addEventListener('click', () => {
  joinOpen = true;
  render(current);
});

$('back-setup').addEventListener('click', () => {
  joinOpen = false;
  $('phrase-input').value = '';
  updateJoinHint();
  render(current);
});

function updateJoinHint() {
  const normalized = normalizePhrase($('phrase-input').value);
  const words = normalized ? normalized.split(' ') : [];
  const invalid = findInvalidWord(words.slice(0, -1)) || (words.length >= 24 ? findInvalidWord(words) : null);
  const valid = isValidPhrase(normalized);
  const hint = $('phrase-hint');

  if (invalid) {
    hint.textContent = `"${invalid}" isn't a sync phrase word.`;
    hint.dataset.tone = 'error';
  } else if (words.length >= 24 && !valid) {
    hint.textContent = words.length > 24 ? 'Too many words. A sync phrase has 24.' : 'These words don\'t form a valid phrase. Check their order.';
    hint.dataset.tone = 'error';
  } else {
    hint.textContent = valid ? '24 / 24 words ✓' : `${words.length} / 24 words`;
    hint.dataset.tone = valid ? 'ok' : '';
  }
  $('join-submit').disabled = !valid;
}

$('phrase-input').addEventListener('input', updateJoinHint);

$('join-submit').addEventListener('click', async (e) => {
  const button = e.currentTarget;
  button.disabled = true;
  setSubtitle('Joining…', 'busy');
  const status = await ask('join', { phrase: $('phrase-input').value });
  if (status.mode === 'active') {
    joinOpen = false;
    $('phrase-input').value = '';
  }
  render(status);
  button.disabled = !isValidPhrase(normalizePhrase($('phrase-input').value));
});

// --- Active --------------------------------------------------------------

$('sync').addEventListener('click', (e) => {
  render({ ...current, syncing: true, error: null, lastSyncError: null });
  void ask('sync-now').then(render);
  e.currentTarget.blur();
});

$('show-phrase').addEventListener('click', async () => {
  const { phrase, error } = await ask('reveal-phrase');
  if (error) {
    showError(error);
    return;
  }
  renderPhrase($('phrase-view'), phrase);
  $('phrase-panel').classList.remove('hidden');
  $('show-phrase').classList.add('hidden');
});

function hidePhrase() {
  $('phrase-view').textContent = '';
  $('phrase-panel').classList.add('hidden');
  $('show-phrase').classList.remove('hidden');
}

$('hide-phrase').addEventListener('click', hidePhrase);

$('copy-saved-phrase').addEventListener('click', (e) => {
  const phrase = $('phrase-view').textContent;
  void copyPhrase(phrase, e.currentTarget);
});

$('turn-off').addEventListener('click', async () => {
  const ok = confirm(
    'Turn off sync on this device?\n\nYour bookmarks stay in this browser and your other devices keep syncing. You\'ll need your sync phrase to turn it back on.',
  );
  if (!ok) {
    return;
  }
  hidePhrase();
  render(await ask('turn-off'));
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'status-changed' && current?.mode === 'active') {
    render(message.status);
  }
});

ask('get-status').then(render);
