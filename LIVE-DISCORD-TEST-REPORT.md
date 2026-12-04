# Local bot and Discord test guild

## Live passes

| Test                     | Observed result                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Verification post        | The official Discord Bot API returned the stored bot-authored message. Its embed links to the official eSports site and includes English and Russian fields. Its enabled **Finish authorization • Завершить авторизацию** button is green. [Verification post](https://discord.com/channels/1578185653592522845/1578198683558748322/1578528195190460649)                                                                                                      |
| Verification interaction | Clicking the live message returned a private authorization link for the registered localhost callback. The link requested Discord's `identify` scope and used S256 PKCE.                                                                                                                                                                                                                                                                                      |
| Local callback           | After the owner consented in Discord, the real callback displayed **Discord identity confirmed** and **Game-account verification is still pending**. A separate live authorization from a different Discord account showed **Different Discord account**. Reloading either used callback showed **Link expired or already used**. An empty callback returned HTTP 400. The registered redirect remains `http://127.0.0.1:3000/verification/discord/callback`. |
| Manager navigation       | Opened the private Manager in Discord. Confirmed the 13-section menu and live rendered content for Overview, Member Management, Role Management, Moderation, Staff Permissions, Logging Configuration and Server Settings. Other selections were attempted during navigation, but not all settled content and Home, Back, Refresh and Close behaviors were verified.                                                                                          |
| Audit delivery           | Sent one clearly labeled audit delivery test per category via the live bot API and the existing audit writer. All ten messages were fetched from their configured Discord destinations. PostgreSQL marked all ten as sent. The categories were member, role, moderation, message, voice, channel, server, command, system, and verification.                                                                                                                  |
| Localization             | Live audit embeds displayed English, Russian, and Azerbaijani test titles. The verification message displayed the two configured public languages.                                                                                                                                                                                                                                                                                                            |
| Staff boundary           | The application's live authorization check accepted the guild owner for configuration and denied the bot account, which lacks Administrator and a configuration grant. This exercises the staff authorization function using live Discord member data. Other staff and ordinary-member interaction paths require signed-in test accounts.                                                                                                                     |
| Restart and persistence  | Stopped and restarted the local bot. Readiness returned HTTP 200 after it reconnected to Discord and Supabase. The ten new delivery records, 15 existing operations, and one existing expired temporary-role record could still be read from PostgreSQL. The historical operations do not represent fresh command executions in this pass.                                                                                                                    |

The ten audit tests verify message delivery and rendering. Passive Gateway capture requires independent tests for the events each category handles.

## Follow-up on punishment DMs and Muted

- The running application's local configuration had an empty `PLAYER_DM_ACTIONS` list. There were no notification claims or delivery attempts for the owner’s manual test. Enabled the relevant moderation and temporary-role notices in the ignored local `.env` and restarted the localhost bot. Readiness returned HTTP 200.
- A one-time catch-up through the production notifier sent the real **Temporary role expired** notice for the owner's latest completed mute test. Discord accepted it, the same DM message was fetched back through the bot API, and PostgreSQL recorded `notification_sent`. No new punishment was issued. This verifies the real DM transport and notifier. A fresh command-triggered punishment notice remains unverified.
- The notifier now distinguishes Discord API error `50007` (Discord refused the DM) from other failures in the localized audit display and logs the status, API code, action and operation ID without message payloads. A failed language lookup falls back to the configured language. Automated tests cover both cases. The live DM test returned success without a Discord API error.
- The latest Muted assignment moved to `expired` with result `removed`. A live member fetch confirmed Muted was absent, Verified was retained, and the member could read and post again in `general-общий-en`, `general-общий-ru`, and `application-заявки`. This pass did not observe an actual message attempt while the mute was active.
- Checked the manually updated overwrites without editing them. A baseline Verified-plus-Muted member is blocked from posting new messages in the three channels above, but can still post in `requests-запросы-mod`, `tcw-solo`, and `recruit-набор-в-клан`. The same calculation still allows thread replies in all six channels. Read access is retained.
- Live Manager checks added Language Settings, Service Status, Moderation Cases, case-history pagination, Refresh, Back, Home and Close. Service Status showed both Discord and PostgreSQL connected after the restart. The live `/role temporary` registration still lacks the three local options `user`, `role` and `include-history`, so the new slash-command history filter could not be tested against the current registration.
- The live Gateway journal contained delivered role-add and role-remove events from earlier Discord activity. Only the role logging category is currently enabled for passive capture. No new manual Gateway event was generated in this pass. The previous ten audit destination checks tested a separate delivery path.

## Original permission baseline

Before the owner’s manual Discord changes, a member with just the baseline, Verified and Muted roles could retain **Send Messages** and **Send Messages in Threads** in these channels:

- `general-общий-en`
- `general-общий-ru`
- `requests-запросы-mod`
- `tcw-solo`
- `application-заявки`
- `recruit-набор-в-клан`

The calculation used live Discord role permissions and channel overwrites. Muted had no explicit Send Messages deny in these channels. The model retained View Channel and the bot role was above Muted. This pass did not assign Muted or change channel settings. A live expiration test still needs a designated member and a channel with the intended Muted overwrites so restored posting can be observed.

## Automated passes

On Node.js 24.23.0, TypeScript, ESLint, formatting and the production build passed. Vitest passed 105 tests across 11 files. Relevant coverage includes OAuth identity matching, expiration and replay, Manager section serialization and session ownership, staff capabilities, moderation confirmations, temporary-role lifecycle and recovery, overwrite preservation, notification success and failure, history filtering, localization, and migrations against embedded PostgreSQL.

The interrupted hosting preparation was removed from the local changes. OAuth sessions use the existing localhost in-memory store and expire on process restart. No live database migration was applied.

## Pending live tests

- The OAuth callback was tested live for success, mismatch, and replay. Time-based expiration has automated coverage. Full Manager navigation and History page interactions remain partially verified.
- Fresh punishment-triggered DMs, permanent and temporary role mutations, warn, timeout, kick, ban and unban still need an explicitly designated test member and permission to repeat those actions. Nickname changes and real Verified assignment remain gated on trusted game-account proof.
- Purge, slowmode, and lock/unlock need a disposable test channel with the required permissions. The bot lacks guild-wide Manage Channels. A channel-specific grant can support slowmode testing without widening unrelated access.
- No active temporary assignment was present at restart. Recovery with a new assignment, live role-history filters and full passive Gateway event coverage remain open.
