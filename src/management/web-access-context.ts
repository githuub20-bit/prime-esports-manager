import { AsyncLocalStorage } from "node:async_hooks";
import type { Capability } from "./policy.js";

export const webAccessContext = new AsyncLocalStorage<{
  guildId: string;
  actorId: string;
  decisions: ReadonlyMap<Capability, boolean>;
}>();

export function applicationDecision(
  guildId: string,
  actorId: string,
  capability: Capability,
) {
  const scope = webAccessContext.getStore();
  return scope?.guildId === guildId && scope.actorId === actorId
    ? scope.decisions.get(capability)
    : undefined;
}
