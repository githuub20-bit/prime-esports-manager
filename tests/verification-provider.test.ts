import { describe, expect, it } from "vitest";
import { matchesVerificationRequest } from "../src/verification/provider.js";

const request = {
  guildId: "123456789012345678",
  discordUserId: "123456789012345679",
  state: "fixture",
};
const result = {
  verifiedDiscordUserId: request.discordUserId,
  confirmedNickname: "FixturePlayer",
};

describe("official account proof requirements", () => {
  it("accepts a matching authenticated identity without a game account ID", () => {
    expect(matchesVerificationRequest(request, result)).toBe(true);
  });

  it("rejects a proof forwarded from another initiating Discord user", () => {
    expect(
      matchesVerificationRequest(
        {
          ...request,
          discordUserId: "123456789012345680",
        },
        result,
      ),
    ).toBe(false);
  });

  it.each(["", " SurroundingSpace ", "New\nLine", "a".repeat(33)])(
    "rejects an unusable Discord nickname %j",
    (confirmedNickname) => {
      expect(
        matchesVerificationRequest(request, { ...result, confirmedNickname }),
      ).toBe(false);
    },
  );
});
