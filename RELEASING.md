# Releasing a new version

Releases are **tag-driven**. Merging to `main` autodeploys
`bookmarks.vblinden.dev`; pushing a `vX.Y.Z` tag then produces the
self-host image, the extension zip, and the Chrome Web Store upload.

## One-time setup

1. **Chrome Web Store API access** (Google Cloud Console, any project):
   - Enable the *Chrome Web Store API*.
   - Create OAuth credentials (Desktop app): note the client ID and secret.
   - Get a refresh token for the Google account that owns the store listing
     (any OAuth playground flow with the
     `https://www.googleapis.com/auth/chromewebstore` scope works).
2. Add these repo secrets (`Settings → Secrets and variables → Actions`):
   - `CHROME_EXTENSION_ID` — the 32-char ID from the store dashboard URL.
   - `CHROME_CLIENT_ID`, `CHROME_CLIENT_SECRET`, `CHROME_REFRESH_TOKEN`
3. Nothing to configure for GHCR: the workflow pushes
   `ghcr.io/vblinden/helium-bookmarks` with `GITHUB_TOKEN`. After the first
   release, set the package visibility to public if self-hosters should be
   able to pull without logging in.

If the Chrome secrets are not set, the release still builds the Docker
image and GitHub Release and skips the store upload.

## Cut a release

```bash
# 1. Bump the extension version (single source of truth for the release).
#    extension/manifest.json: "version": "0.5.0"
# 2. Merge to main first so the hosted server deploys the same commit.
git checkout main && git merge --no-ff my-branch && git push

# 3. Tag the same commit and push the tag. Automation takes it from here.
git tag v0.5.0 && git push origin v0.5.0
```

The workflow (`.github/workflows/release.yml`) then:

1. Fails fast if `manifest.json` doesn't equal the tag.
2. Runs backend tests (`go test ./...`).
3. Builds `helium-bookmarks-0.5.0.zip` (extension dir contents, `manifest.json`
   at the zip root) and attaches it to a GitHub Release with generated notes.
4. Builds `selfhost/Dockerfile` and pushes to GHCR as `0.5.0`, `0.5`, `latest`.
5. Uploads the zip to the Chrome Web Store and publishes it.

## Self-hosters

```bash
cd helium-bookmarks/selfhost
# Pin a version instead of building from source:
APP_VERSION=0.5.0 docker compose pull && APP_VERSION=0.5.0 docker compose up -d
```

Migrations run automatically on container start (`entrypoint.sh`).

## If a release fails

- **Version mismatch**: bump `extension/manifest.json`, commit to main
  (redeploys hosted), delete and re-create the tag locally and remotely:
  `git tag -d v0.5.0 && git push origin :v0.5.0`, then tag again.
- **Chrome upload failed**: check the four `CHROME_*` secrets and the
  `upload.json` / `publish.json` output in the workflow log. Re-run the
  failed job once fixed — store upload is idempotent.
- **Bad image**: self-hosters can roll back with the previous tag:
  `APP_VERSION=0.4.0 docker compose up -d`.
