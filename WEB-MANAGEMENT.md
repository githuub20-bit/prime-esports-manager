# Prime Tanki eSports web management

This local implementation reuses the running bot's Discord client, staff rules, PostgreSQL tables, registration service, moderation and role workers, Auto Moderation service, and Announcement Studio publication service. The repository version remains 0.10.1 pending the remaining v0.11.0 scope and release verification.

## P12.3 staff workflows

Staff Members lists guild-scoped staff accounts with paging, account status, independent web and bot access, and localized sign-in and expiry dates. Use Add Staff Member to jump to member search. Selecting an uninvited member opens role selection, access configuration, and invitation review. Default Staff has no management capabilities. Both access switches start off. Existing accounts use the same confirmed update endpoint for suspension, restoration, revocation and other access changes.

The Staff Role editor groups searchable permissions by operational area and shows the actual capabilities supported by the backend. Role display and permission editing use separate views. The member override table uses the same EN/RU/AZ permission vocabulary and explains Allow, Deny, and Inherit. Migration 0009 and the existing protected identity checks govern these workflows.

The account menu contains language, appearance and sign-out controls. The separate local development toolbar identifies simulated data and contains the demo identity selector. The dashboard omits obsolete verification totals and registrations trends and hides metrics unavailable to the signed-in role. Server administrators can see the count of invited and active staff records.

Local QA includes 202 backend tests, seven Edge workflows, two proxy checks and one preview API check. The permission catalog test compares the localized entries with the backend’s assignable capability list. The Edge visual pass covers the existing workspaces, the three invitation steps, demo identities, light theme and a 390 px mobile viewport. The screenshot set is under `web/.next/p123-qa`.

Open scope includes deeper Discord Studio workflows, active punishments, scheduled announcements, editable DM preferences, full Developer Console diagnostics, a complete localization and accessibility pass, and connected production verification.

## P12.2 invite-only authorization

Discord OAuth requests the `identify` scope and confirms membership in the configured guild. A successful Discord login never creates a staff record. Migration `0009_platform_staff.sql` adds guild-scoped application staff and internal roles and reuses the individual policy and OAuth session tables. Existing Discord role policies and historical verification records retain their data. The portal and the bot interaction boundary resolve application access independently of Discord role membership.

Set `MANAGED_GUILD_ID` to the same guild as the existing `DISCORD_TEST_GUILD_ID`. Configure the technical owner in `PLATFORM_OWNER_DISCORD_ID` and Lyon in `MANAGEMENT_OWNER_DISCORD_ID`. These must be distinct Discord snowflakes. Keep the variables on the backend and apply migration 0009 and the restricted grants before enabling these settings. Missing identity configuration denies privileged access. A guild mismatch prevents startup.

The Developer Console is available only to the Platform Developer. `PLATFORM_DEVELOPER_MANAGEMENT=read-only` is the default. `delegated` enables the assignable permissions listed in the comma-separated `PLATFORM_DEVELOPER_CAPABILITIES`. `full` adds server administration after explicit approval. Protected ownership, structural channel and role administration, and configuration capabilities are excluded from delegation through staff roles. The eSports Administrator has server administration. Discord native permissions, visibility and hierarchy checks still apply.

To onboard staff, open Staff policies, search for the guild member and select their account. Save the invitation with a title, status, optional internal role, expiry and administrative note. Web access and bot command access start off and can be enabled independently. Internal Staff Roles supports creating, editing, duplicating and removing unassigned roles. Unassigned Staff starts with zero privileged capabilities. An individual denial overrides an inherited role grant. Individual allows apply only to assignable capabilities. First invitation clears old individual overrides so they cannot silently activate. Suspension, expiry and revocation apply at the next protected action.

The Developer Console reports real process uptime, gateway and database readiness, heartbeat latency where available, and resource reconciliation. Discord remains authoritative. Channel and role reconciliation runs at startup, reconnect and on demand, and gateway events refresh process-local counts. Member details come from permission-filtered Discord searches. Member events require the Guild Members intent and the existing `ENABLE_MEMBER_EVENTS` setting. Message Content is needed only for opt-in message AutoMod. Restrict the bot's native permissions and role hierarchy to the intended operations.

The security view shows up to 100 structured event classifications from the current process in a 24-hour window. It omits request headers, raw authentication payloads and environment values. Each technical endpoint separately checks the developer identity. Persistent runtime logs, database pool and query telemetry, durable full-member synchronization and deployment diagnostics remain open.

Player verification management routes are disabled and their navigation is removed. The running bot no longer mounts the duplicate player-registration or nickname-synchronization workflow. Staff OAuth remains active. Historical records stay in the database. Claudiu’s verification is independent.

The loopback preview uses the same UI and offers eight demo identities. Select the unauthorized or suspended sample account to demonstrate a denied identity switch. Internal roles, invitation changes and access edits use isolated in-memory data. Global search currently covers workspaces, members, channels and Discord roles. The remaining P12.2 scope includes broader search, complete Studio settings and role icons, active punishments, scheduled announcements, editable DM preferences, full localization and accessibility validation, and connected Discord and deployed OAuth smoke tests.

Rollback restores the preceding application and environment together. Migration 0009 is additive and can remain present. Review the earlier version’s Discord-role authorization semantics before restoring access.

### P12.2 phase status

- A–C. Reviewed the existing web, bot and database boundaries. Implemented protected owner bootstrap, invite-only access, shared capability decisions, onboarding, one assignable internal role per account and individual permission overrides. Multiple internal roles, role icons, priority and a fully described permission catalog are still open.
- D–E. Added guild-scoped reconciliation and freshness indicators, workspace search, channel overview and permission controls, text/forum/announcement topic and age settings, and native voice bitrate and user-limit validation. Exhaustive Discord resource settings, large-guild member reconciliation and the full Role Studio editor remain open.
- F–I. Preserved the moderation, AutoMod and announcement workflows, disabled duplicate verification, and added a private diagnostics workspace. Added the new EN/RU/AZ interface copy. Full punishment lifecycle, scheduled publication, complete runtime diagnostics and the comprehensive visual, accessibility and language review remain open.
- J. Local verification covers isolated OAuth, PostgreSQL authorization, existing workflows, and simulated Discord reconciliation. Release approval requires additional connected Discord, OAuth, migration and deployed smoke verification.

### P12.2 local verification

- 201 backend tests across 18 files, seven Edge browser workflows, two proxy checks and one preview API check passed. The backend tests cover the actual management router with isolated OAuth and PostgreSQL fixtures, cross-guild denial, owner and developer isolation, explicit invitation, role assignment and deletion protection, independent web and bot access, revocation, expiry, and simulated reconciliation.
- Both builds and type checks, ESLint, Prettier, Drizzle migration validation, and `git diff --check` passed. The cached npm audit reported zero vulnerabilities for each package.
- The refreshed preview was verified in Edge on port 3128, including voice settings, permission inspection, and the Developer Console identity switch. Live Discord, deployed OAuth, and production migration and smoke tests remain pending.

### P12.2 changed files

- Bootstrap and data: `.env.example`, `drizzle/grant-prime-bot.sql`, `drizzle/0009_platform_staff.sql`, `drizzle/meta/0009_snapshot.json`, `drizzle/meta/_journal.json`, `src/db/web-auth.ts`.
- Runtime and authorization: `src/main.ts`, `src/discord/router.ts`, `src/management/platform-access.ts`, `src/management/platform-sync.ts`, `src/management/web-access-context.ts`, `src/management/web-auth.ts`, `src/management/web.ts`, `src/management/web-channels.ts`, `src/management/discord.ts`, `src/management/service.ts`, `src/panel/service.ts`, `src/automod/service.ts`.
- App and preview: `web/app/page.tsx`, `web/app/entity-picker.tsx`, `web/app/management-panels.tsx`, `web/app/messages.ts`, `web/app/staff-account.tsx`, `web/app/staff-roles.tsx`, `web/app/styles.css`, `web/preview/fixtures.mjs`.
- Verification and documentation: `tests/web-auth.test.ts`, `tests/platform-sync.test.ts`, `web/tests/dashboard.browser.ts`, `web/tests/preview-smoke.mjs`, `WEB-MANAGEMENT.md`.

## P12 Control Center

- Grouped workspace navigation, a collapsible sidebar, responsive light and dark palettes, and a keyboard command palette are available across the existing dashboard. Press `Ctrl+K` or `Command+K` to search the workspaces available to the signed-in identity.
- Channel Studio displays categories and their channels and stages reordering or category movement in its editor. Supported actions include creation, cloning, deletion, topic and slowmode editing on text channels, role and member overwrites, effective permission inspection, and explicit category synchronization. Dragging prepares a change. The editor requires confirmation and a reason before saving. Its revision check rejects conflicting changes seen between loading the editor and submitting.
- Role Studio displays the hierarchy and supports creation, metadata editing, cloning, deletion, position changes and a bounded permission editor. Existing permanent member-role assignments and temporary role workflows remain available to authorized identities. Managed roles, protected roles, staff-policy roles and roles with sensitive permissions are excluded from Studio edits. Discord native permissions and role hierarchy still apply.
- The permission center lets the configured owner edit existing role policies and add individual allow, deny or inherit decisions. Explicit member decisions override inherited dashboard access for eligible capabilities. The backend reads them on each authenticated request, so changes take effect with the next request. These individual policies apply to dashboard calls. Discord commands use their established policy path. Policy changes write audit events.
- `MANAGEMENT_OWNER_DISCORD_ID` is the backend-only, trusted Discord user ID for Lyon. When it is empty, owner-exclusive operations are unavailable. Discord Administrator and Discord ownership alone confer no owner-exclusive dashboard authority. Native Discord ownership is additionally required for channel ordering, moves, cloning and synchronization, visibility overwrites, and role reordering. Temporary-role moderation remains delegated through its separate capabilities.
- The loopback demo offers owner, moderator and commentator identities through its header selector. Switching identities keeps the demo dataset and applies the selected identity's access on the next request. The selector and its API exist only in the isolated preview.

P12 follow-up scope includes global entity and content search beyond the workspace palette, Discord role icons, broader role and channel permission coverage, forum-specific settings, connected Discord synchronization tests, editable notification/DM preferences, and a complete localization and accessibility audit. Official website verification remains with Claudiu’s service.

P12 local verification passed 196 backend tests, six Edge browser workflows, two proxy smoke tests, and one preview API smoke test. The new authorization tests call the production management router with isolated OAuth and PostgreSQL fixtures. They cover missing and mismatched owner configuration, an authenticated Discord administrator, direct requests without the proxy secret, denied managed-role deletion, and changes to individual grants on an existing session. Migration 0008 was applied only to local test databases.

## Local setup

### Demo preview

From the repository root, install the dashboard dependencies once. In Windows PowerShell, run the npm CLI through isolated Node 24. The global Windows npm wrapper can otherwise select its adjacent Node 20 binary when invoking a nested npm command.

```powershell
$primeNpmCli = Join-Path (Split-Path (Get-Command npm.cmd).Source) 'node_modules/npm/bin/npm-cli.js'
npm.cmd exec --yes --package=node@24 -- node $primeNpmCli ci --prefix web
```

Start the demo with `npm.cmd exec --yes --package=node@24 -- node web/preview/server.mjs` and open [the local demo](http://127.0.0.1:3128/). Ports 3128 and 3129 must be free. The launcher builds the frontend if needed. Add `--rebuild` after the script path to refresh an existing build.

The demo gateway serves the dashboard on loopback and handles management requests in memory. The separate Next.js child binds to loopback and has its backend origin and proxy secret cleared. The production proxy and authentication router have no preview switch. Demo changes reset on restart. The page header identifies the demo dataset.

### Connected development

1. Run `npm.cmd exec --yes --package=node@24 -- node $primeNpmCli ci` at the repository root and repeat with `ci --prefix web` for the dashboard.
2. Use an isolated Discord application, guild, and PostgreSQL database. Configure the bot with the root `.env.example`. Set the backend port to 3001. Apply the existing migrations to the isolated database only, using the existing database setup instructions.
3. Generate a proxy secret with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Set `MANAGEMENT_PROXY_SECRET` to that value in the root `.env` and in `web/.env.local`. Set the backend's `MANAGEMENT_WEB_ORIGIN` to `http://127.0.0.1:3000` and its `MANAGEMENT_DISCORD_CLIENT_SECRET` to the isolated Discord application's OAuth client secret. Set `MANAGEMENT_BACKEND_ORIGIN=http://127.0.0.1:3001` in the frontend environment.
4. Add `http://127.0.0.1:3000/api/v1/management/auth/callback` in the isolated Discord application's OAuth2 redirect settings. Keep the registration redirect configured separately if you test registration. The dashboard requests the `identify` scope.
5. In separate terminals, run `npm.cmd exec --yes --package=node@24 -- node node_modules/tsx/dist/cli.mjs src/main.ts` and `npm.cmd exec --yes --package=node@24 -- node web/node_modules/next/dist/bin/next dev web --webpack --hostname 127.0.0.1 --port 3000`. Open [the connected dashboard](http://127.0.0.1:3000/). Login requires the configured guild and an active, explicitly invited staff account with web access, or a configured protected identity.

## Vercel and Render preparation

- Use `web` as the Vercel project root, the Next.js preset, Node 24.x, `npm ci` as the install command, and `npm run build` as the build command. Set the server-only `MANAGEMENT_BACKEND_ORIGIN` to the exact Render HTTPS origin and set `MANAGEMENT_PROXY_SECRET`. [Vercel build settings](https://vercel.com/docs/builds/configure-a-build)
- Keep the Render service rooted at the repository root. Use Node 24.17 or newer in the 24.x series, `npm ci && npm run build` to build, and `npm start` to start. Set `HOST=0.0.0.0` and use Render's `PORT`. Set `MANAGEMENT_WEB_ORIGIN` to the exact canonical dashboard HTTPS origin, `MANAGEMENT_PROXY_SECRET` to the matching high-entropy secret, and `MANAGEMENT_DISCORD_CLIENT_SECRET` to the Discord OAuth client secret. [Render web services](https://render.com/docs/web-services)
- Register `https://<dashboard-host>/api/v1/management/auth/callback` in Discord. Use the canonical hostname for login. A second environment needs its own backend origin configuration and isolated bot and database.
- Back up the `prime_manager` schema and data before changing the database. Use the Supabase backup flow or a custom-format PostgreSQL dump with `pg_dump --schema=prime_manager --format=custom --file=prime-manager-before-web.dump`. Provide the connection through a protected PostgreSQL service or credential file. Validate the backup by restoring into an isolated database first.
- Apply migrations through `0009_platform_staff.sql` with the schema owner using `npm run db:migrate`. Set `DATABASE_URL` to the selected database for that invocation. As owner, apply [the runtime grants script](./drizzle/grant-prime-bot.sql). Migration 0007 adds the indexed session store, 0008 adds guild-scoped individual access decisions, and 0009 adds staff accounts and internal roles. Render uses the restricted `prime_bot` connection. Configure the three required protected identity variables on the backend.
- For rollback, disable the management router by emptying `MANAGEMENT_WEB_ORIGIN` on Render and restore the preceding app releases. The additive OAuth table can stay in place. Apply database restoration only when needed, after checking the loss of changes since the backup. Reverting the applications leaves Discord actions and audit history in place.

## Security review

- The same-origin Next.js route handler forwards requests to the configured Render origin with a server-only proxy secret. Express rejects direct calls without that secret. Browser sessions use host-only, HttpOnly, SameSite Lax cookies and Secure in HTTPS environments. The OAuth callback binds one-use state to a browser cookie and uses PKCE. The application discards Discord OAuth tokens after identity lookup.
- Opaque session identifiers and OAuth state are hashed before storage. PostgreSQL persists challenges and sessions across backend restarts. Challenge consumption is atomic and checks browser binding and expiry. Sessions expire after eight hours and logout deletes the current record. Storage prunes expired rows of the same kind on insert and serializes inserts with advisory locks to enforce capacity. Rate-limit counters are process-local. The local HTTP loopback configuration is the development exception to Secure cookies.
- Each protected request verifies current guild membership and evaluates the shared role policies. Mutations require the configured Origin and a session CSRF token. Existing services recheck capability and Discord authority before Discord actions. Web transport derives guild and actor from the session.
- The API uses scoped queries, bounded inputs, capped pages, and allowlisted announcement destinations. A shared operation key and the existing publication and operation stores guard against duplicate execution. Audit rows written through the implemented mutation paths carry a web correlation ID. Legacy rows without reliable source attribution display an unavailable source. Audit responses omit reasons, raw state, and incident evidence.
- The announcement preview renders supported Markdown through React. The studio accepts bounded validated image payloads. Channel overwrite edits are limited to specific text and voice permissions, with capability, member and role hierarchy, and native Discord checks. Deployed OAuth and production-boundary smoke tests remain pending.

## Feature completion matrix

| Area                      | Implemented locally                                                                                                                                                     | Remaining                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1. Announcements          | Rich embed inputs, preview, fields, link buttons, image inputs and uploads, three panel starters, custom templates, device drafts, history, edit, delete and duplicate. | Full Discord Markdown/preview parity and connected publication tests.                |
| 2. Auto Moderation        | Visual policy sections, searchable dictionary, revisioned saves, mode changes, simulation, incident inspection, evidence permission and false-positive review.          | Exercise every policy section, retention and incident workflow end to end.           |
| 3. Players and moderation | Discord and nickname search, paginated profile history, case detail, current timeout, selectors, confirmation, shared operations and DM delivery.                       | Broader active-punishment view and connected delivery checks.                        |
| 4. Roles                  | Hierarchy list, role policy editing, assignments and temporary role history, countdowns, extension, shortening and cancellation.                                        | Browser coverage for temporary-role changes and isolated end-to-end expiry checks.   |
| 5. Registration           | Identity-source labels, player and nickname history, registration settings, entrance copy, destination selectors, preview and publication controls.                     | Official Verified-role behavior and provider contract remain unconfirmed.            |
| 6. Channels               | Search, details, categories, channel creation, edits, deletion, owner ordering, slowmode and constrained overwrite edits.                                               | Verify category moves and connected permission scenarios.                            |
| 7. Staff and audit        | Directory, roles, effective capability inspection, staff policy and activity, audit detail and bounded CSV exports.                                                     | Browser coverage for policy edits, export and confidential audit visibility.         |
| 8. Overview and settings  | Permission-aware quick links, activity timeline, real metrics and trends, health indicators, logging and announcement configuration.                                    | Editable DM preferences and a complete application/health settings view.             |
| 9. Interface              | Responsive navigation, dark/light themes, tables, forms, loading states, retries and confirmations.                                                                     | Consistent toast feedback and a full page-by-page accessibility and visual pass.     |
| 10. EN/RU/AZ              | Three language catalogs and browser-tested switching.                                                                                                                   | Exhaustive coverage of raw status codes, native input validation and help.           |
| 11. Security              | OAuth and PKCE, PostgreSQL sessions, CSRF, logout, current role checks, bounded same-origin proxy and independent demo gateway.                                         | Deployed OAuth, production-like cross-module authorization and security smoke tests. |
| 12. Verification          | Backend integration suite, browser fixture workflows, proxy and demo smoke tests, type checks and builds.                                                               | Full browser and connected integration coverage specified by the continuation brief. |

## Local verification

- Run the backend checks with `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`, and `npm test -- --maxWorkers=1`. The database tests apply the existing migrations to isolated PGlite instances.
- Run `npm run build --prefix web` and `npm run test:proxy --prefix web`. The proxy test launches the built Next.js app against a local upstream fixture. It checks cookie and redirect forwarding, CSRF header transport, the request body size limit, and selected localization messages.
- The frontend uses Webpack for development and builds. The local Turbopack build failed while loading the Tailwind PostCSS dependency.
- The 190 backend tests include isolated migration and restricted-runtime coverage for session storage. The Edge suite exercises signed-out state, EN/RU/AZ, both themes, mobile and tablet navigation, player history pagination, moderation confirmation, role assignment, Auto Moderation policy editing, embed publishing, registration changes, staff policy confirmation, channel edits and error recovery. Operations in that suite use fixtures.
- Two proxy tests and one demo API test cover cookies, redirects, CSRF header forwarding, body limits, demonstration data, mutation headers and resetting in-memory state. A separate Edge run navigated all 12 demo pages and confirmed the directly addressed Next.js management API returned 503 without a configured backend.
- Both builds and type checks, ESLint, Prettier, Drizzle migration metadata validation and `git diff --check` passed. A file-scoped credential-pattern scan matched only test database URLs in `tests/config.test.ts`. A dedicated secret scanner was unavailable.

## Changed files

- Project and deployment documentation. `.env.example`, `.gitignore`, `README.md`, `WEB-MANAGEMENT.md`, `eslint.config.mjs`.
- Database configuration, grants and migration 0007. `drizzle.config.ts`, `drizzle/grant-prime-bot.sql`, `drizzle/0007_web_dashboard_auth.sql`, `drizzle/meta/0007_snapshot.json`, `drizzle/meta/_journal.json`, `src/db/web-auth.ts`.
- Shared backend. `src/main.ts`, `src/announcements/draft.ts`, `src/announcements/service.ts`, `src/automod/repository.ts`, `src/management/audit-context.ts`, `src/management/policy.ts`, `src/management/service.ts`, `src/management/store.ts`, `src/management/web-auth-store.ts`, `src/management/web-auth.ts`, `src/management/web-channels.ts`, `src/management/web.ts`, `src/verification/discord-oauth.ts`, `src/verification/entrance.ts`, `src/verification/registration-store.ts`, `src/verification/registration.ts`.
- Dashboard configuration. `web/.env.example`, `web/AGENTS.md`, `web/next.config.ts`, `web/package.json`, `web/package-lock.json`, `web/postcss.config.mjs`, `web/tsconfig.json`, `web/playwright.config.ts`.
- Dashboard and proxy. `web/app/api/v1/management/[...path]/route.ts`, `web/app/announcement-studio.tsx`, `web/app/automod-editor.tsx`, `web/app/entity-picker.tsx`, `web/app/layout.tsx`, `web/app/management-client.ts`, `web/app/management-panels.tsx`, `web/app/messages.ts`, `web/app/page.tsx`, `web/app/styles.css`, `web/components/ui/button.tsx`.
- Preview and tests. `web/preview/fixtures.mjs`, `web/preview/server.mjs`, `tests/registration.test.ts`, `tests/web-auth-store.test.ts`, `tests/web-auth.test.ts`, `web/tests/dashboard.browser.ts`, `web/tests/preview-smoke.mjs`, `web/tests/proxy-smoke.mjs`.

## Manual production smoke tests

Run only after release approval. Use explicitly designated test accounts, records, roles and channels for any mutation.

1. Confirm an authorized staff account can sign in through the canonical dashboard hostname and that a guild member without staff access is denied.
2. Remove a test account's delegated capability and verify that the next protected request reflects the change. Verify logout and rejection of cross-origin mutations.
3. Compare overview totals, player lookups, and visible channels with known records. Check that Discord and web language changes agree after signing back in.
4. Run one approved low-impact operation for each enabled module. Confirm that the linked Discord or database result matches its audit event and a repeated submission does not duplicate it.
5. Check that unauthorized staff cannot read confidential channel data or moderation evidence. Check that the dashboard continues to show self-reported nicknames as player-reported.
6. Check recovery after a Render restart. Verify the bot's existing commands, moderation and scheduled role expiry remain available.
