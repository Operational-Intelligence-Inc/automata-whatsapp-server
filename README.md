# Automata WhatsApp Server

A REST API server for WhatsApp, run by [Automata](https://getautomata.app) to connect WhatsApp accounts. It is based on [Evolution API](https://github.com/evolution-foundation/evolution-api) 2.3.7 and keeps its REST API, with the breaking changes listed in [CHANGELOG.md](./CHANGELOG.md) (most of them in 3.0.0).

This project is not affiliated with or endorsed by Evolution Foundation.

## How it differs from Evolution API

- **No license activation.** It starts and serves requests without registering with an outside server. Evolution API 2.4.0 and later answer `503 LICENSE_REQUIRED` until the instance is activated, then send periodic heartbeats; that code is not part of this fork. The route telemetry inherited from Evolution API 2.3 is still on by default: set `TELEMETRY_ENABLED=false` to turn it off.
- **A global API key is required.** The server refuses to start when `AUTHENTICATION_API_KEY` is empty or one of the example keys published in Evolution's docs.
- **Baileys 7.3.0**, with two patches: a full history sync asks the phone for up to ten years instead of one, and a linked session no longer marks the account online, which muted notifications on the phone.
- **Restarts and reconnects:**
  - Baileys events are queued per instance in Redis before they are processed, so a restart replays what was not processed yet. This needs `CACHE_REDIS_ENABLED=true` and a persistent Redis.
  - An unscanned QR code stops after `QRCODE_LIMIT` codes, and repeated `440` conflicts stop after `RECONNECT_CONFLICT_LIMIT` without logging the session out.
  - `GET /instance/connectionState/{instance}` also reports the socket's health: recent reconnects, the last frame and last inbound message, and a verdict (`ok`, `reconnecting`, `looping`, `stalled` or `closed`).
- **Messages:**
  - A unique index on `"Message"` stops duplicate rows. Its migration removes existing duplicates first: see [Moving from Evolution API](#moving-from-evolution-api).
  - The status of a sent message follows its receipts, including receipts that arrive before the sent message is stored.
- **Security fixes**, among them: S3 media and chat, message and contact lookups scoped to the caller's instance, SSRF through media URLs blocked, Chatwoot webhooks authenticated, chatbot routes mounted only when enabled, and bot session changes limited to the caller's instance.
- **Fixes ported from upstream** 2.3.8 and 2.4.0, adapted to this fork.

[CHANGELOG.md](./CHANGELOG.md) has every change, release by release.

## Run it

Images are published to `ghcr.io/operational-intelligence-inc/automata-whatsapp-server`, for `linux/amd64`:

| Tag | Points to |
|---|---|
| `latest` | The latest promoted release |
| `<major>.<minor>`, e.g. `3.6` | The latest promoted release in that line |
| `<version>`, e.g. `3.6.10` | That release, promoted or not |

Pin a version, or better its digest, which each [release](https://github.com/Operational-Intelligence-Inc/automata-whatsapp-server/releases) lists. Releases up to 3.6.10 were also published as `ghcr.io/operational-intelligence-inc/evolution-api-reforged`, which gets no new releases.

It needs PostgreSQL and Redis. Copy [`.env.example`](./.env.example) to `.env` and set at least:

| Variable | Value |
|---|---|
| `AUTHENTICATION_API_KEY` | A long random key, e.g. from `openssl rand -hex 32` |
| `SERVER_URL` | The URL clients reach this server at |
| `DATABASE_PROVIDER` | `postgresql` |
| `DATABASE_CONNECTION_URI` | The PostgreSQL connection string |
| `CACHE_REDIS_ENABLED` | `true` |
| `CACHE_REDIS_URI` | The Redis connection string |
| `TELEMETRY_ENABLED` | `false`, unless you want to send route telemetry to Evolution's server |

Then:

```bash
docker run -d --name whatsapp-server \
  --env-file .env \
  -p 8080:8080 \
  -v whatsapp_instances:/evolution/instances \
  ghcr.io/operational-intelligence-inc/automata-whatsapp-server:3.6.10
```

Database migrations run when the container starts. `/evolution/instances` holds session files: keep it on a volume.

### Moving from Evolution API

The first start of this fork removes duplicate rows from `"Message"` and adds a unique index, which blocks writes to that table until it finishes. With more than a few hundred thousand messages, build the index first while the old server is still running: see [Moving from stock Evolution 2.3.7](https://getautomata.app/docs/connections/whatsapp#moving-from-stock-evolution-237). Check the breaking changes in 3.0.0 too: the API key, Chatwoot webhook URLs and chatbot routes behave differently.

## Develop

Node.js 20 or later (the image uses Node.js 24), PostgreSQL and Redis.

```bash
git clone https://github.com/Operational-Intelligence-Inc/automata-whatsapp-server.git
cd automata-whatsapp-server
npm ci
cp .env.example .env        # then edit it
npm run db:generate
npm run db:deploy
npm run dev:server
```

CI runs `npm run lint:check`, `npm run test:run` and `npm run build`.

## Releases

A merge into `prod` publishes the version in `package.json` as a pre-release: a `v<version>` tag, a GitHub release and the `<version>` image. It fails if that version is already released. Actions → **Promote release** then moves `<major>.<minor>` and `latest` to it.

## Security

Do not open a public issue for a vulnerability. See [SECURITY.md](./SECURITY.md).

## License

The terms are in [LICENSE](./LICENSE): the Apache License 2.0 with Evolution Foundation's additional conditions, carried over unchanged from Evolution API. Read them before you build a product on this server.

"Evolution Foundation", "Evolution" and "Evolution API" are trademarks of Evolution Foundation, used here only to say where this code comes from. See [TRADEMARKS.md](./TRADEMARKS.md) and [NOTICE](./NOTICE).

## Acknowledgments

- [Evolution API](https://github.com/evolution-foundation/evolution-api), by Evolution Foundation, which this server is based on
- [CodeChat](https://github.com/code-chat-br/whatsapp-api), which Evolution API started from
- [Baileys](https://github.com/WhiskeySockets/Baileys), the WhatsApp Web library
