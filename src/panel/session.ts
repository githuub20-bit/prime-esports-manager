import type { PanelMutation } from "./actions.js";
import { randomBytes } from "node:crypto";
import type { AnnouncementSession } from "../announcements/panel.js";

export const sessionPrefix = "prime-panel:";
export const panelViews = [
  "overview",
  "members",
  "role",
  "temporary",
  "moderate",
  "staff",
  "cases",
  "audit",
  "logging",
  "entrance",
  "server",
  "language",
  "status",
  "announcements",
  "automod",
  "verification",
] as const;
export type PanelView = (typeof panelViews)[number];
export interface MutationInput {
  target?: string;
  roleId?: string;
  reason: string;
  duration?: string;
  assignmentId?: string;
  amount?: string;
}
export type PendingAction = {
  kind: string;
  expires: number;
  target?: string;
  role?: string;
  assignment?: string;
  revision: number;
  review?: { action: PanelMutation; input: MutationInput };
};
export interface PanelSession {
  announcement?: AnnouncementSession;
  id: string;
  guildId: string;
  owner: string;
  expires: number;
  view: PanelView;
  previous: PanelView;
  drafts: Map<string, PendingAction>;
  target?: string;
  role?: string;
  moderationChannel?: string;
  assignment?: string;
  operation?: string;
  roleHistory?: boolean;
  page: number;
  setting?: string;
  category?: string;
  revision: number;
  busy: boolean;
}
export function createSessions(now: () => number = Date.now) {
  const sessions = new Map<string, PanelSession>();
  const id = () => randomBytes(10).toString("base64url");
  return {
    open(guildId: string, owner: string) {
      for (const [key, entry] of sessions)
        if (
          entry.expires <= now() ||
          (entry.guildId === guildId && entry.owner === owner)
        )
          sessions.delete(key);
      while (sessions.size >= 500) {
        const oldest = sessions.keys().next().value;
        if (oldest) sessions.delete(oldest);
      }
      const session: PanelSession = {
        id: id(),
        guildId,
        owner,
        expires: now() + 10 * 60_000,
        view: "overview",
        previous: "overview",
        drafts: new Map(),
        page: 0,
        revision: 0,
        busy: false,
      };
      sessions.set(session.id, session);
      return session;
    },
    get(key: string, guildId: string | null, owner: string) {
      const entry = sessions.get(key);
      if (entry && entry.expires <= now()) sessions.delete(key);
      return entry &&
        entry.expires > now() &&
        entry.guildId === guildId &&
        entry.owner === owner
        ? entry
        : undefined;
    },
    close(session: PanelSession) {
      sessions.delete(session.id);
    },
    draft(
      session: PanelSession,
      kind: string,
      target?: string,
      role?: string,
      review?: PendingAction["review"],
    ) {
      for (const [key, draft] of session.drafts)
        if (draft.expires <= now() || draft.kind === kind)
          session.drafts.delete(key);
      const key = id();
      session.drafts.set(key, {
        kind,
        revision: session.revision,
        ...(session.assignment ? { assignment: session.assignment } : {}),
        ...(review ? { review } : {}),
        expires: Math.min(session.expires, now() + 120_000),
        ...(target ? { target } : {}),
        ...(role ? { role } : {}),
      });
      return key;
    },
    consume(session: PanelSession, key: string) {
      const draft = session.drafts.get(key);
      session.drafts.delete(key);
      return draft && draft.expires > now() ? draft : undefined;
    },
  };
}

export function customId(
  session: PanelSession,
  action: string,
  token?: string,
) {
  return (
    sessionPrefix +
    session.id +
    ":" +
    action +
    ":" +
    (token ?? session.revision)
  );
}
