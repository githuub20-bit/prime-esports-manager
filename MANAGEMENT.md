# Prime eSports Manager P2–P4

## Advanced Auto Moderation

Open `/manager → Auto Moderation` for rule configuration, the private simulator, incident history, staff review, operating mode and emergency disable. Automatic formal warnings and timeouts are visible in the existing **Cases** section. See the [Auto Moderation operator guide](AUTO-MODERATION.md) for the full navigation, capability list and deployment checklist.

## What changed

P2 adds guild-scoped staff capabilities, role allowlists and permanent role operations. P3 persists temporary assignments and claims expiration work in PostgreSQL. P4 adds member and channel moderation, confirmation buttons, and guild-scoped cases. Management actions and authorization denials have a PostgreSQL audit trail. Discord audit embeds use separate, configurable destinations. P1 commands, language preferences and health endpoints remain available.

The Discord router and panel carry ephemeral responses. The management service dispatches staff actions through the policy and role modules, the temporary-role worker, and the moderation module. PostgreSQL records pending work before Discord calls. Claims use conditional updates and a unique active-role index. Uncertain outcomes are retained for review instead of blindly repeating a destructive Discord request.

## Command reference

Options below use their names as displayed by Discord. Add a reason of 5–400 characters for each mutation that requests one.

| Command                                              | Options and behavior                                                                                  |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `/manager`, `/help`, `/status`, `/language [locale]` | Panel, authorization-filtered command list, service status, and locale                                |
| `/role add`, `/role remove`                          | `user role reason` for an allowlisted permanent role                                                  |
| `/role info`, `/role list`, `/role history`          | `role` for info, `user` for list or paginated history                                                 |
| `/role temp`                                         | `user role duration reason`                                                                           |
| `/role extend`, `/role shorten`                      | `assignment duration reason`, where assignment is the UUID; duration is the amount to add or subtract |
| `/role cancel`                                       | `assignment reason`                                                                                   |
| `/role active`, `/role temporary`                    | `user` for member assignments, or no arguments for guild assignments                                  |
| `/warn`                                              | `user reason` records a warning                                                                       |
| `/warnings`, `/history`                              | `user` opens paginated warnings or full moderation history                                            |
| `/case`                                              | `id` is a guild-scoped case number                                                                    |
| `/timeout`, `/untimeout`                             | `user duration reason` to set, `user reason` to clear                                                 |
| `/kick`, `/ban`                                      | `user reason`                                                                                         |
| `/unban`                                             | `user-id reason`                                                                                      |
| `/purge`                                             | `amount reason`; amount 2–100; Discord-eligible recent messages only                                  |
| `/slowmode`                                          | `duration reason`; 1 second to 6 hours, or `0` to clear                                               |
| `/lock`, `/unlock`                                   | `reason`; records and restores the channel's `@everyone` Send Messages overwrite                      |
| `/config logs set`                                   | `category channel`                                                                                    |
| `/config logs view`, `/config logs test`             | No options for view; `category` for test                                                              |
| `/config staff`                                      | No options to view; `role capability allow` to write                                                  |
| `/config roles`                                      | No options to view; `role assignable protected` to write                                              |

Duration input uses ordered units, for example `30m`, `2h`, `1d`, `7d`, `2w`, `1d12h`. Temporary roles accept one minute to 30 days. Timeouts accept one minute to 28 days. Discord timestamps display in the viewer's timezone.

## Developer Portal and bot permissions

Use the existing test application and guild. Enable the bot and applications.commands install scopes. The Gateway intent matrix below applies to P5–P7. The bot fetches individual members by ID and uses Discord audit entries to verify temporary-role ownership.

Grant the bot these permissions for the features enabled in the test guild.

| Function                        | Bot permissions                                                         |
| ------------------------------- | ----------------------------------------------------------------------- |
| Role operations and lock/unlock | Manage Roles                                                            |
| Temporary role ownership checks | View Audit Log                                                          |
| Native timeout and untimeout    | Moderate Members                                                        |
| Kick, ban, unban                | Kick Members and Ban Members as applicable                              |
| Purge                           | View Channel, Read Message History, Manage Messages                     |
| Slowmode                        | Manage Channels                                                         |
| Log delivery                    | View Channel, Send Messages, Embed Links in each configured log channel |

Position the bot above roles it assigns and members it moderates, below trusted administrator roles. Bot Administrator is unnecessary. Role-management staff need Manage Roles in addition to the configured capability. Moderator actions also require their corresponding native permission. Server owners can bypass the actor hierarchy where Discord permits it. They still cannot target protected users or bypass the bot's hierarchy.

## Configure staff and roles

1. As server owner or Discord Administrator, use `/config staff` with a Discord role selector and one capability at a time. Role names are descriptive and need not be unique.
2. For an eSports Administrator role, grant the desired role, temporary-role, and audit capabilities. For a Discord Moderator role, grant `moderation.read` and whichever of `moderation.member` and `moderation.channel` are needed. Assign only the matching native Discord permissions. Configuration access is reserved for the owner and Discord administrators.
3. Available staff capabilities are `roles.read`, `roles.write`, `temporary.read`, `temporary.write`, `moderation.read`, `moderation.member`, `moderation.channel`, and `audit.read`. An explicit deny on any matching role takes precedence over grants and native administrator access to those features. The owner retains access.
4. In `/config roles`, allowlist only non-privileged roles the bot may change. Mark sensitive roles as protected. The bot treats staff-policy roles and their holders as protected. Do not use a staff role as an assignable role.
5. Set existing channels for `role-logs`, `moderation-logs`, `command-logs`, and `system-logs` using `/config logs set`, then use `/config logs test` for each. Log delivery failure leaves the database event available.

## Database migration and local startup

Use Node.js 24 and run `npm ci`. The P1.1 environment names still apply. Configure the test database URI and keep certificate verification enabled. Only after the owner approves a database change, use a schema-owner connection as `DATABASE_URL` and run `npm run db:migrate`, then run `drizzle/grant-prime-bot.sql` on the same database as the schema owner. Run the bot using the separate `prime_bot` credentials. The grant script gives no ownership, DELETE, DDL, or sequence permissions.

The P2–P4 migration adds `guild_settings`, `staff_policies`, `role_policies`, `log_destinations`, `management_operations`, `temporary_assignments`, and `audit_events` in `prime_manager`. Cases and confirmations share the operations journal. Audit delivery is tracked independently from execution. The guild case counter uses a database row rather than a sequence. Existing preferences and their grants carry over.

After migration approval, run `npm run register:commands` with the test application settings and `npm run dev`. For compiled startup, run `npm run build` and `npm start`. Check `/healthz` and `/readyz` on the configured local port. These commands connect to the configured services.

## Manual Discord test checklist

1. Verify the test guild ID, bot permissions, staff hierarchy and approved migration before registration. Use disposable test accounts, roles and channels.
2. As a regular member, verify `/help`, `/language`, and denial on staff commands. Test that a staff member sees only authorized command groups and subcommands.
3. Configure one benign assignable role and one protected role. Test allowed add/remove and rejected self-targeting, protected targets, privileged roles, and equal or higher roles.
4. Assign a temporary role to a disposable member, verify its UUID and expiry, then extend, shorten and cancel it. Try a conflicting permanent assignment and observe rejection.
5. Repeat a temporary assignment with a one-minute duration and restart the bot before expiration. Verify expiration and audit delivery. Repeat with a manually removed role and a pre-existing permanent role. Verify neither is removed by the scheduler.
6. Test warn, native timeout and untimeout against a disposable target. Verify case numbers, warning history, expiry timestamps and status. Test expired and double-clicked confirmation buttons before using kick or ban.
7. In a disposable channel, test purge and slowmode. Record the initial overwrite, lock, edit an unrelated permission, then unlock and compare. Change Send Messages manually before unlocking and verify the bot refuses a conflicting restoration.
8. Check English and Russian panel output, pagination, and log embeds. Deny the bot permission to send to one test log channel and verify database audit persistence independently of delivery.

## Operational limits

- Temporary expiry and explicit cancellation require attributable Discord audit-log evidence. If the applicable entry is missing from the most recent 100 role updates, the role may be marked uncertain for manual review. Interrupted assignments are recovered from existing Discord state when ownership is verifiable. Ambiguous assignments are quarantined. Startup does not issue a role grant. The worker checks ownership of due assignments and processes them when the test guild and database are available.
- Discord and PostgreSQL cannot commit together. Ambiguous post-request failures retain an uncertain operation or assignment. Inspect the Discord state and audit trail before manually resolving it. Delivery failures require a destination review; they never rerun an operation.
- A channel lock applies to the `@everyone` Send Messages overwrite. Other explicit allows can still permit posting. Unlock checks the current Send Messages state and preserves unrelated overwrite bits. Discord does not offer conditional overwrite writes, so concurrent edits outside the bot still require operator care.
- Native Discord timeouts remain authoritative. The worker rechecks cases at their recorded expiration. A manually cleared timeout can continue to appear successful in case history until that check.
- The panel provides navigation, service refresh, role and member selection, staff policy inspection, record pagination, and a moderation case lookup modal. Mutation and configuration inputs use slash commands.

P5–P7 extend these workflows as described below.

## P4.1–P7 operations

### What changed

- P4.1 adds Azərbaycan dili to `/language`, the panel, stored preferences, dialogs, command help and log presentation. Slash command names remain stable. Discord’s native command localizations use supported locales such as Russian. Azerbaijani is selected inside the bot and applies to its replies and components.
- P5 adds guild-scoped member, role, moderation, message, voice, channel, server, command, system and verification categories. Configure destinations and enablement in Logging Configuration. The old `/config logs set`, `view`, and `test` commands still work with the expanded category list. A configured legacy moderation destination keeps receiving operational audit messages until explicitly disabled. Passive event ingestion is opt-in per category.
- P6 adds the Overview, Member Management, Role Management, Temporary Roles, Moderation, Staff Permissions, Moderation Cases, Audit History, Logging Configuration, Entrance & Verification, Server Settings, Language Settings, and System Status views. The moderation and temporary-role sections open localized forms that use the same policies and confirmation flow as slash commands. Channel actions use the selected text or announcement channel, or the channel where the panel was opened if no destination is selected. A user gets one ten-minute session per guild. Opening another panel or restarting invalidates it. Older component revisions and consumed confirmations cannot be reused.
- P7 adds server-owned entrance settings. Configure the three channels, Verified and optional Unverified roles, the verification log channel, an approved artwork URL, and EN/RU/AZ welcome, rules and verification copy. To edit a specific language's public copy, select that response language before opening **Edit text**. Public EN and RU are always present, and AZ is optional. Preview is ephemeral. Publish requires confirmation, and subsequent publishes edit the recorded entrance and verification messages.

### Exact owner-run setup

1. Use Node.js 24 LTS and run `npm ci`.
2. Set `DATABASE_URL` temporarily to the TLS-verified schema-owner URI and run `npm run db:migrate`. Migrations `0002_az_logging_entrance.sql` and `0003_audit_delivery_retry.sql` are incremental. They preserve existing data and introduce `logging_policies`, `gateway_logs`, `entrance_settings`, and `entrance_messages`, plus the audit delivery columns.
3. Run [drizzle/grant-prime-bot.sql](drizzle/grant-prime-bot.sql) as the schema owner, for example through Supabase SQL Editor. With a separately configured TLS-verified psql service for the owner, run `psql "service=prime_owner" --set=ON_ERROR_STOP=1 --file=drizzle/grant-prime-bot.sql`. The script grants DELETE only for expiring passive event rows and grants no DDL, ownership, or sequence privileges. Keep the P1.1 language preference grants.
4. Restore the TLS-verified `prime_bot` runtime `DATABASE_URL`. Fill in the dedicated Discord application and guild settings. Keep the verification simulation and privileged member intent disabled unless explicitly needed for an approved test.
5. Run `npm run register:commands` against the dedicated test guild. Run `npm run build` and `npm start`, or use `npm run dev` for a source run.

### Discord permissions and Gateway intents

| Setting                                  | Requirement                                                                                                                                                                                                 |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Guilds                                   | Required for normal routing, channels, guild state and role state                                                                                                                                           |
| Guild Moderation                         | Used for exact audit-entry events and ban/unban events                                                                                                                                                      |
| Guild Messages                           | Used for cached and partial guild message edit/delete metadata                                                                                                                                              |
| Guild Voice States                       | Used for channel joins, leaves, switches, server mute and deafen                                                                                                                                            |
| Guild Members                            | Optional and privileged. Enable the Server Members switch only after owner approval and set `ENABLE_MEMBER_EVENTS=true` before restarting. Required for dependable member joins, leaves and member updates. |
| Presence and Message Content             | Leave disabled. The logging implementation stores no message bodies, attachments, or private messages.                                                                                                      |
| View Audit Log                           | Required for reliable administrative attribution and temporary-role ownership verification. Fallback events report unknown actors when this permission is absent.                                           |
| View Channel, Send Messages, Embed Links | Required in each configured log destination and publication channel                                                                                                                                         |
| Read Message History                     | Required to verify, update and recover the bot's published messages                                                                                                                                         |
| Manage Roles                             | Required only for existing management behavior and the explicitly enabled test-role simulation                                                                                                              |
| Existing moderation permissions          | Apply the P2–P4 permissions above for features you enable. Administrator is unnecessary.                                                                                                                    |

[Discord Gateway intents](https://docs.discord.com/developers/events/gateway#gateway-intents) · [Discord audit log](https://docs.discord.com/developers/resources/audit-log)

### Logging, publication and recovery

Logging Configuration uses a native Discord channel picker. After selecting a category, choose a text or announcement channel, or use **Enter channel ID**. The bot validates the channel against Discord and confirms the saved destination. It checks the operator’s View Channel permission and the bot’s View Channel, Send Messages, and Embed Links permissions. A missing picker entry can reflect Discord client state, channel type, or the operator’s access. After updating the bot, rebuild and restart it, then open a fresh `/manager` panel. This selector update requires no migration or command registration.

- Passive records use guild-scoped deduplication keys. Discord audit entries supply their exact executor when available. Unknown actors stay unknown. Voice and fallback events without delivery IDs use short time buckets, so identical rapid transitions may collapse. The queue is bounded and best-effort during overload or a database outage. Staff-entered reasons are retained on operational audits. Keep reasons free of private or authentication data.
- Passive retention applies to new records and supports 1–90 days. The worker deletes only expired passive rows. PostgreSQL audit and case records have independent retention. Deleting a database record does not delete a Discord message. Transient delivery errors use bounded retries and a stable Discord nonce. Interrupted deliveries whose outcome is unknown stay available for inspection.
- A publication interrupted after sending is recovered by finding the bot's matching marker within the latest 100 messages. Use **Server Settings → Recover publication** to reconcile. A deleted or relocated publication is never automatically recreated. If recovery cannot find a unique marker, inspect the channel and retained binding before approving a database repair. The bot does not delete old announcements or move channels.
- Use **Server Settings → Review uncertain records** as the guild owner. Enter the operation or assignment UUID and a reason after inspecting Discord directly. The operation is marked reviewed with an audit record. The bot does not replay it. A temporary-role record can be released only when the role is confirmed absent. Ambiguous lock or unlock states still require manual inspection and repair.
- The test simulation requires `ENABLE_TEST_VERIFICATION=true`, the configured test guild, owner or Administrator authorization, explicit confirmation, and a distinct role with zero permissions and no channel overwrites. The role must be below the bot and, for a non-owner administrator, below the actor. It applies only to the initiating administrator and records a simulation. The public button never grants roles.
- The official provider contract remains unavailable. An approved account-linking endpoint, authenticated result format, replay protection, Discord-identity binding, and nickname synchronization rules are needed before real role grants or nickname updates can be enabled. The configured official website is a public informational link.

### Əl ilə sınaq siyahısı · P1–P7

1. **Hazırlıq.** Yalnız sınaq serverinin və Discord tətbiqinin identifikatorlarını yoxlayın. Miqrasiyaları sahib hesabı ilə təsdiqləyin, qrant skriptini icra edin və botu `prime_bot` hesabı ilə başladın. `/healthz` və `/readyz` cavablarını yoxlayın.
2. **P1.** `/help`, `/status`, `/manager` və `/language` əmrlərini icra edin. Adi üzv kimi idarəetmə panelinə girişin rədd edildiyini yoxlayın. Botu yenidən başladın və seçilən dilin saxlandığını təsdiqləyin.
3. **P2.** Mövcud sınaq rolları ilə `/config staff` və `/config roles` qaydalarını təyin edin. `/role info`, `list`, `add`, `remove`, `history` əmrlərini yoxlayın. Qorunan rola, öz hesabınıza və eyni və ya daha yüksək rolu olan üzvə rol tətbiq olunmamalıdır.
4. **P3.** `/role temp` ilə bir dəqiqəlik rol verin. `active`, `temporary`, `extend`, `shorten` və `cancel` əmrlərini sınayın. Vaxt bitməzdən əvvəl botu yenidən başladın. Daimi və ya əl ilə yenidən verilmiş rol avtomatik silinməməlidir.
5. **P4.** Birdəfəlik sınaq hesabları ilə `warn`, `warnings`, `timeout`, `untimeout`, `kick`, `ban`, `unban`, `history` və `case` əmrlərini yoxlayın. Təsdiqi iki dəfə basın, başqa istifadəçi ilə basın və ya müddəti bitdikdən sonra sınayın. Əməliyyat təkrarlanmamalıdır.
6. **P4, kanal əməliyyatları.** Birdəfəlik kanalda `purge`, `slowmode`, `lock` və `unlock` əmrlərini yoxlayın. Kilid aktiv ikən əlaqəsiz icazəni dəyişin. Kilid açıldıqda həmin icazə qorunmalıdır.
7. **P4.1.** AZ, EN və RU dillərini həm `/language`, həm də paneldən seçin. Mətnlərdə ə, ı, ö, ü, ş, ç və ğ hərflərini, menyuları, pəncərələri, təsdiqləri və xəta mesajlarını yoxlayın.
8. **P5, üzv və rol.** Təsdiq varsa, `ENABLE_MEMBER_EVENTS=true` parametrini və Discord Server Members seçimini aktivləşdirin. Sınaq üzvünü qoşun və çıxarın, ləqəbi və avatarı dəyişin. Əl ilə rol verin, dəyişin və geri alın. İcraçı məlum olmadıqda jurnal bunu açıq göstərməlidir.
9. **P5, digər jurnallar.** Hər kateqoriya üçün mövcud kanal seçin. Mesajı redaktə edin və silin, toplu silməni sınayın, səs kanalını dəyişin, kanal icazəsini və server ayarını yeniləyin. Mesajın mətni və şəxsi məlumatlar jurnala düşməməlidir. Kateqoriyanı söndürün, sonra jurnal kanalında botun göndərmə icazəsini müvəqqəti götürüb çatdırılma vəziyyətinə baxın.
10. **P6.** İcmalda həqiqi üzv sayını və xidmət vəziyyətini yoxlayın. On üç bölməni, Geri, Ana səhifə, Yenilə və Bağla düymələrini, seçimləri, səhifələməni və iş axtarışını sınayın. Köhnə paneldən, müddəti bitmiş pəncərədən və icazəsi götürülmüş əməkdaş hesabından verilən sorğular rədd edilməlidir.
11. **P7, giriş.** Mövcud giriş, qaydalar, təsdiqləmə və jurnal kanallarını, təsdiqlənmiş rolu və banneri təyin edin. EN və RU mətnlərini ayrı-ayrılıqda redaktə edin, sonra istəyə görə AZ dilini aktivləşdirin. Önizləməni yoxlayın və dərc əməliyyatını təsdiqləyin. Yenidən dərc etdikdə eyni iki mesaj yenilənməlidir.
12. **P7, təhlükəsizlik.** İctimai **Avtorizasiyanı tamamla** düyməsi inteqrasiyanın gözlənildiyini göstərməli, heç bir rol verməməlidir. Təsdiqlənmiş sınaq üçün ayrıca, sıfır icazəli rol yaradın, onu seçin və `ENABLE_TEST_VERIFICATION=true` ilə botu yenidən başladın. Adi istifadəçi sınağı aça bilməməlidir. Administrator təsdiqlədikdən sonra yalnız onun özünə sınaq rolu verilməli və hadisə jurnalda görünməlidir. Sonra sınaq rejimini söndürün.

## Manager stabilization

Selections are scoped to the current panel session. Valid entities take precedence in native default values. If a member leaves or a role or channel is deleted, the panel labels the selection unavailable and keeps it until replaced. Session ownership, revisions, and one-use confirmations still apply. The Role and Temporary Roles views keep navigation, refresh, and pagination inside the view selector to fit Discord’s five-row limit.

Role assignment checks, protected staff and role protections, native Discord permissions, PostgreSQL ownership tracking, case numbering, and the temporary-role expiration worker use the existing security paths. Temporary-role forms ask for a whole duration and unit and display a review before execution. Replay or stale panel revisions invalidate that review. The slash commands remain available.

Audit delivery and gateway logging share a renderer. It resolves Discord names and mentions when available and uses localized fallbacks otherwise. Log messages disable mention notifications. Raw event structures and IDs remain in PostgreSQL. Some changes expose only metadata, so the renderer may show a permission count, a recorded flag, or an unavailable entity rather than a previous display name. Message-body logging remains disabled.

The channel selector and channel-ID form both validate the destination, and saving from either refreshes Logging Configuration. It shows the selected category, saved destination, passive logging status, and retention. **Send test log** sends a single operational audit test to the selected destination after checking access. It does not enable passive logging.

Restart with Node.js 24 LTS. Run `npm run build`, stop the old process, start `npm start`, and open a new `/manager`. If using `npm run dev`, restart that process and open a new panel. This stabilization requires no schema migration, runtime grant, command registration, or privileged intent changes.

### Menecer sabitləşdirmə sınaq siyahısı

1. `/manager` açın. **Rolların idarə edilməsi** bölməsində bir sınaq üzvünü və rolu seçin. Hər iki seçimin menyuda və embed-də qaldığını, üzvün ləqəbinin, istifadəçi adının və avatarının göründüyünü yoxlayın. Yeniləmə düyməsini basın və müvəqqəti rollara keçib geri qayıdın.
2. Sınaq üzvünü serverdən çıxardıqdan və ya seçilmiş sınaq rolunu sildikdən sonra paneli yeniləyin. Seçim əlçatan olmayan kimi göstərilməli və əlaqəli rol əməliyyatları aktiv olmamalıdır. Yeni üzv və ya rol seçildikdə panel bərpa olunmalıdır.
3. İcazə siyahısındakı rolu uyğun üzvə verin və geri alın. Üzvün rollarına, rol məlumatına və tarixçəyə baxın. Qorunan və ya botdan yuxarı olan rolla sınaq aparın. İdarəetmə bloklanmalı və səbəbi göstərilməlidir.
4. Hər iki rol bölməsindən **Müvəqqəti rol ver** əməliyyatını açın. Müsbət tam müddəti, vahidi və səbəbi daxil edin. Təsdiqdən əvvəl rol verilməməlidir. Təsdiq düyməsini iki dəfə basın və rolun bir dəfə verildiyini yoxlayın. Sıfır, mənfi və həddən artıq uzun müddətlər qəbul edilməməlidir.
5. Müvəqqəti təyinatı seçin. Üzv, rol, təyin edən, səbəb, başlanğıc, bitmə, qalan vaxt və vəziyyət göstəricilərini yoxlayın. Təyinatı uzadın, qısaldın və ləğv edin. Botu yenidən başladaraq avtomatik bitmə və daimi rolun qorunması sınağını təkrarlayın.
6. **Jurnal ayarları** bölməsində kateqoriya seçin. Kanalı əvvəlcə siyahıdan, sonra ID ilə təyin edin. Panel dərhal kanalı, passiv jurnallaşdırmanın vəziyyətini və saxlanma müddətini göstərməlidir. Kanalı dəyişmək üçün icazəsi olmayan hesabla eyni əməliyyatı sınayın.
7. **Sınaq jurnalı göndər** düyməsini basın. Bir sınaq qeydi çatdırılmalı və passiv jurnalın vəziyyəti dəyişməməlidir. Botun kanal icazəsini götürüb yenidən sınayın. Üzv, rol, moderasiya, mesaj, səs, kanal, server, əmr, sistem və təsdiqləmə jurnallarında xam JSON əvəzinə oxunaqlı məlumatları yoxlayın. Mesaj məzmunu saxlanmamalı və qeyd bildiriş yaratmamalıdır.
8. Moderasiya bölməsində sınaq üzvünü və kanalı seçin. Yeniləmədən sonra seçimlər və aktiv məhdudiyyət vəziyyəti görünməlidir. Xəbərdarlıq, məhdudiyyət, çıxarma, bloklama, blokun açılması, toplu silmə, yavaş rejim, kanalın bağlanması və açılmasını sınaqdan keçirin. Təsdiq, iş nömrəsi və iyerarxiya yoxlamaları əvvəlki kimi işləməlidir.
9. AZ, EN və RU dillərində bütün 13 bölməni, geri qayıtmağı, səhifələməni, köhnə paneli, vaxtı keçmiş təsdiqi və başqa istifadəçinin panelinə müdaxilə cəhdini yoxlayın. `/help`, `/status`, `/language` və əvvəlki rol və moderasiya əmrlərini də sınayın.
