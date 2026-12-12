# Helium Bookmarks Sync

Sync Helium (Chromium) bookmarks through a self-hosted [Laravel Go](https://laravel.com/go) backend and a Manifest V3 browser extension.

Authentication is **phrase-based** (Brave-style): a 24-word sync phrase is your login, device link, and encryption key. Bookmarks are encrypted on the device before they reach the server.

## Important

- **Save your sync phrase.** There is no password reset.
- Anyone with the phrase can read and change your synced bookmarks.
- If you lose the phrase, encrypted sync data cannot be recovered.

## Self-hosting

The extension syncs through `https://bookmarks.vblinden.dev` by default. To run your own sync server with Docker and automatic HTTPS, see [SELF_HOSTING.md](SELF_HOSTING.md). Privacy policy: [PRIVACY.md](PRIVACY.md).

## Stack

- `backend/` — Laravel Go sync API (SQLite locally)
- `extension/` — Chromium MV3 plugin for Helium / Chrome / Brave / Edge

## Prerequisites

- Go 1.27+
- Node.js LTS
- [Laravel CLI](https://laravel.com/go/docs/installation)

## Backend

```bash
cd backend
laravel migrate:fresh
laravel dev
```

App URL: [http://127.0.0.1:8000](http://127.0.0.1:8000)

If port 8000 is taken, serve on another port and set that URL in the extension options. Add the origin to `host_permissions` in `extension/manifest.json` if needed.

### API

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/chains` | Bearer auth token | Register / confirm a sync chain |
| `GET` | `/api/chain` | Bearer auth token | Chain metadata |
| `DELETE` | `/api/chain` | Bearer auth token | Delete the chain and all its records |
| `GET` | `/api/bookmarks/changes?since=<seq>` | Bearer auth token | Long poll: answers when the chain has changes after `seq`, or after 25s |
| `GET` | `/api/bookmarks/sync?since=<seq>` | Bearer auth token | Pull changes after a sequence number (500 per page, `has_more`) |
| `POST` | `/api/bookmarks/sync` | Bearer auth token | Push changes; stale `base_version`s come back as `conflicts` |

The server stores ciphertext only. Titles, URLs and folder structure never leave the browser in plaintext. Deleted records are kept as empty tombstones.

## Extension (Helium)

1. Open Helium's extensions page and enable **Developer mode**
2. **Load unpacked** → select the `extension/` folder
3. Open the popup and choose **Set up sync** or **I have a sync phrase**
4. Sync runs a couple of seconds after every bookmark change. Changes from other devices arrive within a second or two through a long poll, with a 1-minute alarm as a fallback

The default server is `https://bookmarks.vblinden.dev`. For local development, set it to `http://127.0.0.1:8000`. Change it in Settings; servers other than localhost must use HTTPS and are granted host permission when you save.

## How sync works

1. The extension generates a BIP39 24-word phrase (256-bit entropy).
2. HKDF-SHA256 over the phrase's entropy derives three independent values:
   - `chain_id`: public sync identity
   - `auth_token`: API bearer secret (stored hashed on the server)
   - an AES-256-GCM key that encrypts each bookmark on the device
3. Every bookmark and folder gets a random UUID. Its payload (parent UUID, order key, title, URL, and an edit time per field) is padded to 256-byte blocks and encrypted with `chain_id:uuid` as associated data, so the server can't swap records undetected.
4. Order within a folder uses fractional keys (strings that sort, with room between any two), so adding or moving a bookmark only rewrites that bookmark.
5. Each sync pulls first, then pushes only what changed locally since the last agreed version. The server rejects a push based on an outdated version, and the device pulls and merges before retrying.

### Conflicts

Each device keeps the last agreed version of every record and merges per field (title, URL, location):

- **Different fields** edited on two devices: both edits are kept.
- **Same field** edited on two devices: the newer edit wins, by the time the edit was made (not when it synced, so offline edits keep their real time). This uses device clocks.
- **Edit vs delete**: the edit wins and the bookmark comes back.
- **Folder deleted while another device adds to it**: the new or edited bookmarks inside are moved to Other bookmarks.
- **Concurrent moves that would form a loop**: the move that can't be applied lands in Other bookmarks.
- The permanent folders (bookmarks bar, other, mobile) map to fixed IDs on every device. When a device joins, identical bookmarks already on it are merged instead of duplicated.

The phrase is kept in the extension's local storage so background sync can run. Anyone who can read your browser profile can read it.

## Project layout

```
helium-bookmarks/
  backend/       Laravel Go API
  selfhost/      Docker Compose setup for self-hosting
  extension/     Chromium MV3 plugin
  README.md
```
