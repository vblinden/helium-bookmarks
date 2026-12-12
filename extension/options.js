const $ = (id) => document.getElementById(id);

function showError(message) {
  $('error').textContent = message || '';
  $('error').classList.toggle('hidden', !message);
}

async function ask(type, payload = {}) {
  const response = await chrome.runtime.sendMessage({ type, ...payload });
  if (response?.error) {
    throw new Error(response.error);
  }
  return response;
}

async function load() {
  const status = await ask('get-status');
  $('api-base').value = status.apiBaseUrl;
  $('danger').classList.toggle('hidden', status.mode !== 'active');
}

// Only local development hosts are granted at install; anything else is
// requested when the user saves it, which needs this click as the gesture.
async function ensureHostPermission(url) {
  const origins = [`${url.origin}/*`];
  if (await chrome.permissions.contains({ origins })) {
    return true;
  }
  return chrome.permissions.request({ origins });
}

$('save').addEventListener('click', async () => {
  showError('');
  let url;
  try {
    url = new URL($('api-base').value.trim());
    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error();
    }
  } catch {
    showError('Enter a full URL, like https://sync.example.com');
    return;
  }

  const local = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url.protocol === 'http:' && !local) {
    showError('Use https:// for servers that aren\'t on this computer.');
    return;
  }
  if (!(await ensureHostPermission(url))) {
    showError('The extension needs permission to reach that server.');
    return;
  }

  try {
    await ask('set-api-base', { apiBaseUrl: url.href });
    $('saved').classList.remove('hidden');
    setTimeout(() => $('saved').classList.add('hidden'), 1500);
  } catch (error) {
    showError(error.message);
  }
});

$('delete-remote').addEventListener('click', async () => {
  const ok = confirm(
    'Delete all synced bookmarks from the server?\n\nThis turns off sync on every device using this phrase and can\'t be undone. Bookmarks in your browsers are kept.',
  );
  if (!ok) {
    return;
  }
  try {
    await ask('delete-remote');
    await load();
  } catch (error) {
    showError(error.message);
  }
});

load().catch((error) => showError(error.message));
