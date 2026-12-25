<p align="center">
  <a href="https://getautomata.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/images/logo-dark.svg">
      <img src="docs/images/logo-light.svg" alt="Automata" width="300">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://getautomata.app">Website</a> ·
  <a href="https://www.getautomata.app/docs/connections/whatsapp">Documentation</a> ·
  <a href="https://github.com/Operational-Intelligence-Inc/automata-whatsapp-server/releases">Releases</a> ·
  <a href="https://github.com/ju-li/automata-mcp">Automata source</a> ·
  <a href="https://www.getautomata.app/contact">Contact</a>
</p>

<p align="center">
  <a href="https://railway.com/deploy/automata-or-whatsapp-telegram-sql-mcp?referralCode=HxrUPo&utm_medium=integration&utm_source=template&utm_campaign=generic"><img src="https://railway.com/button.svg" alt="Deploy on Railway"></a>
</p>

# Automata WhatsApp Server — Self-Hosted WhatsApp REST API Based on Evolution API

Automata WhatsApp Server is a self-hosted REST API for WhatsApp. It links a
WhatsApp number as a device by QR code, stores chats and messages in
PostgreSQL, and lets your code read, send and receive them over HTTP and
webhooks. [Automata](https://getautomata.app), an
[open-source](https://github.com/ju-li/automata-mcp) MCP server, uses it to
connect WhatsApp accounts to Claude, ChatGPT and other AI clients, and it runs
on its own just as well.

It is based on [Evolution API](https://github.com/evolution-foundation/evolution-api)
2.3.7 and keeps its REST API, so existing Evolution API clients work with it,
apart from the breaking changes listed in [CHANGELOG.md](./CHANGELOG.md), most
of them in 3.0.0. It needs no license activation, and it adds fixes for
sessions that run for months.

This project is not affiliated with or endorsed by Evolution Foundation.

### Why Automata WhatsApp Server

- **No license activation.** It starts and serves requests without
  registering with an outside server. Evolution API 2.4.0 and later answer
  `503 LICENSE_REQUIRED` until the instance is activated.
- **Survives restarts.** Incoming events are queued in Redis, so a restart
  replays what was not processed yet, and a health check says when a session
  reads connected but has stopped receiving.
- **Full history.** A history sync asks the phone for up to ten years of
  messages, and a unique index stops duplicate message rows.
- **Security fixes.** A global API key is required, and lookups, media and bot
  sessions are scoped to the caller's instance.

[Full list of changes](#how-it-differs-from-evolution-api) ·
[CHANGELOG.md](./CHANGELOG.md) ·
[Evolution API reference](https://doc.evolution-api.com/)

## Quick start

Use it through Automata, deploy it on Railway, or run the image with Docker.

- **Through Automata:** [sign up at mcp.getautomata.app](https://mcp.getautomata.app/signup)
  and add a WhatsApp connection. WhatsApp connections run on this server;
  there is nothing to deploy.
- **Railway (one click):**
  <a href="https://railway.com/deploy/automata-or-whatsapp-telegram-sql-mcp?referralCode=HxrUPo&utm_medium=integration&utm_source=template&utm_campaign=generic"><img src="https://railway.com/button.svg" alt="Deploy on Railway" align="center"></a>
  The template deploys Automata with this server, Postgres and Redis.
- **Docker:** with PostgreSQL and Redis already running, and a `.env` set up
  as in [Configuration](#configuration):

  ```bash
  docker run -d --name whatsapp-server --restart unless-stopped \
    --env-file .env \
    -p 8080:8080 \
    -v whatsapp_instances:/evolution/instances \
    ghcr.io/operational-intelligence-inc/automata-whatsapp-server:3.6.10
  ```

Then create an instance, and scan the QR code in the response from WhatsApp →
Settings → Linked devices:

```bash
curl -X POST http://localhost:8080/instance/create \
  -H "apikey: $AUTHENTICATION_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"instanceName": "my-number", "integration": "WHATSAPP-BAILEYS", "qrcode": true}'
```

## How it differs from Evolution API

- **No license activation.** It starts and serves requests without registering
  with an outside server. Evolution API 2.4.0 and later answer
  `503 LICENSE_REQUIRED` until the instance is activated, then send periodic
  heartbeats; that code is not part of this fork. The route telemetry
  inherited from Evolution API 2.3, which reported every request to
  Evolution's server, is removed too.
- **No bundled manager UI.** Evolution Manager, served at `/manager`, is
  removed. Manage instances through the REST API, or from Automata.
- **A global API key is required.** The server refuses to start when
  `AUTHENTICATION_API_KEY` is empty or one of the example keys published in
  Evolution's docs.
- **Baileys 7.3.1**, with three patches: a full history sync asks the phone for
  up to ten years instead of one, a linked session no longer marks the
  account online, which muted notifications on the phone, and every recipient
  of a status can ask for it again when it fails to decrypt.
- **Restarts and reconnects:**
  - Baileys events are queued per instance in Redis before they are
    processed, so a restart replays what was not processed yet. This needs
    `CACHE_REDIS_ENABLED=true` and a persistent Redis.
  - An unscanned QR code stops after `QRCODE_LIMIT` codes, and repeated `440`
    conflicts stop after `RECONNECT_CONFLICT_LIMIT` without logging the
    session out.
  - `GET /instance/connectionState/{instance}` also reports the socket's
    health: recent reconnects, the last frame and last inbound message, and a
    verdict (`ok`, `reconnecting`, `looping`, `stalled` or `closed`).
- **Messages:**
  - A unique index on `"Message"` stops duplicate rows. Its migration removes
    existing duplicates first: see [Moving from Evolution API](#moving-from-evolution-api).
  - The status of a sent message follows its receipts, including receipts
    that arrive before the sent message is stored.
- **Security fixes**, among them: S3 media and chat, message and contact
  lookups scoped to the caller's instance, SSRF through media URLs blocked,
  Chatwoot webhooks authenticated, chatbot routes mounted only when enabled,
  and bot session changes limited to the caller's instance.
- **Fixes ported from upstream** 2.3.8 and 2.4.0, adapted to this fork.

[CHANGELOG.md](./CHANGELOG.md) has every change, release by release.

## Configuration

Images are published to `ghcr.io/operational-intelligence-inc/automata-whatsapp-server`,
for `linux/amd64`:

| Tag | Points to |
|---|---|
| `latest` | The latest promoted release |
| `<major>.<minor>`, e.g. `3.6` | The latest promoted release in that line |
| `<version>`, e.g. `3.6.10` | That release, promoted or not |

Pin a version, or better its digest, which each
[release](https://github.com/Operational-Intelligence-Inc/automata-whatsapp-server/releases)
lists. Releases up to 3.6.10 were also published as
`ghcr.io/operational-intelligence-inc/evolution-api-reforged`, which gets no
new releases.

It needs PostgreSQL and Redis. Copy [`.env.example`](./.env.example) to `.env`
and set at least:

| Variable | Value |
|---|---|
| `AUTHENTICATION_API_KEY` | A long random key, e.g. from `openssl rand -hex 32`. Clients send it as the `apikey` header |
| `SERVER_URL` | The URL clients reach this server at |
| `DATABASE_PROVIDER` | `postgresql` |
| `DATABASE_CONNECTION_URI` | The PostgreSQL connection string |
| `CACHE_REDIS_ENABLED` | `true` |
| `CACHE_REDIS_URI` | The Redis connection string |

Database migrations run when the container starts. `.env.example` documents
every other variable.

## FAQ

**Is this a drop-in replacement for Evolution API?**
For Evolution API 2.3.x, mostly. The REST API is the same apart from the
breaking changes in 3.0.0, among them: the global API key is required,
Chatwoot webhook URLs carry a token, and chatbot routes are mounted only when
enabled. Read [Moving from Evolution API](#moving-from-evolution-api) before
you point it at an existing database.

**Does it need a license key, or send data to Evolution's servers?**
No. It needs no license key or activation, and the route telemetry
inherited from Evolution API 2.3 is removed, so it sends nothing to
Evolution's servers.

**Do I need Automata to use it?**
No. It is a standalone REST API server. Automata
([source](https://github.com/ju-li/automata-mcp)) is one client of it, and the
Railway template deploys the two together.

**Does it use the official WhatsApp Business API?**
By default, no. It links your number as a device through
[Baileys](https://github.com/WhiskeySockets/Baileys), the way WhatsApp Web
does. Linking a real number carries a risk of restriction or bans, so use a
spare number for testing. Evolution's `WHATSAPP-BUSINESS` integration for the
official Cloud API is still included.

**Which versions are supported?**
The latest release. See [SECURITY.md](./SECURITY.md).

## Self-hosting

### Railway

1. Deploy the [template](https://railway.com/deploy/automata-or-whatsapp-telegram-sql-mcp?referralCode=HxrUPo&utm_medium=integration&utm_source=template&utm_campaign=generic).
   It runs this server as the **WhatsApp Bridge** service, with Redis,
   Postgres, the Automata app and its Telegram bridge. Every secret is
   generated at deploy.
2. Open the Automata MCP service's domain and sign up. The first account is
   the admin. Add a WhatsApp connection and scan the QR code.
3. Optional: to call the REST API yourself, give the WhatsApp Bridge service a
   public domain (Settings → Networking) if it has none, and send its
   `AUTHENTICATION_API_KEY` as the `apikey` header.

Every service and variable: [Railway deployment](https://www.getautomata.app/docs/self-hosting/railway).

### Docker

The `docker run` command in [Quick start](#quick-start) runs the server.
PostgreSQL and Redis run separately; set their connection strings in `.env`
as in [Configuration](#configuration).

> [!WARNING]
> Linking binds a real WhatsApp number, and numbers that link and unlink
> repeatedly can be banned. Use a spare SIM. Never delete the
> `/evolution/instances` volume: it holds every linked session, and each
> number would have to scan again.

### Moving from Evolution API

The first start of this fork removes duplicate rows from `"Message"` and adds
a unique index, which blocks writes to that table until it finishes. With more
than a few hundred thousand messages, build the index first while the old
server is still running: see
[Moving from stock Evolution 2.3.7](https://getautomata.app/docs/connections/whatsapp#moving-from-stock-evolution-237).
Check the breaking changes in 3.0.0 too: the API key, Chatwoot webhook URLs
and chatbot routes behave differently.

## Development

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

### Releases

A merge into `prod` publishes the version in `package.json` as a pre-release:
a `v<version>` tag, a GitHub release and the `<version>` image. It fails if
that version is already released. Actions → **Promote release** then moves
`<major>.<minor>` and `latest` to it.

## Documentation

- WhatsApp in Automata, including the move from stock Evolution 2.3.7:
  <https://www.getautomata.app/docs/connections/whatsapp>
- Deploying Automata with this server on Railway:
  <https://www.getautomata.app/docs/self-hosting/railway>
- REST API reference (Evolution API v2, which this server keeps):
  <https://doc.evolution-api.com/>
- Every change, release by release: [CHANGELOG.md](./CHANGELOG.md)

## Contributing

Issues and pull requests are welcome at
<https://github.com/Operational-Intelligence-Inc/automata-whatsapp-server>.
Before opening a pull request, run `npm run lint:check`, `npm run test:run`
and `npm run build`; these are the repository's automated checks.

## Security

Do not open a public issue for a vulnerability. See [SECURITY.md](./SECURITY.md).

## License

The terms are in [LICENSE](./LICENSE): the Apache License 2.0 with Evolution
Foundation's additional conditions, carried over unchanged from Evolution API.
Read them before you build a product on this server.

"Evolution Foundation", "Evolution" and "Evolution API" are trademarks of
Evolution Foundation, used here only to say where this code comes from. See
[TRADEMARKS.md](./TRADEMARKS.md) and [NOTICE](./NOTICE).

## Acknowledgments

- [Evolution API](https://github.com/evolution-foundation/evolution-api), by
  Evolution Foundation, which this server is based on
- [CodeChat](https://github.com/code-chat-br/whatsapp-api), which Evolution
  API started from
- [Baileys](https://github.com/WhiskeySockets/Baileys), the WhatsApp Web
  library
