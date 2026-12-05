import { expect, it, vi } from "vitest";
import {
  actionNoticeMs,
  errorNoticeMs,
  expireReply,
} from "../src/discord/cleanup.js";
import { discordOAuthLifetimeMs } from "../src/verification/discord-oauth.js";

it("cleans only the supplied responses at their own deadlines and tolerates Discord failures", async () => {
  vi.useFakeTimers();
  try {
    const action = vi.fn().mockRejectedValue(new Error("Already deleted"));
    const error = vi.fn().mockResolvedValue(undefined);
    const authorization = vi.fn().mockResolvedValue(undefined);
    expireReply(action, actionNoticeMs);
    expireReply(error, errorNoticeMs);
    expireReply(authorization, discordOAuthLifetimeMs);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(action).toHaveBeenCalledOnce();
    expect(error).not.toHaveBeenCalled();
    expect(authorization).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(error).toHaveBeenCalledOnce();
    expect(authorization).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(270_000);
    expect(authorization).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
