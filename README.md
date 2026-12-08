# Prime eSports Manager

Prime eSports Manager provides a test-guild Discord bot for Prime Tanki eSports. It uses Node.js 24 LTS, strict TypeScript, Discord.js v14, Supabase PostgreSQL through Drizzle ORM and node-postgres, and Express for health probes.

See the [web management guide](WEB-MANAGEMENT.md) for local dashboard setup, deployment preparation, and current feature coverage.

## Local checks

Install Node.js 24.17 or later on the 24.x LTS line. The version used for local verification is in `.node-version`.

```sh
npm ci
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
```

The checks run without service credentials. The HTTP test binds to an ephemeral loopback port. Storage tests apply the version-controlled migration to an in-process PostgreSQL engine with no database connection string or external server.

## Configuration

Use a dedicated Discord test application installed only in the test guild. If you run a live smoke test later, install it with the `bot` and `applications.commands` scopes. Request no elevated bot permissions and leave privileged Gateway intents disabled. Copy `.env.example` to `.env`, fill in the required settings, and remove optional placeholder lines to take their defaults. Existing process environment variables take precedence.

| Variable                 | Required        | Purpose                                                             |
| ------------------------ | --------------- | ------------------------------------------------------------------- |
| `DISCORD_TOKEN`          | Yes             | Bot token from the dedicated test application                       |
| `DISCORD_APPLICATION_ID` | Yes             | Test application ID                                                 |
| `DISCORD_TEST_GUILD_ID`  | Yes             | Only guild accepted by command registration and interaction routing |
| `DATABASE_URL`           | Yes for runtime | PostgreSQL URI for the dedicated Supabase test database             |
| `HOST`                   | No              | Health listener IP address, default `127.0.0.1`                     |
| `PORT`                   | No              | Health listener port, default `3000`                                |
| `LOG_LEVEL`              | No              | Pino log level, default `info`                                      |

Set `PLAYER_DM_ACTIONS` to a comma-separated subset of `warn,timeout,untimeout,kick,ban,unban,add,remove,temp,extend,shorten,cancel,temporary.expired` to enable private notifications. The default is empty. `PLAYER_DM_LANGUAGE` defaults to `en` and accepts `en`, `ru`, or `az`. Set `PLAYER_DM_APPEAL_URL` to an HTTPS appeals page if available. See the [manual hosting setup](#manual-github-and-render-setup) and the [readiness report](READINESS.md) for the Muted permission plan and official account integration proposal.

## Manual GitHub and Render setup

Version 0.10.1 adds optional self-service Discord registration with a player-reported Prime Tanki nickname. See the [Verification Management and rollout guide](VERIFICATION.md).

**Auto Moderation** in `/manager` starts disabled, includes a rule simulator and can record incidents in Monitor only before staff enable enforcement. See the [Auto Moderation operator guide](AUTO-MODERATION.md) and the [future dashboard integration plan](WEB-DASHBOARD-PLAN.md).

The private **Professional Embed Studio** remains available in `/manager` for messages, embeds and bilingual information panels. See the [Studio workflow](ANNOUNCEMENTS.md).

1. Create a private GitHub repository in your intended account. Before committing locally, run `git status --short --ignored` and `git check-ignore .env`. Review the exact files you stage with `git diff --cached --name-only` and `git diff --cached`. Stage source, documentation, migrations, `.env.example`, and the public CA certificate if needed. Configure GitHub secret scanning and push protection if offered for your repository. Add the new GitHub URL as `origin` and push the reviewed branch.
2. In Render, create a **Web Service** from that private GitHub repository and choose the intended branch, **Node**, and a single instance. The checked-in `.node-version` pins Node.js. Set **Build Command** to `npm ci --include=dev && npm run build`, **Start Command** to `npm start`, and **Health Check Path** to `/readyz`. Set `HOST=0.0.0.0` and let Render supply `PORT`. Free instances can sleep or restart, delaying Discord responses and expiration reconciliation. Use an always-on plan if continuous scheduling is required. [Render Web Services](https://render.com/docs/web-services) · [Node.js versions on Render](https://render.com/docs/node-version)
3. Add `DISCORD_TOKEN`, `DISCORD_APPLICATION_ID`, `DISCORD_TEST_GUILD_ID`, and `DATABASE_URL` in Render's secret configuration. Use the restricted `prime_bot` Supabase URI. Keep TLS hostname and certificate validation enabled with `sslmode=verify-full`. If Supabase requires a custom CA, use the project's checked public CA certificate or a Render secret file, and set `sslrootcert` in the URI to its absolute Linux path. For example, a secret file named `supabase-ca.crt` is available at `/etc/secrets/supabase-ca.crt`. Remove any Windows-only certificate path from the hosted URI. Use the schema owner separately to apply approved migrations and [the runtime grants](drizzle/grant-prime-bot.sql). [Supabase TLS setup](https://supabase.com/docs/guides/platform/ssl-enforcement)
4. Set `PLAYER_DM_ACTIONS=warn,timeout,untimeout,kick,ban,unban,temp,extend,shorten,cancel,temporary.expired` for the current local notification policy. Add `add,remove` if permanent-role notifications are wanted. Configure optional `PLAYER_DM_LANGUAGE`, `PLAYER_DM_APPEAL_URL`, and `LOG_LEVEL`. Keep `ENABLE_TEST_VERIFICATION=false`. Enable `ENABLE_MEMBER_EVENTS` only if the existing application is authorized for the corresponding privileged Gateway intent.
5. To use the Discord identity test over HTTPS, register the exact `https://<service>.onrender.com/verification/discord/callback` URI under **Discord Developer Portal → OAuth2 → Redirects** and set that same value as `DISCORD_OAUTH_REDIRECT_URI`. The existing OAuth2 flow uses `identify` and S256 PKCE. It proves Discord identity only. Its in-memory sessions expire on restart. Keep official game-account verification disabled until there is trusted website proof. [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2)
6. Stop the local bot before starting the hosted instance with the same token. Check `/healthz` for HTTP liveness and `/readyz` for the Discord Gateway and PostgreSQL. Check local shutdown and reconnect logs before cutover. Active temporary roles persist in PostgreSQL and the worker resumes expiration checks after restart. Avoid running two instances for the same test guild during cutover.

If Render's port scanner reports a listener on localhost only, set `HOST=0.0.0.0` under the web service's **Environment** settings. A successful Discord Gateway connection does not make the HTTP listener reachable. Keep the process on Render's supplied `PORT` and use the public HTTPS URL without the container port in the Discord OAuth2 redirect. [Render port binding](https://render.com/docs/web-services#port-binding)

`npm run register:commands` explicitly registers or updates the four named commands in the configured guild, preserving unrelated commands. It needs only the Discord settings and makes Discord API calls. `npm run dev` starts the source bot. `npm run build` followed by `npm start` starts the compiled bot. Startup checks the application ID and guild membership after Gateway authentication.

## PostgreSQL setup

For a later live test, use the direct URI from the Supabase Connect panel if your network supports its address family, or use the session pooler URI on IPv4-only networks. Remote connections use certificate and hostname verification. Use `sslmode=verify-full` and add `sslrootcert` with a percent-encoded path if the endpoint needs the Supabase CA. Percent-encode special characters in credentials. Plaintext is limited to loopback. See the [Supabase connection guide](https://supabase.com/docs/guides/database/connecting-to-postgres) and [TLS setup](https://supabase.com/docs/guides/platform/ssl-enforcement).

- `npm run db:generate -- --name=<change_name>` compares the Drizzle schema in `src/db/schema.ts` against the snapshots and creates a SQL migration and updated metadata in `drizzle/`. It runs offline. Keep the SQL and metadata together in version control.
- `npm run db:migrate` explicitly connects to `DATABASE_URL` and applies pending SQL migrations. Run it with a schema-owning migration account before starting the bot. The bot does not run migrations on startup.
- For runtime, use a database role with schema `USAGE` and `SELECT`, `INSERT`, and `UPDATE` on `prime_manager.language_preferences`. Keep `prime_manager` outside the Supabase Data API exposed schemas. The database connection requires no Supabase Auth.
- P1.1 replaces the persistence implementation and does not copy records from an existing database. The SQL migration creates an empty preferences table keyed by guild and user IDs. Users can set their language again with `/language`.

## Commands

| Command              | Access             | Behavior                                                                             |
| -------------------- | ------------------ | ------------------------------------------------------------------------------------ |
| `/manager`           | Manage Server      | Opens an ephemeral embed with Overview and Service Status views and a refresh button |
| `/help`              | Test-guild members | Lists commands available to the caller                                               |
| `/status`            | Test-guild members | Displays Gateway and database connection state                                       |
| `/language [locale]` | Test-guild members | Shows or saves Azerbaijani (`az`), English (`en`), or Russian (`ru`)                 |

Responses are ephemeral. A saved preference takes precedence over the caller's Discord locale. Azerbaijani and Russian locale tags select their matching languages. Other locales fall back to English. Access denials and unknown actions use the Discord locale directly.

## Health endpoints

- `GET /healthz` returns HTTP 200 while the HTTP service is alive.
- `GET /readyz` returns HTTP 200 when startup has completed and both dependencies are available. It returns HTTP 503 during initialization, dependency outages, or while draining. The bot checks the migrated PostgreSQL preference table at startup and every five seconds without fetching rows. A failed probe makes readiness return HTTP 503 until a later probe succeeds.

## P4.1–P7

Use `/manager` for the 13-section ephemeral console, audit history, logging settings, and Entrance & Verification. Public verification shows the official integration status. Game credentials are never requested. The owner-operated test mode is disabled by default and uses a dedicated, unprivileged test role.

`ENABLE_MEMBER_EVENTS` and `ENABLE_TEST_VERIFICATION` default to `false`. Member events additionally require approval and the Server Members switch in the Discord Developer Portal. Keep Message Content and Presence disabled. Passive message logs store metadata only. See the [operational guide and Azerbaijani test checklist](MANAGEMENT.md#p41p7-operations).

## Manager stabilization

Manager now restores valid member, role, and channel defaults during the same session. Role and temporary-role actions display a localized review before execution. Logging Configuration refreshes after channel-ID entry, displays the destination and passive retention, and offers an authorized test log. Audit and passive log embeds resolve available Discord names and show structured state as labeled fields. Gateway message logging remains metadata-only.

This update needs a bot restart and a fresh `/manager` session. No migration or command registration is required. See the [Azerbaijani stabilization checklist](MANAGEMENT.md#menecer-sabitl%C9%99%C5%9Fdirm%C9%99-s%C4%B1naq-siyah%C4%B1s%C4%B1).

## Architecture and management features

- `src/main.ts` owns the Gateway, HTTP server, and shutdown lifecycle. It starts shutting down if the bot is installed in an unexpected guild. See the management guide for the logging intent matrix.
- `src/config.ts` and `src/logger.ts` validate settings and emit structured logs. Service exceptions are reduced to safe error codes.
- `src/discord/router.ts` checks guild and permissions before dispatching slash commands, buttons, select menus, and modal submissions. `routes.ts` holds typed handlers and command definitions, `panel.ts` builds embeds and components, and `src/register.ts` registers commands explicitly.
- `src/authorization.ts` centralizes interaction access and a reusable role-change guard. The guard checks guild ownership boundaries, actor and bot permissions and role positions, and blocks self-targeting, managed roles, `@everyone`, and administrator-role assignments. Future mutation handlers must use current Discord state and apply any channel-specific policy before writing.
- `src/storage.ts` owns the PostgreSQL pool, readiness probe, and language preference repository. It writes only the guild ID, Discord user ID, and chosen language when a user sets a preference. There is no member import.
- `src/localization.ts` provides typed Azerbaijani, English, and Russian message catalogs.
- `src/verification/provider.ts` defines the contract for an official, provider-hosted account-link flow. Implementation and a live integration depend on approval from the official website developers.
- `tests/` covers configuration, localization, role hierarchy, routing, command definitions, and HTTP health responses.

P2–P4 add role and staff policies, temporary-role scheduling, moderation cases, and audit events. See the [management guide](MANAGEMENT.md) for the complete command reference, migration and runtime grants, Discord setup, and manual test checklist.
