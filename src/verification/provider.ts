export interface AccountLinkRequest {
  readonly guildId: string;
  readonly discordUserId: string;
  /** Single-use opaque state bound to both IDs and an expiring server-side record. */
  readonly state: string;
}

export interface VerifiedAccountLink {
  /** Obtained independently by the provider through Discord authentication. */
  readonly verifiedDiscordUserId: string;
  readonly confirmedNickname: string;
  readonly officialAccountId?: string;
}

/** Call only after a provider has authenticated and consumed the result. */
export function matchesVerificationRequest(
  request: AccountLinkRequest,
  result: VerifiedAccountLink,
): boolean {
  const nickname = result.confirmedNickname;
  return (
    /^[1-9][0-9]{16,19}$/.test(request.discordUserId) &&
    result.verifiedDiscordUserId === request.discordUserId &&
    nickname.length > 0 &&
    nickname.length <= 32 &&
    nickname.trim() === nickname &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(nickname)
  );
}

/** Implement only against an owner-approved, authenticated official provider contract. */
export interface OfficialAccountLinkProvider {
  /** Returns a provider-hosted URL. The consumer must validate its HTTPS origin. */
  begin(request: AccountLinkRequest): Promise<{ authorizationUrl: URL }>;

  /** Consumes an authenticated, unexpired provider result once, bound to the original request. */
  consumeVerifiedLink(
    request: AccountLinkRequest,
    opaqueResult: string,
  ): Promise<VerifiedAccountLink | null>;
}
