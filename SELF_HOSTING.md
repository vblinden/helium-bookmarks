# Self-hosting the sync server

The extension syncs through `https://bookmarks.vblinden.dev` by default. If you'd rather keep your encrypted bookmarks on your own machine, you can run the sync server yourself and point the extension at it.

The server only ever stores encrypted data, whichever server you use. Self-hosting gives you control over where that data lives and how long it's kept.

## What you need

- A Linux server (any small VPS works) with [Docker](https://docs.docker.com/engine/install/) and the Docker Compose plugin.
- A domain or subdomain, such as `bookmarks.example.com`, whose DNS `A` (and `AAAA`, if you use IPv6) record points at the server.
- Ports **80** and **443** open to the internet. Caddy uses them to get and renew a free HTTPS certificate from Let's Encrypt.

The extension only connects to servers over HTTPS (except `localhost`), so you need a real domain for anything other than local testing.

## Set it up

1. **Get the code** on your server:

   ```bash
   git clone https://github.com/vblinden/helium-bookmarks.git
   cd helium-bookmarks/selfhost
   ```

2. **Create your settings file:**

   ```bash
   cp .env.example .env
   ```

   Open `.env` and set `DOMAIN` to your domain, for example `DOMAIN=bookmarks.example.com`.

3. **Generate an application key** and paste it into `.env` as `APP_KEY=...`:

   ```bash
   docker compose run --rm app ./app key:generate --show
   ```

   The first run builds the image, which takes a few minutes.

4. **Start the server:**

   ```bash
   docker compose up -d
   ```

   The database is created and migrated automatically on start. Caddy requests the HTTPS certificate on first start, which can take up to a minute.

5. **Check that it's up:**

   ```bash
   curl https://bookmarks.example.com/up
   ```

   A `200` response means it's running. If it doesn't respond, `docker compose logs -f` shows what's happening. A certificate error usually means DNS isn't pointing at the server yet, or ports 80 and 443 are blocked.

## Connect the extension

1. Open the extension's popup and click **Settings**, or right-click the extension icon and choose **Options**.
2. Under **Sync server**, enter your server's address, like `https://bookmarks.example.com`, and click **Save**.
3. Allow the permission prompt. The extension asks for access to that one address only.
4. Set up sync, or enter your existing sync phrase.

Every device that shares a sync phrase must use the same server.

**Switching servers?** Your sync phrase works on any server, but data doesn't move between servers by itself. Change the server on every device, then enter your phrase again. The first device to sync uploads its bookmarks to the new server, and the others merge with it. If you want the old server's copy removed, click **Delete from server** in Settings **before** you switch.

## Update

```bash
cd helium-bookmarks
git pull
cd selfhost
docker compose up -d --build
```

New database migrations run automatically when the server restarts.

## Back up

Your data is in the `data` Docker volume, in a SQLite database. To copy it out:

```bash
docker compose cp app:/srv/storage/database.sqlite ./database-backup.sqlite
```

Stop the server first (`docker compose stop app`) for a guaranteed consistent copy, then start it again with `docker compose start app`.

A backup is only useful together with your sync phrase. Without it, nobody can decrypt the data, including you.

## Use Postgres instead of SQLite (optional)

SQLite is fine for personal use and a few devices. To use Postgres, set `DATABASE_URL` in `.env`:

```bash
DATABASE_URL=postgres://user:password@host:5432/helium_bookmarks
```

Then restart with `docker compose up -d`. Tables are created automatically.

## Already have a reverse proxy?

If you already run nginx, Traefik or another proxy that handles HTTPS, remove the `caddy` service from `compose.yaml` and publish the app's port instead:

```yaml
  app:
    ports:
      - "127.0.0.1:8000:8000"
```

Then proxy your domain to `http://127.0.0.1:8000`. Keep the proxy's long-request timeout at 60 seconds or more: the extension holds a request open for up to 25 seconds to get changes from other devices quickly.

## Run it locally without Docker

For development, see the [Backend](README.md#backend) section of the README.
