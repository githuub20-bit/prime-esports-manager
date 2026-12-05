# Self-service verification in v0.10.1

Verification confirms a Discord account and registers the player’s **self-reported** Prime Tanki nickname. The bot uses the association to apply the server nickname and the configured Verified role. Prime Tanki account ownership requires a future approved official provider. Never use the Verified role as proof of game-account ownership.

## Player workflow

1. Select the green **Finish authorization** button on the published verification message.
2. Open the private link and authorize the same Discord account that clicked the button.
3. Enter your own current Prime Tanki nickname. Review it and confirm the registration.
4. The bot saves the association before talking to Discord. It applies the nickname first, then the Verified role. If Discord synchronization is delayed, the registration remains saved and appears as pending.
5. Contact staff if your in-game nickname changes or you need access restored. Returning through the button shows the existing registration.

Nicknames follow the official registration client’s format of 3–15 ASCII characters, beginning with an ASCII letter or digit. Subsequent characters may also include underscore, hyphen, and dot. Case is preserved for display and ignored for uniqueness. [Official registration form](https://playprimetanki.com/register) · [Official registration JavaScript](https://playprimetanki.com/referral-register.js?v=27)

## Manager and staff permissions

Open `/manager → Verification Management`. The section includes Overview, Registered Players, Search Player, Change Game Nickname, Registration History, Verification Logs, Statistics, Verification Settings, Restricted Accounts, and Account Recovery. Use the member picker or search by exact game nickname, Discord user ID, or Discord username. **Search Player** shows whether the target currently holds the configured Discord role. Overview statistics count the bot’s persisted verification state. Discord role checks and Gateway member events reconcile that state.

| Capability              | Purpose                                                                |
| ----------------------- | ---------------------------------------------------------------------- |
| `verification.view`     | Overview, registered players, and statistics                           |
| `verification.search`   | Find an individual registration and inspect Discord role status        |
| `verification.history`  | Review registration and nickname history                               |
| `verification.nickname` | Correct a nickname with a reason and explicit confirmation             |
| `verification.restrict` | Revoke verification access while preserving registration               |
| `verification.recover`  | Reopen and synchronize an existing registration                        |
| `verification.reset`    | Reset a registration and release its nickname while preserving history |
| `verification.logs`     | Read verification logs and set the private delivery channel            |
| `verification.settings` | Pause or reopen self-service registration                              |

Use **Verification Settings → Delegate capability** to grant or explicitly deny one capability for a role. Only the guild owner or an authorized administrator can delegate. Individual verification capabilities do not confer moderation authority. For staff changes outside Overview, grant view and search along with the precise operation capability. On the private log channel, deny View Channel to `@everyone` and explicitly allow only the bot and authorized log readers. Discord audit delivers registration logs through their dedicated destination, separate from the existing entrance logs.

Restrictions preserve the registration and its nickname reservation. A reset releases the nickname and retains the history. Staff corrections, restrictions, recoveries and resets require a reason, a separate confirmation, and renewed permission checks. Staff who need to correct someone’s Discord nickname without restoring a removed Verified role should use **Change Game Nickname**. **Account Recovery** is the explicit access-restoration operation.

## Production prerequisites

- Apply [migration 0006](drizzle/0006_automatic_verification.sql) and the corresponding [runtime grants](drizzle/grant-prime-bot.sql) before deploying the release. The new tables are guild-scoped registrations, short-lived sessions, history, and settings. The live runtime continues to use the restricted `prime_bot` role.
- Keep `ENABLE_SELF_SERVICE_VERIFICATION=false` during the initial rollout if ready to test other workflows first. Enable it for the verification trial only after configuring everything below.
- Set `ENABLE_SELF_SERVICE_VERIFICATION=true`, `ENABLE_MEMBER_EVENTS=true`, and `DISCORD_OAUTH_REDIRECT_URI` to the existing exact HTTPS callback ending in `/verification/discord/callback`. Enable **Server Members Intent** on the bot application in Discord. The feature uses Discord OAuth `identify`. It requires neither Presence nor Message Content Intent.
- Set `VERIFICATION_SESSION_SECRET` in Render’s secret environment configuration. Generate it locally with Node.js using `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` and enter it directly into the secret field. Rotating it invalidates OAuth attempts started with the previous secret.
- In **Manager → Entrance**, configure the Verified role and publish or reconcile the entrance and verification panels so the self-service copy is visible. Keep a green Finish authorization button on the official verification post. Use the configured Verified role in the protected channel permissions.
- Give the bot **Manage Nicknames** and **Manage Roles** with its highest role above the Verified role and eligible players. The Verified role must be assignable and must not grant moderation powers. For staff log delivery, grant View Channel, Send Messages and Embed Links in the staff destination.

## Manual deployment and rollback

Keep Render Auto-Deploy off for a manual rollout. Back up Supabase and record the currently deployed commit and environment. As the migration owner, either run `npm run db:migrate` and then apply the runtime grants, or run the bundled [Supabase SQL Editor script](drizzle/manual/0006_verification_supabase.sql) once. The bundled script also records the Drizzle journal row, so use a single migration path. Verify the new tables and runtime grants before deploying the approved commit. Use the existing Render build, start and readiness configuration. No new slash commands are required.

To stop self-service intake, pause **Verification Settings**. If rolling back, set `ENABLE_SELF_SERVICE_VERIFICATION=false` and restore the previous release. Retain the additive tables and Drizzle journal. Rolling back application code does not revoke roles already granted or restore prior Discord nicknames.

## Manual Discord checks

1. In a private test guild, confirm that the old identity-only flow still works with the feature flag disabled.
2. Enable the feature and publish the verification panel. Check EN, RU and AZ player copy. Try an expired link, an already used link, and authorizing a different Discord account.
3. Register a disposable nickname. Verify nickname, role, channel access, notification and private staff audit. Check duplicate Discord IDs, case-only nickname collisions, and two concurrent attempts at the same nickname.
4. Sign in as authorized staff. Find the account by member picker, Discord ID, Discord username and game nickname. Confirm one correction and verify the audit history and DM. Try a nickname collision and a revoked staff capability.
5. Remove the bot’s nickname or role permission temporarily. Confirm pending state, restore permission, and verify eventual completion without a duplicate registration.
6. Test ordinary leave and rejoin, then manual removal of Verified, staff restriction, reset and explicit recovery. A restricted player must stay restricted after rejoin.

## Reliability and security boundaries

Each Discord identity and normalized nickname has one active association per configured guild. Sessions store hashes of short-lived OAuth state and form tickets. The authorization code and Discord access token are used only for the Discord exchange. Request URLs at any external ingress should be redacted for the OAuth callback. Rate limits apply to link creation and repeated nickname collisions. Successful registration does not validate current Prime Tanki ownership. Nickname squatting remains possible until Prime-backed ownership is available. A private staff review can resolve disputes.

Discord synchronization is confirmed independently from the database reservation. The worker retries previously recorded pending operations. Membership or role changes that occur while the bot is disconnected may require staff reconciliation after it comes back. Use the search panel’s live role status before an exceptional recovery.

Future official verification can resolve a verified game-account ID and nickname through an approved provider, require the returned Discord ID to match the initiator, and pass the proof into the same registration repository. `official_prime_api` records require an official account ID, which has its own uniqueness index. A future dashboard can call the same guild-scoped staff service with a verified actor. This release adds no dashboard or official-provider connection.
