# Privacy Policy

_Last updated: 12 December 2026_

This policy covers the **Helium Bookmarks Sync** browser extension and the sync server at `https://bookmarks.vblinden.dev`. Both are run by the developer of this project ([vblinden](https://github.com/vblinden)).

The short version: your bookmarks are encrypted in your browser before they're uploaded. The server stores only data it can't read, and there are no accounts, ads, analytics or trackers.

## What the extension does

The extension syncs your browser bookmarks between your own devices. It reads your bookmarks so it can upload changes, and changes them to apply edits made on your other devices. It doesn't read web pages, browsing history or anything else in your browser.

## What leaves your device

When sync is on, the extension sends the server:

- **Encrypted bookmark records.** Each bookmark or folder (its title, URL, folder and position) is encrypted on your device with AES-256-GCM before upload. The encryption key is derived from your sync phrase and never leaves your device, so the server and its operator can't read your bookmarks.
- **A random ID for each record** and a version number, so devices can tell what changed.
- **A sync ID and an access token.** Both are derived from your sync phrase. The server uses the ID to group your records and the token to check that requests come from you. The server stores only a hash of the token. Neither one can be used to work out your sync phrase or your encryption key.

The extension never sends your sync phrase or your unencrypted bookmarks anywhere.

## What the server stores

- Your sync ID, the hash of your access token, and when they were created and last updated.
- Your encrypted bookmark records, with their record IDs, version numbers and timestamps. When you delete a bookmark, an empty placeholder record is kept so your other devices learn about the deletion.

The server doesn't ask for or store your name, email address, password or any other account details.

Like most web servers, the server may handle your IP address and basic request details (time, path, status) to deliver responses, limit abuse and fix problems. They're used only for running the service, never for tracking or profiling, and aren't sold or shared.

## What stays on your device

The extension keeps your sync phrase, the sync server address and sync state (the last synced version of each bookmark) in the browser's local extension storage, so sync can keep running in the background. Anyone with access to your browser profile can read this data. When you click "Copy phrase", your sync phrase is copied to the clipboard and cleared again after 60 seconds.

## Sharing

Your data isn't sold, rented or shared with third parties, and isn't used for advertising, creditworthiness or any purpose other than syncing your bookmarks. Data is only disclosed if the law requires it, and even then the server only holds encrypted data that it can't decrypt.

## Your own server

You can point the extension at a sync server you run yourself, in Settings. Your data then goes only to that server, and this policy no longer covers how it's handled there.

## Keeping and deleting your data

Your encrypted data stays on the server while you use sync. You can delete all of it at any time: open the extension's Settings and click **Delete from server**. This removes your sync ID and every encrypted record, and turns off sync on all your devices. Bookmarks already in your browsers are kept. Turning off sync on one device, or uninstalling the extension, removes the local data on that device.

If you lose your sync phrase, your synced data can't be decrypted or recovered by anyone, including the developer.

## Children

The service isn't aimed at children and doesn't knowingly collect personal information from them.

## Changes

If this policy changes, the new version will be published here with a new "Last updated" date. The full history is in this repository's commits.

## Contact

Questions or requests: [open an issue on GitHub](https://github.com/vblinden/helium-bookmarks/issues).
