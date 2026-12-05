# Future Web Dashboard Integration

The future Vercel dashboard will use Discord OAuth2 for sign-in and the Render application for moderation operations. v0.10.0 adds no web sign-in, management endpoint or dashboard deployment.

## Shared service boundaries

| Layer                                | Responsibility                                                                                                                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Discord entry points                 | Message event handling in `src/main.ts` and private Manager interactions in `src/automod/panel.ts`                                                                                   |
| Detection and policy                 | `src/automod/detect.ts` and `src/automod/policy.ts` normalize bounded input, detect rule matches, validate policy and rank actions                                                   |
| Application service                  | `src/automod/service.ts` exposes staff operations and privately coordinates automatic incidents                                                                                      |
| Authorization                        | `StaffActor` carries the verified guild and Discord user IDs. The service uses `authorizeStaff` and the shared role-based capability policy and fetches current Discord member state |
| Repositories                         | `src/automod/repository.ts` owns guild-scoped policy revisions, incident claims, escalation windows, history, evidence and aggregate queries                                         |
| Discord action and delivery adapters | Native Discord deletion, reminders and timeouts, existing management cases and the audit and localized notification writers                                                          |

## Future authentication flow

1. The Render backend verifies Discord OAuth2 identity and issues a server-owned session. Bind the session to the configured guild and the verified Discord user ID. Derive `StaffActor` from the session and reject identity or guild IDs supplied as authority in a request body.
2. The authenticated backend constructs the trusted guild adapter and calls the same application service used by Manager. Lyon and Claudiu receive capabilities from their current guild roles and policies.
3. Validate future HTTP inputs using policy models and explicit endpoint request schemas. Apply the same current capability checks to searches, exports, simulator calls and configuration writes. Bind policy revision and explicit confirmation to mode activation.
4. Keep automatic system authorship private to the trusted Gateway and case execution path. Staff sessions never select the bot identity as their actor. Audit records retain human attribution for reviews, delegation and configuration.
5. Keep Vercel outside the database trust boundary. Render retains Discord credentials, the database connection, evidence access checks and case execution.

Before implementing HTTP transport, add tests for verified session binding, capability revocation between requests, private evidence serialization, mutation replay and cross-guild input. Review Discord channel visibility and role hierarchy whenever a new action or staff view is introduced.

# Verification management integration

The future dashboard can use the v0.10.1 verification service for registration searches, statistics, history, nickname changes, restrictions, resets and recovery. Derive the guild and staff actor from the verified Discord session and authorize every operation again. Keep the same explicit confirmation and audit workflow as Manager. Enforce uniqueness in the shared PostgreSQL repository. Display `self_reported` as a Discord-linked registration with a player-reported game nickname, and require a stable account ID for an approved `official_prime_api` provider.
