# SubTrack

Track recurring subscriptions in one place. SubTrack is a React + Vite single-page app backed by a small Node.js API (plain `node:http` + `node:sqlite`), with real accounts, server-side persistence, and mobile-friendly navigation.

## Requirements

- Node.js 24 or newer (the server runs TypeScript directly with Node's built-in type stripping and uses `node:sqlite`, so no native build step is needed).
- npm.

## Quick start (development)

```bash
npm install
npm run dev
```

Open http://localhost:4173. `npm run dev` starts both the API on port 8787 (data in `data/subtrack.db`) and the Vite dev server on port 4173, which proxies `/api` to the API.

Create an account on the sign-up screen, or sign in if you already have one. Each account can track up to 5 subscriptions on the free plan; the limit is enforced by the server.

### Mobile access on your local network

Run `start-mobile.bat` (Windows). It prints and copies a `http://<LAN-IP>:4173` URL that you can open on a phone connected to the same Wi-Fi network. Allow Node.js through Windows Firewall if the phone cannot connect. Everything (UI + `/api`) is served through port 4173.

The phone and the API share the same origin, so sign-in cookies work on the LAN address too. The database is still stored on the PC running the server.

## Production build and run

```bash
npm run build
npm start
```

`npm start` runs `server/index.ts`. If `dist/index.html` exists, the server serves the built app and the API from the same origin on http://localhost:8787. Open that URL in a browser.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API (port 8787) + Vite dev server (port 4173), with `/api` proxied |
| `npm run dev:web` | Vite only (expects the API to be running separately) |
| `npm run dev:server` | API server only |
| `npm run build` | Type-check (`tsc -b`) and build the frontend to `dist/` |
| `npm start` | Production server (API + built frontend if present) |
| `npm test` | Runs all tests with `node --test` (formatting, seed/import, icon validation, server API) |
| `npm run lint` | Oxlint |

## Configuration

Copy `.env.example` to `.env` and adjust as needed. Both `server/index.ts` and `scripts/dev.mjs` load `.env` automatically if it exists; real environment variables take precedence over nothing in `.env` (`.env` is only loaded when the process starts, so existing variables must be set before running the command).

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | API / production server port |
| `HOST` | `127.0.0.1` | Bind address for the API server (set `0.0.0.0` to expose directly on the LAN) |
| `SUBTRACK_API_PORT` | `8787` | API port used by the Vite dev proxy and `npm run dev` |
| `SUBTRACK_DB_PATH` | `data/subtrack.db` | SQLite database file; parent directories are created automatically |
| `SUBTRACK_STATIC_DIR` | `dist` (if built) | Built frontend directory to serve from the API server |
| `SUBTRACK_APP_URL` | `http://localhost:<port>` | Public URL used to build password reset links |
| `COOKIE_SECURE` | off | Set to `1` when served over HTTPS so the session cookie is `Secure` |
| `SUBTRACK_ALLOWED_ORIGINS` | empty | Extra comma-separated origins allowed to make API mutations (same-origin is always allowed) |
| `SUBTRACK_RESEND_API_KEY` | empty | Resend API key for password reset emails |
| `SUBTRACK_MAIL_FROM` | empty | From address for reset emails (e.g. `SubTrack <no-reply@example.com>`) |
| `SUBTRACK_OUTBOX_DIR` | `data/outbox` | Where dev-mode reset emails are written when no email provider is configured |

### Password reset email

Password reset always returns the same generic response, whether or not the email exists. The reset link expires after 30 minutes and can be used once; resetting a password signs out all existing sessions.

- **Development / no provider configured:** the email (including the reset link) is written to a `.eml` file in `data/outbox/` on the server machine. Open the file to copy the link. Nothing is sent over the network. In development the link points to `SUBTRACK_APP_URL` (default `http://localhost:4173`; `start-mobile.bat` sets it to the LAN URL).
- **Real email delivery:** set `SUBTRACK_RESEND_API_KEY` and `SUBTRACK_MAIL_FROM` to send through Resend, and set `SUBTRACK_APP_URL` to the URL users actually visit.

### HTTPS and cookies

The session cookie is `HttpOnly`, `SameSite=Lax`, `Path=/` and lasts 30 days. Set `COOKIE_SECURE=1` when the app is served behind HTTPS (for example a reverse proxy) so the cookie is marked `Secure`.

## Data and privacy notes

- Passwords are hashed with scrypt; session and reset tokens are stored only as SHA-256 hashes.
- All subscription routes require a session and are scoped to the signed-in user; unknown or other users' subscription IDs return 404.
- Icons are validated on the server (PNG, JPEG, or WebP only; size and dimension limits) and stored with the subscription record.
- Export a JSON backup from Settings before deleting your account; account deletion requires your password and permanently removes the profile, subscriptions, icons, reset tokens, and sessions from the database.
- **Older local data:** subscriptions saved by previous versions in `localStorage` (`subtrack_v1`) are not synced automatically and sample entries are never imported. After signing in, SubTrack shows a banner (and a Settings row) offering to import that local data into the account. Importing adds the records, keeps a backup copy in `localStorage` under `subtrack_v1_imported_backup`, and requires your confirmation.
- **Payments:** SubTrack is free with a 5-subscription limit; there is no checkout or paid plan, and the UI does not claim otherwise. The "payment method" field on a subscription is only a label you type — do not store card numbers or security codes in it.
- **Backend linting/type-checking:** the frontend is type-checked with `tsc -b`; the server and tests run directly on Node 24 and are covered by `npm test`.

## Project layout

```
server/          Node API: db, security, mailer, validation, app, entrypoint
src/             React app: pages, components, API client, auth + data stores
tests/           node:test suites for formatting, import/seed, icons, and the API
scripts/dev.mjs  Starts the API and Vite together for development
```
