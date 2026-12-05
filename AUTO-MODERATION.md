# Advanced Auto Moderation

Open `/manager → Auto Moderation`. Each Manager session belongs to the staff member who opened it and expires after ten minutes.

| Section                         | Controls                                                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Overview                        | Operating mode, enabled rules, monitored channels, missing Discord permissions, UTC daily counts, recent incidents, emergency disable          |
| Moderation Rules                | Enable or disable the five rule categories and set each category’s severity, action and timeout duration                                       |
| Prohibited Words                | Search, add, edit, disable, categorize, remove, bulk edit and privately export dictionary entries                                              |
| Language Protection             | Channel-to-language mapping, confidence threshold, minimum text length and gaming vocabulary                                                   |
| Spam & Flood Protection         | Observation window and thresholds for volume, repeated messages, similar messages, links, repeated characters, line breaks, emoji and capitals |
| Link & Advertisement Protection | Allowed and blocked hostnames, allowed invite codes, prohibited URLs and optional suspicious URL checks                                        |
| Mention Protection              | User and role thresholds and separate `@everyone` and `@here` settings                                                                         |
| Punishment Policies             | Rule and severity filters, counting windows and editable escalation steps                                                                      |
| Protected Channels              | Channel allowlist and exclusions. Threads inherit their parent’s channel scope                                                                 |
| Exemptions                      | Global and category-specific user, role, channel and category exemptions, plus allowed terms                                                   |
| Violation History               | Search by incident ID, player, channel, rule, severity, action, review status or date range. Review incidents and correct escalation points    |
| Statistics                      | Incidents today, in the last 7 and 30 days, outcomes over 30 days, leading rules and channels                                                  |
| Rule Simulator                  | Test active rules or an individual rule with sample text and channel context                                                                   |
| Settings                        | Detection tuning, reminder cooldowns, evidence retention, mode, staff delegation and log destinations                                          |

## Operating modes

- **Disabled** is the default on a new installation or upgrade. The bot skips content analysis and enforcement. All categories initially start disabled.
- **Monitor only** records matched incidents for staff. It never deletes a message, sends a player notification, creates a warning case or applies a timeout.
- **Active protection** requires an owner or administrator authorized to change the mode and a separate, short-lived confirmation. It requires the Message Content configuration flag.

**Disable now** on Overview stops new processing in the running instance and persists Disabled. A Discord API request already dispatched can still complete. If the control reports an error, check the persisted mode after database access returns. A restart loads the stored policy.

## Rules and settings

Advanced configuration forms validate JSON server-side. Discord limits one modal input to 4,000 characters. Channel, role and member references use Discord IDs. Enable Developer Mode in Discord and use **Copy ID** on the relevant entity. Timeout and cooldown fields use seconds, escalation and evidence windows use days, and confidence ranges from 0.75 to 1. Empty channel inclusion means all eligible channels. Exclusions take precedence.

- **Dictionary.** Starter dictionary version 1 covers a small English and Russian vocabulary. Entries carry a language, enabled flag, severity and category. Whole words and phrases use Unicode normalization and boundaries. Case, compatibility characters and invisible format characters are normalized. Repeats, punctuation and spacing, substitutions, lookalikes, and selected transliterations use a separate aggressive matcher. Probable bypasses default to staff review. The dictionary editor accepts at most 500 entries, each at most 80 characters. Export produces the complete private JSON array. Import replaces the guild dictionary with a UTF-8 JSON attachment up to 256 KiB. Export a copy before replacing it.
- **Language.** Set `language.channels` to a map from channel ID to `en`, `ru` or `az`. The detector uses local lexical evidence, skips short or uncertain samples, and ignores common gaming tokens, mentions, nicknames expressed as mentions, URLs, custom emoji and command-like messages. It can distinguish some mixed-language messages. A language rule defaults to a friendly reminder and contributes no escalation points. Tune language confidence and minimum length in a monitor-only trial.
- **Spam.** Counters are scoped to the player and channel. Edit revisions replace that message’s earlier observation. In-memory observations use hashes and expire from evaluation outside the configured window. A bounded bucket map evicts old entries under load and resets on restart.
- **Links.** Hosts are compared exactly after URL parsing and hostname normalization. Configure legitimate destinations explicitly. URL userinfo, numeric or Punycode hosts can be flagged by optional suspicious URL checks. Invite codes are case-sensitive. The bot never follows a submitted link. The starter policy has no domain blocklist and permits links.
- **Mentions.** Mention counters use Discord-resolved user IDs, role IDs and effective mass-mention metadata. Announcement Studio, other bots, webhooks and system messages are skipped.
- **Exemptions.** Add user, role, channel or category exemptions globally or within a specific rule. Use allowed dictionary terms or phrases for the word rule, the gaming vocabulary for language detection and exact allowed hosts for links. Discord hierarchy protections apply independently of configured exemptions.
- **Punishment.** The optional example uses a 30-day window with delete and warn at one point, five minutes at two, 30 minutes at three, 24 hours at four and staff review at five. **Load example** previews the example. Use **Edit settings** to save it. The policy takes effect in Active protection. Configure a category, severity or both to narrow the policy. The most specific matching policy is used. Steps select the greatest threshold reached. A timeout can last at most 2,419,200 seconds.
- **Reminders.** Set default user and channel cooldowns, or override them with the `reminderUsers` and `reminderChannels` maps. `reminderText` can override the public reminder per language. `reminderDeleteSeconds` controls optional automatic cleanup.

Supported actions are log only, staff review, channel reminder, DM reminder, deletion, formal warning, delete and warn, timeout, and delete and timeout. One message can produce one incident and at most one formal punishment. A deletion can succeed while a following warning or timeout fails. Such incidents show a partial result and require staff review.

## Authorization

The guild owner or a Discord administrator with access to Settings can use **Delegate capability**. Provide the role ID, capability and an allow or deny decision. Delegation rejects the caller’s own roles, managed roles, the default guild role and roles at or above a non-owner administrator’s highest role. An explicit deny takes precedence over a role grant. Mode activation additionally requires Discord Administrator or guild ownership.

| Capability           | Use                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| `automod.view`       | Open Auto Moderation and view overview and statistics                                           |
| `automod.history`    | Browse incident metadata                                                                        |
| `automod.evidence`   | Read unexpired excerpts in addition to history access                                           |
| `automod.review`     | Add an audited review decision and explicitly set whether the incident counts toward escalation |
| `automod.simulate`   | Run private samples                                                                             |
| `automod.words`      | Review and modify the dictionary and export it                                                  |
| `automod.language`   | Edit language policies and gaming vocabulary                                                    |
| `automod.rules`      | Change rule actions, scope, spam, link and mention limits and retention settings                |
| `automod.exemptions` | Manage exemptions                                                                               |
| `automod.punishment` | Manage escalation policies                                                                      |
| `automod.logs`       | Assign log destinations                                                                         |
| `automod.mode`       | Change operating mode subject to activation authorization                                       |

## Discord intent and permissions

1. Sign into the [Discord Developer Portal](https://discord.com/developers/applications), select the bot application and open **Bot**.
2. Under **Privileged Gateway Intents**, enable **Message Content Intent** and save changes. If Discord requires approval for this application, obtain it before requesting the intent. [Discord privileged intents](https://support-dev.discord.com/hc/en-us/articles/6207308062871-What-are-Privileged-Intents)
3. Set the service’s `ENABLE_MESSAGE_CONTENT=true` and start the approved release. The flag defaults to `false`. The existing configured guild is `DISCORD_TEST_GUILD_ID`. The optional `PLAYER_DM_ACTIONS`, `PLAYER_DM_LANGUAGE` and `PLAYER_DM_APPEAL_URL` settings apply to formal warnings, timeouts and deletion notifications. Include `automod.delete` in `PLAYER_DM_ACTIONS` to send a DM for deletion without a formal penalty.

Verify the Gateway connects after enabling the flag. A Discord rejection of the requested privileged intent prevents startup. If authorization is unavailable, set the flag to `false` and restart the service to restore other workflows.

| Action                                   | Minimum relevant permissions                                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| Monitor message events                   | View Channel, plus the Message Content intent                                            |
| Fetch a partial message                  | View Channel and Read Message History                                                    |
| Delete a player message                  | View Channel and Manage Messages                                                         |
| Log an incident or record a warning case | View Channel for an eligible target, and database access                                 |
| Send a public reminder                   | View Channel and Send Messages, or Send Messages in Threads for a thread                 |
| Deliver a player DM                      | Recipient accepts DMs from the bot                                                       |
| Apply a timeout                          | Moderate Members and a higher bot role. Discord owners and administrators are ineligible |
| Deliver an audit embed                   | View Channel, Send Messages and Embed Links in the staff log channel                     |

Use a staff-only log channel with View Channel denied for `@everyone`. The bot checks explicit role grants for the bot’s managed role, Administrator, or `automod.history`. Individual View Channel grants may target the guild owner or bot. A category-specific destination overrides the combined `automod-logs` destination. In Settings, submit an empty channel ID to clear a destination. Delivery uses the existing durable audit worker.

## Privacy and review

Ordinary chat stays out of PostgreSQL. An incident stores the source message ID, channel ID, player ID, rule matches and their confidence, outcome, timestamp and an optional linked case number. Evidence retention defaults to zero. When enabled, the application strips common sensitive patterns and truncates excerpts to 240 characters. Authorized history viewers must explicitly request evidence. Expired excerpts are hidden during reads and cleared by periodic cleanup. Configuration changes and reviews are audited. False-positive review retains the incident and does not reverse a Discord action. Use the existing Cases workflow for case details and authorized manual remediation.

## Release and rollback

After approval, take a database backup and record the current Render release and environment settings before any production change. Apply the tracked Drizzle migrations as the migration owner, then run the runtime grant script as a database owner. Supply the migration-owner connection securely through the process environment.

```sh
npm ci
npm run db:migrate
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f drizzle/grant-prime-bot.sql
npm run build
```

Verify that migration `0005_auto_moderation` added `prime_manager.automod_policies` and `prime_manager.automod_incidents`. The grant script gives `prime_bot` SELECT and INSERT on both and column-specific UPDATE for policy, outcome, review and evidence operations. Existing grants support policy delegation, audit, case creation and player notification. No DELETE, sequence or DDL grant is needed for the new tables. Run the application with the restricted runtime URL. Keep Message Content off and operating mode Disabled for the initial release. Existing command definitions remain compatible with this release.

To roll back, disable the policy through Manager first, set `ENABLE_MESSAGE_CONTENT=false`, and restore the recorded v0.9.0 release in Render. Keep the additive tables and migration journal to preserve incident history and permit a later redeploy. Native timeouts and recorded cases remain in force until they expire or staff review them through established workflows. For an approved permanent schema removal, plan a separate migration that archives incident records and reconciles the Drizzle journal.

## Manual Discord smoke test

Use only an approved private test channel, opted-in test accounts and staff-only log channels.

1. Verify existing verification, role, case, announcement and readiness workflows with the intent off.
2. Enable Message Content in the approved test application, restart and verify the overview. Enable selected rules in Monitor only.
3. Send an exact match, an obfuscated match and benign gameplay text. Edit a benign message into a match. Check that matched categories share an incident and no player action occurs in Monitor only.
4. Exercise the simulator, rule exemptions, per-channel languages, history filtering and evidence permissions. Verify a revoked staff role loses access, and review a false positive.
5. Activate with the authorized confirmation. Verify a channel reminder, confirmed deletion, formal warning, DM, and timeout using disposable accounts. Test DM blocking, missing channel permissions, a higher role and a pre-existing longer timeout.
6. Confirm audit delivery to the intended staff destinations. Use Disable now during testing, verify no new enforcement starts and confirm the mode remains Disabled after a restart.

Dictionary and language rules are heuristic. The simulator does not model a live flood window or Discord API outcome. Render Free can interrupt enforcement during sleep, restarts and Gateway disconnects.
