# Prime Tanki eSports website integration

## Authenticated investigation

On December 5, 2026, the owner signed in directly on the official eSports site. The signed-in navigation exposed the account's public player page. Both endpoint responses below were read in the same browser session. The report records JSON structure only. [Official eSports site](https://esports.playprimetanki.com/) · [Official web client](https://esports.playprimetanki.com/esports-site.js?v=88)

| Read-only request                  | Observed response                                                                                                                                                                                  | Integration implication                                                                                                                                                                                                          |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/account/esports/me`      | Top-level `nickname: string`. Other top-level fields in this response were `banned`, `banned_until`, `clan`, `clan_tag`, `entries`, `invites`, `next`, `rank`, `server_now`, `staff`, and `teams`. | `nickname` is the authenticated site's in-game nickname field. The IDs visible in nested clan and team records identify those resources. The response exposed neither a verified Discord snowflake nor a stable game account ID. |
| `GET /api/account/esports/profile` | `{ ok: boolean, profile: { birth_date: null, country: string, discord: null } }` for this account at the time of inspection.                                                                       | The official client submits `discord` from the editable profile form alongside country and birth date. It cannot establish Discord account ownership, even when populated.                                                       |

These observations describe the returned payloads for one signed-in account. Optional fields and the internal account-linking record were outside those responses. No account settings were changed.

## First-party linking and the missing handoff

Prime Tanki documents Discord sign-in and account linking in its launcher and main account page. Its privacy policy says it receives a Discord ID when an account is connected and uses the link to grant the Linked role on its own server. This makes the existing first-party link the best candidate for the independent Discord identity check. The account's current link status was not established by the eSports endpoints, and no new link was authorized during this investigation. [Prime Tanki Patch 2.0 notes](https://playprimetanki.com/patch-notes-2-0) · [Prime Tanki privacy policy](https://playprimetanki.com/privacy)

The authenticated responses and public documentation did not establish a supported authorization redirect, callback or code exchange registered for our bot. The missing component is an authenticated handoff that delivers the **official nickname and independently verified Discord user ID together for the same game account and verification session**. The website developer can confirm whether an existing interface already provides this. The two inspected endpoints alone cannot complete the flow securely.

## Minimum proposed contract

These endpoints and field names are a proposal for developer approval.

1. **Start.** The existing bot starts a short-lived session bound to the initiating Discord user and guild. The bot generates opaque state and an S256 PKCE challenge. The player opens `GET https://esports.playprimetanki.com/integrations/discord/authorize` with `client_id`, the exact registered `redirect_uri`, `state`, `code_challenge`, `code_challenge_method=S256` and `response_type=code`.
2. **Authenticate.** The official site reuses its game login and reads the current official nickname. It resolves the independently authenticated Discord snowflake from the existing first-party link or prompts for the official linking flow if needed. The site binds both identities to the authorization code.
3. **Callback.** The site returns the player to the exact registered HTTPS route on the existing bot host, `GET /verification/prime/callback?code=…&state=…`. The route matches the state to its unexpired session. Code and state stay out of application and ingress logs.
4. **Exchange.** The bot calls `POST https://esports.playprimetanki.com/api/integrations/discord/token` over HTTPS with client authentication and `grant_type=authorization_code`, `code`, `redirect_uri`, and `code_verifier`. The provider atomically consumes the code, verifies client and redirect binding and PKCE, and returns `{ nickname: string, discord_user_id: string }`. Codes should expire within two minutes. An opaque game account ID may be added if the developer requires one for recovery, renames or unique linking.
5. **Apply.** The bot compares the returned Discord ID to its original session. An atomic database claim rejects concurrent and replayed callbacks. Once proof is durably recorded, the bot checks current guild membership and role hierarchy, updates the nickname, and assigns Verified. Persist each completed Discord step so a retry resumes a partial result without replaying the provider code. Write a verification audit event without secrets.

The intended deployment uses the current Express server, PostgreSQL database, bot application and Verified role. The authorization and exchange endpoints are the only proposed website additions if the existing official account code can supply both identities.

## Local preparation and test status

- `src/verification/provider.ts` now requires an independently verified Discord ID in the provider result. A game account ID is optional. The local result check rejects a different initiating Discord ID and nicknames that cannot be used safely as Discord nicknames. The check assumes the provider has already authenticated and consumed the proof.
- `tests/verification-provider.test.ts` covers a matching identity, a forwarded or mismatched identity, and unusable nickname values. It uses fixture data.
- Official game login and authenticated nickname retrieval were demonstrated through the website. A trusted bot-side exchange is still required before testing nickname changes, Verified, verified-channel access or the success audit in the test guild. Expired sessions and callback replay require the approved exchange and a real session store to test.
- No passwords, cookies, session tokens or response values are copied into this report or the bot. The existing public verification screen remains disabled for official linking. No role, nickname, live service or website configuration was changed.

## Message for the website developer

> Hi, we're integrating the Prime Tanki eSports Discord verification bot. The signed-in eSports site already provides the official nickname, and the main Prime Tanki account system already supports Discord linking. Is there an approved partner endpoint that can return the official nickname and verified Discord user ID for the same game account? If an endpoint already exists, please share the client registration, callback and exchange requirements. Otherwise, could the official site add a registered HTTPS redirect and a short-lived, single-use authorization code exchange that reuses the existing login and Discord link? We can provide our exact callback URL and use S256 PKCE.

Once the developer confirms the supported mechanism, the owner needs to provide the registered callback origin and designate the test Discord account and guild. Any needed verification-session migration requires approval before applying it to the live database.
