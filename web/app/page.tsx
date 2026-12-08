"use client";

import { MotionConfig, motion } from "framer-motion";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "../components/ui/button";
import {
  label,
  languages,
  translate,
  type Language,
  type Message,
} from "./messages";

import { api, request, failure } from "./management-client";
import {
  ChannelPanel,
  Countdown,
  EventDetails,
  RegistrationHistory,
  RolePolicy,
  StaffDirectory,
  ServerSettings,
  VerificationSetup,
} from "./management-panels";
import { EntityPicker } from "./entity-picker";
import { AutoModerationEditor } from "./automod-editor";
import { AnnouncementStudio } from "./announcement-studio";
import { RoleStudio, type StudioRole } from "./role-studio";
import { StaffAccount } from "./staff-account";
import { StaffRoles } from "./staff-roles";
type Session = {
  user: { displayName: string; id: string; avatar?: string; username?: string };
  identity?: "developer" | "administrator" | "staff";
  title?: string;
  guild: string;
  guildId?: string;
  grants: string[];
  manageChannels: boolean;
  writeChannels?: boolean;
  portalOwner?: boolean;
  demoIdentity?:
    | "owner"
    | "moderator"
    | "commentator"
    | "developer"
    | "official"
    | "staff"
    | "guest"
    | "suspended";
  language: Language;
  csrf: string;
};
type Row = Record<string, string | number | null>;
type Data = { items?: Row[]; more?: boolean } & Record<string, unknown>;
const modules = {
  overview: { caps: [], columns: [], symbol: "◫" },
  developer: { caps: [], columns: [], symbol: "◇" },
  staffRoles: { caps: [], columns: [], symbol: "▧" },
  players: {
    caps: ["roles.read", "verification.search", "moderation.read"],
    columns: ["displayName", "username", "nickname", "joinedAt"],
    symbol: "◎",
    search: "playerSearch",
  },
  cases: {
    caps: ["moderation.read", "moderation.member", "moderation.channel"],
    columns: ["number", "action", "targetId", "actorId", "status", "date"],
    symbol: "◇",
    search: "caseSearch",
  },
  automod: { caps: ["automod.view"], columns: [], symbol: "◈" },
  roles: {
    caps: ["roles.read", "roles.write"],
    columns: ["name", "position", "color", "id"],
    symbol: "▱",
    search: "search",
  },
  temporary: {
    caps: ["temporary.read", "temporary.write"],
    columns: ["id", "targetId", "roleId", "actorId", "status", "date"],
    symbol: "◷",
  },
  announcements: {
    caps: [
      "announcement.history",
      "announcement.publish",
      "announcement.embed",
      "announcement.edit",
      "announcement.delete",
      "announcement.templates",
    ],
    columns: ["name", "actorId", "status", "date"],
    symbol: "↗",
  },
  registrations: {
    caps: [
      "verification.view",
      "verification.search",
      "verification.nickname",
      "verification.recover",
      "verification.restrict",
      "verification.reset",
      "verification.history",
      "configure",
    ],
    columns: ["name", "id", "status", "source"],
    symbol: "⊞",
    search: "registrationSearch",
  },
  channels: {
    caps: ["channels.read", "channels.manage"],
    columns: ["name", "position", "id"],
    symbol: "#",
    search: "search",
  },
  audit: {
    caps: ["audit.read"],
    columns: ["action", "actorId", "targetId", "status", "date", "source"],
    symbol: "≡",
    search: "search",
  },
  settings: {
    caps: ["configure", "announcement.settings"],
    columns: [],
    symbol: "⚙",
  },
  staff: {
    caps: ["configure"],
    columns: ["id", "action", "status"],
    symbol: "✦",
  },
} as const satisfies Record<
  string,
  {
    caps: readonly string[];
    columns: readonly string[];
    symbol: string;
    search?: Message;
  }
>;
type Module = keyof typeof modules;
const navigatorGroups = [
  {
    label: "commandGroup",
    entries: ["overview"],
  },
  {
    label: "serverGroup",
    entries: ["players", "channels", "roles"],
  },
  {
    label: "communityGroup",
    entries: ["cases", "automod", "temporary", "announcements"],
  },
  {
    label: "adminGroup",
    entries: ["staff", "staffRoles", "audit"],
  },
  { label: "settingsGroup", entries: ["settings"] },
  { label: "developer", entries: ["developer"] },
] as const;
function CommandPalette({
  language,
  query,
  change,
  close,
  modules: entries,
  scope,
  choose,
}: {
  language: Language;
  query: string;
  change: (query: string) => void;
  close: () => void;
  modules: Module[];
  scope: string;
  choose: (module: Module, row?: Row) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const t = (key: Message) => translate(language, key);
  const [matches, setMatches] = useState<{ module: Module; row: Row }[]>([]);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2 || term.length > 80) return;
    const controller = new AbortController();
    const delay = window.setTimeout(async () => {
      const results = await Promise.allSettled(
        scope
          .split(",")
          .filter(Boolean)
          .map(async (key) => {
            const module = key as Module;
            const result = await request<Data>(
              module + "?" + new URLSearchParams({ q: term }),
              controller.signal,
            );
            return (result.items ?? [])
              .slice(0, 4)
              .map((row) => ({ module, row }));
          }),
      );
      if (!controller.signal.aborted)
        setMatches(
          results.flatMap((result) =>
            result.status === "fulfilled" ? result.value : [],
          ),
        );
    }, 220);
    return () => {
      window.clearTimeout(delay);
      controller.abort();
    };
  }, [query, scope]);
  return (
    <dialog
      ref={ref}
      className="command-palette"
      aria-label={t("commandSearch")}
      onClose={close}
    >
      <div className="heading">
        <input
          autoFocus
          type="search"
          value={query}
          onChange={(event) => {
            setMatches([]);
            change(event.target.value);
          }}
          placeholder={t("commandSearch")}
          aria-label={t("commandSearch")}
          onKeyDown={(event) => {
            if (event.key === "Enter" && entries[0]) choose(entries[0]);
            else if (event.key === "Enter" && matches[0])
              choose(matches[0].module, matches[0].row);
          }}
        />
        <Button onClick={close}>{t("close")}</Button>
      </div>
      <div className="command-list">
        {entries.map((module) => (
          <Button key={module} onClick={() => choose(module)}>
            <span aria-hidden="true">{modules[module].symbol}</span>
            {t(module)}
          </Button>
        ))}
        {matches.map(({ module, row }) => (
          <Button key={module + row.id} onClick={() => choose(module, row)}>
            <span aria-hidden="true">{modules[module].symbol}</span>
            {row.displayName ?? row.name}
            <small>{t(module)}</small>
          </Button>
        ))}
        {!entries.length && !matches.length && <p>{t("empty")}</p>}
      </div>
    </dialog>
  );
}
const reads: Partial<Record<Module, string>> = {
  cases: "moderation.read",
  roles: "roles.read",
  temporary: "temporary.read",
  announcements: "announcement.history",
  channels: "channels.read",
};
const operations = {
  "moderation.member": ["warn", "timeout", "untimeout", "kick", "ban", "unban"],
  "moderation.channel": ["purge", "slowmode", "lock", "unlock"],
  "roles.write": ["add", "remove"],
  "temporary.write": ["temp", "extend", "shorten", "cancel"],
} as const;
const actionGroups = {
  cases: ["moderation.member", "moderation.channel"],
  roles: ["roles.write"],
  temporary: ["temporary.write"],
} as const;

type Draft = {
  id: string;
  action: string;
  reason: string;
  target?: string;
  roleId?: string;
  assignmentId?: string;
  amount?: string;
  duration?: string;
};

function OperationForm({
  actions,
  session,
  language,
  refresh,
}: {
  actions: readonly string[];
  session: Session;
  language: Language;
  refresh: () => void;
}) {
  const t = (key: Message) => translate(language, key);
  const actionName = (value: string) =>
    label(language, value === "cancel" ? "cancelAssignment" : value);
  const [action, setAction] = useState(actions[0]);
  const [preview, setPreview] = useState<Draft>();
  const [pending, setPending] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const assignment = ["extend", "shorten", "cancel"].includes(action);
  const role = ["add", "remove", "temp"].includes(action);
  const timed = ["timeout", "slowmode", "temp", "extend", "shorten"].includes(
    action,
  );
  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? "").trim();
    const duration = value("duration");
    setNotice("");
    setPreview({
      id: crypto.randomUUID(),
      action,
      reason: value("reason"),
      ...(assignment
        ? { assignmentId: value("assignmentId") }
        : { target: value("target") }),
      ...(role ? { roleId: value("roleId") } : {}),
      ...(timed
        ? {
            duration:
              action === "slowmode" && duration === "0"
                ? duration
                : duration + value("unit"),
          }
        : {}),
      ...(action === "purge" ? { amount: value("amount") } : {}),
    });
  }
  useEffect(() => {
    if (!preview) return;
    const dialog =
      document.querySelector<HTMLDialogElement>("#operation-preview");
    dialog?.showModal();
    return () => dialog?.close();
  }, [preview]);
  async function confirm() {
    if (!preview || busy) return;
    setBusy(true);
    setNotice("");
    try {
      let operationId = pending;
      if (!operationId) {
        const result = await request<{ id: string; status: string }>(
          "operations",
          undefined,
          session.csrf,
          preview,
        );
        if (result.status === "pending") {
          operationId = result.id;
          setPending(operationId);
        } else if (result.status !== "successful")
          throw new Error("unavailable");
      }
      if (operationId) {
        const confirmed = await request<{ status: string }>(
          "operations/confirm",
          undefined,
          session.csrf,
          { id: operationId },
        );
        if (confirmed.status !== "successful") throw new Error("unavailable");
      }
      setFailed(false);
      setNotice(t("completed"));
      setPreview(undefined);
      setPending(undefined);
      refresh();
    } catch (error) {
      setFailed(true);
      setNotice(failure(language, (error as Error).message));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="surface action-form">
      <h2>{t("operation")}</h2>
      <form onSubmit={review}>
        <label>
          {t("action")}
          <select
            onChange={(event) => setAction(event.target.value)}
            value={action}
          >
            {actions.map((name) => (
              <option key={name} value={name}>
                {actionName(name)}
              </option>
            ))}
          </select>
        </label>
        {assignment ? (
          <label>
            {t("assignmentId")}
            <input
              name="assignmentId"
              required
              pattern={"[a-fA-F0-9\\-]{36}"}
            />
          </label>
        ) : (
          <EntityPicker
            key={action}
            kind={
              ["purge", "slowmode", "lock", "unlock"].includes(action)
                ? "channel"
                : "member"
            }
            name="target"
            title={t("targetId")}
            language={language}
          />
        )}
        {role && (
          <EntityPicker
            kind="role"
            name="roleId"
            title={t("roleId")}
            language={language}
          />
        )}
        {timed && (
          <>
            <label>
              {t("duration")}
              <input
                name="duration"
                required
                type="number"
                min={action === "slowmode" ? 0 : 1}
                max="9999999"
              />
            </label>
            <label>
              {t("unit")}
              <select
                name="unit"
                defaultValue={action === "slowmode" ? "s" : "m"}
              >
                {(["s", "m", "h", "d", "w"] as const).map((unit) => (
                  <option key={unit} value={unit}>
                    {t(unit)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {action === "purge" && (
          <label>
            {t("amount")}
            <input name="amount" required type="number" min="2" max="100" />
          </label>
        )}
        <label>
          {t("reason")}
          <input name="reason" required minLength={5} maxLength={400} />
        </label>
        <Button variant="primary">{t("review")}</Button>
      </form>
      {notice && !preview && <p role={failed ? "alert" : "status"}>{notice}</p>}
      {preview && (
        <dialog
          id="operation-preview"
          onCancel={(event) => {
            event.preventDefault();
            if (!busy) {
              setPreview(undefined);
              setPending(undefined);
            }
          }}
        >
          <h2>{actionName(preview.action)}</h2>
          <dl>
            {(
              [
                "target",
                "assignmentId",
                "roleId",
                "duration",
                "amount",
                "reason",
              ] as const
            ).map(
              (key) =>
                preview[key] && (
                  <div key={key}>
                    <dt>{t(key === "target" ? "targetId" : key)}</dt>
                    <dd>{preview[key]}</dd>
                  </div>
                ),
            )}
          </dl>
          {notice && <p role="alert">{notice}</p>}
          <div className="toolbar">
            <Button
              disabled={busy}
              onClick={() => {
                setPreview(undefined);
                setPending(undefined);
              }}
            >
              {t("cancel")}
            </Button>
            <Button variant="primary" disabled={busy} onClick={confirm}>
              {t(busy ? "loading" : "confirm")}
            </Button>
          </div>
        </dialog>
      )}
    </section>
  );
}

const registrationActions = [
  "nickname",
  "recover",
  "restrict",
  "reset",
] as const;

function PlayerProfile({
  id,
  language,
  close,
}: {
  id: string;
  language: Language;
  close: () => void;
}) {
  type Profile = {
    displayName: string;
    username: string;
    avatar: string;
    timeoutUntil: string | null;
    roles: { id: string; name: string }[] | null;
    registration: { name: string; status: string; source: string } | null;
    cases: Row[] | null;
    temporary: Row[] | null;
    audit: Row[] | null;
    registrations: Row[] | null;
    historyMore?: boolean;
  };
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState("");
  const [historyPage, setHistoryPage] = useState(0);
  const [loadedPage, setLoadedPage] = useState<number>();
  const [historyRetry, setHistoryRetry] = useState(0);
  const t = (key: Message) => translate(language, key);
  useEffect(() => {
    const controller = new AbortController();
    request<Profile>("player/" + id + "?page=" + historyPage, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setProfile(result);
        setLoadedPage(historyPage);
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [id, historyPage, historyRetry]);
  function turnHistoryPage(next: number) {
    setError("");
    setHistoryPage(next);
  }
  return (
    <section className="surface action-form">
      <div className="heading">
        <h2>{t("profile")}</h2>
        <Button onClick={close}>{t("close")}</Button>
      </div>
      {error && (
        <div role="alert">
          {failure(language, error)}
          <Button
            onClick={() => {
              setError("");
              setHistoryRetry((value) => value + 1);
            }}
          >
            {t("retry")}
          </Button>
        </div>
      )}
      {!profile && !error && <p role="status">{t("loading")}</p>}
      {profile && (
        <>
          <div className="toolbar">
            <img
              width="40"
              height="40"
              alt=""
              referrerPolicy="no-referrer"
              src={profile.avatar}
            />
            <div>
              <strong>{profile.displayName}</strong>
              <p>
                @{profile.username} · {id}
              </p>
            </div>
          </div>
          {profile.roles && (
            <p>
              {t("roles")} ·{" "}
              {profile.roles.map((role) => role.name).join(", ") || "—"}
            </p>
          )}
          {profile.timeoutUntil &&
            new Date(profile.timeoutUntil).getTime() > Date.now() && (
              <p>
                {t("timeout")} ·{" "}
                {new Intl.DateTimeFormat(language, {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(profile.timeoutUntil))}
              </p>
            )}
          {profile.registration && (
            <p>
              {profile.registration.name} ·{" "}
              {label(language, profile.registration.status)} ·{" "}
              {label(language, profile.registration.source)}
            </p>
          )}
          {(["cases", "temporary", "registrations", "audit"] as const).map(
            (section) => {
              const rows = profile[section];
              if (!rows) return null;
              const dates = new Intl.DateTimeFormat(language, {
                dateStyle: "medium",
                timeStyle: "short",
              });
              return (
                <details key={section} className="trend">
                  <summary>{t(section)}</summary>
                  {rows.length ? (
                    <ul>
                      {rows.map((row) => (
                        <li key={String(row.id)}>
                          {[
                            row.number && "#" + row.number,
                            row.action && label(language, String(row.action)),
                            row.actorId,
                            row.roleId,
                            row.before,
                            row.name,
                            row.status && label(language, String(row.status)),
                            row.date &&
                              dates.format(new Date(String(row.date))),
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p>{t("empty")}</p>
                  )}
                </details>
              );
            },
          )}
          {(profile.historyMore || historyPage > 0) && (
            <div className="toolbar">
              <Button
                disabled={historyPage === 0 || loadedPage !== historyPage}
                onClick={() => turnHistoryPage(historyPage - 1)}
              >
                {t("previous")}
              </Button>
              <Button
                disabled={!profile.historyMore || loadedPage !== historyPage}
                onClick={() => turnHistoryPage(historyPage + 1)}
              >
                {t("next")}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function RegistrationSettings({
  session,
  language,
}: {
  session: Session;
  language: Language;
}) {
  const [enabled, setEnabled] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const t = (key: Message) => translate(language, key);
  useEffect(() => {
    const controller = new AbortController();
    request<{ enabled: boolean }>("registration-settings", controller.signal)
      .then((data) => setEnabled(data.enabled))
      .catch((error: Error) => {
        if (!controller.signal.aborted) setStatus(error.message);
      });
    return () => controller.abort();
  }, []);
  return (
    <section className="surface action-form">
      <h2>{t("registrationSettings")}</h2>
      {enabled !== undefined && (
        <form
          key={String(enabled)}
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            const values = new FormData(event.currentTarget);
            const next = values.get("enabled") === "yes";
            if (next === enabled) return;
            setBusy(true);
            setStatus("");
            try {
              await request("registration-settings", undefined, session.csrf, {
                enabled: next,
                reason: values.get("reason"),
                confirmed: true,
              });
              setEnabled(next);
              setStatus("completed");
            } catch (error) {
              setStatus((error as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            {t("status")}
            <select name="enabled" defaultValue={enabled ? "yes" : "no"}>
              <option value="yes">{t("enabled")}</option>
              <option value="no">{t("disabled")}</option>
            </select>
          </label>
          <label>
            {t("reason")}
            <input name="reason" required minLength={5} maxLength={400} />
          </label>
          <label className="checkbox">
            <input type="checkbox" required />
            {t("confirmSettings")}
          </label>
          <Button disabled={busy}>{t("save")}</Button>
        </form>
      )}
      {status && (
        <p role={status === "completed" ? "status" : "alert"}>
          {status === "completed" ? t("completed") : failure(language, status)}
        </p>
      )}
    </section>
  );
}

function RegistrationForm({
  session,
  language,
  refresh,
}: {
  session: Session;
  language: Language;
  refresh: () => void;
}) {
  const t = (key: Message) => translate(language, key);
  const actions = registrationActions.filter((action) =>
    session.grants.includes("verification." + action),
  );
  const [action, setAction] = useState(actions[0]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ token: string; name: string }>();
  return (
    <section className="surface action-form">
      <h2>{t("operation")}</h2>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          const fields = new FormData(event.currentTarget);
          setBusy(true);
          setStatus("");
          try {
            if (pending) {
              await request("registrations/confirm", undefined, session.csrf, {
                token: pending.token,
              });
              setPending(undefined);
              setStatus("completed");
              refresh();
            } else {
              setPending(
                await request(
                  "registrations/prepare",
                  undefined,
                  session.csrf,
                  {
                    action,
                    target: fields.get("target"),
                    reason: fields.get("reason"),
                    ...(action === "nickname"
                      ? { nickname: fields.get("nickname") }
                      : {}),
                  },
                ),
              );
            }
          } catch (error) {
            setStatus((error as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset disabled={busy || !!pending} className="toolbar">
          <label>
            {t("action")}
            <select
              value={action}
              onChange={(event) =>
                setAction(event.target.value as typeof action)
              }
            >
              {actions.map((entry) => (
                <option key={entry} value={entry}>
                  {t(entry)}
                </option>
              ))}
            </select>
          </label>
          <EntityPicker
            kind="member"
            name="target"
            title={t("targetId")}
            language={language}
          />
          {action === "nickname" && (
            <label>
              {t("nickname")}
              <input
                name="nickname"
                required
                pattern="[A-Za-z0-9][A-Za-z0-9_.\-]{2,14}"
              />
            </label>
          )}
          <label>
            {t("reason")}
            <input name="reason" required minLength={5} maxLength={400} />
          </label>
        </fieldset>
        {pending && (
          <>
            <strong>{pending.name}</strong>
            <Button
              type="button"
              disabled={busy}
              onClick={() => setPending(undefined)}
            >
              {t("cancel")}
            </Button>
          </>
        )}
        <Button variant="primary" disabled={busy}>
          {t(pending ? "confirm" : "review")}
        </Button>
      </form>
      {status && (
        <p role="status">
          {status === "completed" ? t("completed") : failure(language, status)}
        </p>
      )}
    </section>
  );
}

function ModuleForms({
  session,
  data,
  language,
  reload,
}: {
  session: Session;
  data: Data;
  language: Language;
  reload: () => void;
}) {
  const t = (key: Message) => translate(language, key);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error?: string; text?: string }>();
  async function submit(
    event: FormEvent<HTMLFormElement>,
    action: "save" | "simulate",
  ) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setNotice(undefined);
    try {
      if (action === "simulate") {
        const result = await request<{ count: number; action: string | null }>(
          "automod/simulate",
          undefined,
          session.csrf,
          { text: fields.get("text"), channel: fields.get("channel") },
        );
        setNotice({
          text:
            t("matches") +
            " " +
            result.count +
            (result.action ? " · " + label(language, result.action) : ""),
        });
      } else {
        await request("automod/mode", undefined, session.csrf, {
          revision: data.revision,
          mode: fields.get("mode"),
          confirmed: true,
        });
        reload();
      }
    } catch (error) {
      setNotice({ error: (error as Error).message });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="surface action-form">
      {data && (
        <>
          {session.grants.includes("automod.mode") && (
            <form
              key={String(data.revision)}
              onSubmit={(event) => void submit(event, "save")}
            >
              <label>
                {t("mode")}
                <select name="mode" defaultValue={String(data.mode)}>
                  {(["disabled", "monitor", "active"] as const).map((mode) => (
                    <option key={mode} value={mode}>
                      {t(mode)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="checkbox">
                <input type="checkbox" required />
                {t("confirmMode")}
              </label>
              <Button disabled={busy}>{t("save")}</Button>
            </form>
          )}
          {session.grants.includes("automod.simulate") && (
            <form onSubmit={(event) => void submit(event, "simulate")}>
              <label>
                {t("channelId")}
                <input name="channel" required pattern="[1-9][0-9]{16,19}" />
              </label>
              <label>
                {t("content")}
                <textarea name="text" maxLength={4000} required />
              </label>
              <Button disabled={busy}>{t("simulate")}</Button>
            </form>
          )}
        </>
      )}
      {notice && (
        <p role={notice.error ? "alert" : "status"}>
          {notice.error ? failure(language, notice.error) : notice.text}
        </p>
      )}
    </section>
  );
}

function Trends({ language }: { language: Language }) {
  type Day = { day: string; total: number };
  const [series, setSeries] = useState<{
    cases: Day[] | null;
  }>();
  const [chosen, setChosen] = useState(13);
  const [error, setError] = useState("");
  const t = (key: Message) => translate(language, key);
  const number = new Intl.NumberFormat(language);
  const date = new Intl.DateTimeFormat(language, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  useEffect(() => {
    const controller = new AbortController();
    request<typeof series>("overview/trends", controller.signal)
      .then(setSeries)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, []);
  if (!series && !error)
    return (
      <div className="skeleton" role="status">
        <span className="sr-only">{t("loading")}</span>
      </div>
    );
  if (!error && !series?.cases?.some((point) => point.total > 0)) return null;
  return (
    <section className="surface action-form">
      <h2>{t("activity")}</h2>
      {error && <p role="alert">{failure(language, error)}</p>}
      {(["cases"] as const).map((key) => {
        const points = series?.[key];
        const selected = points?.[chosen];
        if (!points || !selected)
          return (
            <p key={key}>
              {t(key)} · {t("unknown")}
            </p>
          );
        const max = Math.max(1, ...points.map((point) => point.total));
        return (
          <section key={key} className="trend">
            <h3>
              {t(key)} · {date.format(new Date(selected.day))} ·{" "}
              {number.format(selected.total)}
            </h3>
            <div className="trend-bars">
              {points.map((point, index) => (
                <button
                  type="button"
                  key={point.day}
                  aria-label={
                    date.format(new Date(point.day)) +
                    " · " +
                    number.format(point.total)
                  }
                  aria-pressed={chosen === index}
                  onClick={() => setChosen(index)}
                >
                  <span
                    style={{
                      height: Math.max(4, (point.total / max) * 100) + "%",
                    }}
                  />
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </section>
  );
}

export default function Dashboard() {
  const [session, setSession] = useState<Session | null>();
  const [language, setLanguage] = useState<Language>("en");
  const [theme, setTheme] = useState("dark");
  const [menu, setMenu] = useState(false);
  const [selected, setSelected] = useState<Module>("overview");
  const [search, setSearch] = useState("");
  const [auditFilters, setAuditFilters] = useState("");
  const [page, setPage] = useState(0);
  const [revision, refresh] = useState(0);
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [preferenceError, setPreferenceError] = useState("");
  const [pendingPreference, setPendingPreference] = useState(false);
  const [profileId, setProfileId] = useState("");
  const [staffRevision, refreshStaff] = useState(0);
  const [channelChange, stageChannelChange] = useState<
    | { action: "position"; position: number }
    | { action: "move"; parent: string | null }
  >();
  const [palette, setPalette] = useState(false);
  const [command, setCommand] = useState("");
  const t = (key: Message) => translate(language, key);
  const visibleModules = (Object.keys(modules) as Module[]).filter(
    (module) =>
      module === "overview" ||
      (module === "registrations"
        ? false
        : module === "developer"
          ? session?.identity === "developer"
          : module === "staff" || module === "staffRoles"
            ? session?.portalOwner
            : module === "channels"
              ? session?.manageChannels
              : modules[module].caps.some((cap) =>
                  session?.grants.includes(cap),
                )),
  );
  const matchingCommands = visibleModules.filter((module) =>
    t(module)
      .toLocaleLowerCase(language)
      .includes(command.trim().toLocaleLowerCase(language)),
  );
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommand("");
        setPalette((open) => !open);
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  const grant = reads[selected];
  const readable =
    selected === "registrations"
      ? !!session?.grants.includes("verification.view") ||
        (!!search && !!session?.grants.includes("verification.search"))
      : !grant || !!session?.grants.includes(grant);
  const definition: { search?: Message } & (typeof modules)[Module] =
    modules[selected];
  const searchLabel = definition.search;
  const searchable =
    searchLabel &&
    (selected !== "registrations" ||
      session?.grants.includes("verification.search"));
  const actionKeys: readonly (keyof typeof operations)[] =
    selected in actionGroups
      ? actionGroups[selected as keyof typeof actionGroups]
      : [];
  const actions = actionKeys
    .flatMap((cap) =>
      session?.grants.includes(cap) ? [...operations[cap]] : [],
    )
    .filter(
      (action) =>
        session?.portalOwner ||
        !["slowmode", "lock", "unlock"].includes(action),
    );

  useEffect(() => {
    const userLanguage = localStorage.getItem("prime-language");
    if (languages.includes(userLanguage as Language))
      setLanguage(userLanguage as Language);
    if (localStorage.getItem("prime-theme") === "light") setTheme("light");
  }, []);
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => {
    const controller = new AbortController();
    request<Session>("session", controller.signal)
      .then((value) => {
        setSession(value);
        setLanguage(value.language);
      })
      .catch((cause: Error) => {
        if (controller.signal.aborted) return;
        setSession(null);
        const reason = new URLSearchParams(location.search).get("login");
        if (cause.message !== "signedOut") setError(cause.message);
        else if (reason)
          setError(
            ["forbidden", "staffSuspended", "staffExpired"].includes(reason)
              ? reason
              : "loginFailed",
          );
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (
      !session ||
      !readable ||
      selected === "settings" ||
      selected === "staffRoles"
    )
      return;
    const controller = new AbortController();
    const params = new URLSearchParams(
      selected === "audit" ? auditFilters : "",
    );
    params.set("page", String(page));
    if (search) params.set("q", search);
    request<Data>(selected + "?" + params, controller.signal)
      .then(setData)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [session, selected, search, page, revision, readable, auditFilters]);

  async function changeLanguage(next: Language) {
    setPendingPreference(true);
    setPreferenceError("");
    try {
      if (session)
        await request("language", undefined, session.csrf, { language: next });
      localStorage.setItem("prime-language", next);
      setLanguage(next);
    } catch (cause) {
      setPreferenceError((cause as Error).message);
    } finally {
      setPendingPreference(false);
    }
  }
  async function signOut() {
    if (!session) return;
    try {
      await request("auth/logout", undefined, session.csrf);
      location.assign("/");
    } catch (cause) {
      setPreferenceError((cause as Error).message);
    }
  }
  function reload() {
    setError("");
    setData(undefined);
    refresh((value) => value + 1);
  }
  function navigate(module: Module) {
    setProfileId("");
    stageChannelChange(undefined);
    setAuditFilters("");
    setSelected(module);
    setPage(0);
    setSearch("");
    reload();
  }
  function display(key: string, value: unknown) {
    if (value === null || value === undefined || value === "") return "—";
    if ((key === "date" || key === "joinedAt") && typeof value === "string")
      return new Intl.DateTimeFormat(language, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value));
    if (typeof value === "boolean") return t(value ? "online" : "offline");
    if (typeof value === "number")
      return new Intl.NumberFormat(language).format(value);
    return ["action", "status", "source", "mode"].includes(key)
      ? label(language, String(value))
      : String(value);
  }
  const preferences = (
    <div className="toolbar">
      <label className="sr-only" htmlFor="language">
        {t("language")}
      </label>
      <select
        id="language"
        value={language}
        disabled={pendingPreference}
        onChange={(event) =>
          void changeLanguage(event.target.value as Language)
        }
      >
        {languages.map((value) => (
          <option key={value} value={value}>
            {value.toUpperCase()}
          </option>
        ))}
      </select>
      <Button
        aria-label={t(theme === "dark" ? "light" : "dark")}
        onClick={() => {
          const next = theme === "dark" ? "light" : "dark";
          setTheme(next);
          localStorage.setItem("prime-theme", next);
        }}
      >
        {theme === "dark" ? "☼" : "☾"}
      </Button>
    </div>
  );

  if (!session)
    return (
      <main className="login-shell">
        <div className="login-preferences">{preferences}</div>
        <section className="surface login-card">
          <div className="mark" aria-hidden="true">
            P
          </div>
          <h1>Prime Tanki eSports</h1>
          <h2>{t("controlCenter")}</h2>
          <p>{t("loginHint")}</p>
          {error && <p role="alert">{failure(language, error)}</p>}
          {session === undefined ? (
            <p role="status">{t("loading")}</p>
          ) : (
            <Button asChild variant="primary">
              <a href={api + "auth/login"}>{t("login")}</a>
            </Button>
          )}
        </section>
      </main>
    );

  return (
    <MotionConfig reducedMotion="user">
      <div className="shell" data-menu={menu}>
        <aside id="navigation">
          <div className="brand">
            <span className="mark" aria-hidden="true">
              P
            </span>
            <div>
              Prime eSports<strong>{t("controlCenter")}</strong>
            </div>
          </div>
          <nav aria-label={t("workspace")}>
            {navigatorGroups.map((group) => {
              const entries = group.entries.filter((module) =>
                visibleModules.includes(module),
              );
              return (
                entries.length > 0 && (
                  <div className="nav-group" key={group.label}>
                    <h2>{t(group.label)}</h2>
                    {entries.map((module) => (
                      <button
                        key={module}
                        aria-current={selected === module ? "page" : undefined}
                        onClick={() => {
                          navigate(module);
                          if (matchMedia("(max-width: 820px)").matches)
                            setMenu(false);
                        }}
                      >
                        <span aria-hidden="true">{modules[module].symbol}</span>
                        {t(module)}
                      </button>
                    ))}
                  </div>
                )
              );
            })}
          </nav>
        </aside>
        <main className="workspace">
          <header className="topbar">
            <div className="toolbar">
              <Button
                aria-controls="navigation"
                aria-expanded={menu}
                aria-label={t("toggleMenu")}
                onClick={() => setMenu(!menu)}
              >
                ☰
              </Button>
              <span>{session.guild}</span>
            </div>
            <div className="toolbar">
              <Button
                className="command-trigger"
                onClick={() => {
                  setCommand("");
                  setPalette(true);
                }}
              >
                {t("commandSearch")} <kbd>Ctrl K</kbd>
              </Button>
              <details className="account-menu">
                <summary className="toolbar">
                  {session.user.avatar && (
                    <img
                      src={session.user.avatar}
                      width={28}
                      height={28}
                      alt=""
                      referrerPolicy="no-referrer"
                    />
                  )}
                  <span>
                    {session.user.username ?? session.user.displayName}
                    {session.title && <small>{session.title}</small>}
                  </span>
                </summary>
                <div className="surface account-popover">
                  <h2>{t("personalPreferences")}</h2>
                  {preferences}
                  <Button onClick={() => void signOut()}>{t("logout")}</Button>
                </div>
              </details>
            </div>
          </header>
          {session.demoIdentity && (
            <div className="demo-toolbar">
              <span>{t("simulatedData")}</span>
              <select
                aria-label={t("demoAccess")}
                value={session.demoIdentity}
                onChange={async (event) => {
                  try {
                    await request("demo-identity", undefined, session.csrf, {
                      identity: event.target.value,
                    });
                    location.assign("/");
                  } catch (cause) {
                    setPreferenceError((cause as Error).message);
                  }
                }}
              >
                <option value="owner">{t("demoOwner")}</option>
                <option value="developer">Platform Developer</option>
                <option value="moderator">{t("demoModerator")}</option>
                <option value="commentator">{t("demoCommentator")}</option>
                <option value="official">{t("demoOfficial")}</option>
                <option value="staff">{t("demoStaff")}</option>
                <option value="guest">{t("demoGuest")}</option>
                <option value="suspended">{t("demoSuspended")}</option>
              </select>
            </div>
          )}
          {palette && (
            <CommandPalette
              language={language}
              query={command}
              change={setCommand}
              close={() => setPalette(false)}
              modules={matchingCommands}
              scope={visibleModules
                .filter((module) =>
                  ["players", "channels", "roles"].includes(module),
                )
                .join(",")}
              choose={(module, row) => {
                navigate(module);
                if (row?.id && (module === "players" || module === "channels"))
                  setProfileId(String(row.id));
                if (row?.name && module === "roles")
                  setSearch(String(row.name));
                setMenu(false);
                setPalette(false);
              }}
            />
          )}
          {preferenceError && (
            <p role="alert">{failure(language, preferenceError)}</p>
          )}
          <motion.div
            key={selected}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.18 }}
            className="content"
          >
            <div className="heading">
              <h1>{t(selected)}</h1>
              {readable && <Button onClick={reload}>{t("refresh")}</Button>}
            </div>
            {actions.length > 0 && (
              <OperationForm
                key={selected}
                actions={actions}
                session={session}
                language={language}
                refresh={reload}
              />
            )}
            {selected === "registrations" &&
              registrationActions.some((action) =>
                session.grants.includes("verification." + action),
              ) && (
                <RegistrationForm
                  session={session}
                  language={language}
                  refresh={reload}
                />
              )}
            {selected === "announcements" && (
              <AnnouncementStudio
                language={language}
                session={session}
                data={
                  data?.items?.map((row) => ({
                    id: String(row.id),
                    name: String(row.name ?? row.id),
                  })) ?? []
                }
                refresh={reload}
              />
            )}
            {selected === "automod" &&
              !!data &&
              (session.grants.includes("automod.mode") ||
                session.grants.includes("automod.simulate")) && (
                <ModuleForms
                  data={data}
                  session={session}
                  language={language}
                  reload={reload}
                />
              )}
            {selected === "automod" &&
            data?.policy &&
            typeof data.revision === "number" ? (
              <AutoModerationEditor
                key={data.revision}
                policy={
                  data.policy as Parameters<
                    typeof AutoModerationEditor
                  >[0]["policy"]
                }
                revision={data.revision}
                language={language}
                grants={session.grants}
                csrf={session.csrf}
                refresh={reload}
              />
            ) : null}
            {searchable && (
              <form
                className="toolbar search"
                key={selected}
                onSubmit={(event) => {
                  event.preventDefault();
                  const values = new FormData(event.currentTarget);
                  setSearch(String(values.get("q") ?? "").trim());
                  if (selected === "audit") {
                    const filters = new URLSearchParams();
                    for (const key of [
                      "actor",
                      "target",
                      "category",
                      "from",
                      "to",
                    ] as const) {
                      const value = String(values.get(key) ?? "").trim();
                      if (!value) continue;
                      const time = key === "from" || key === "to";
                      filters.set(
                        key,
                        time
                          ? new Date(
                              value +
                                (key === "to"
                                  ? "T23:59:59.999Z"
                                  : "T00:00:00.000Z"),
                            ).toISOString()
                          : value,
                      );
                    }
                    setAuditFilters(filters.toString());
                  }
                  setPage(0);
                  reload();
                }}
              >
                <input
                  name="q"
                  aria-label={t(searchLabel)}
                  placeholder={t(searchLabel)}
                  maxLength={80}
                />
                {selected === "audit" && (
                  <>
                    <input
                      name="actor"
                      aria-label={t("actorId")}
                      placeholder={t("actorId")}
                      pattern="[1-9][0-9]{16,19}"
                    />
                    <input
                      name="target"
                      aria-label={t("targetId")}
                      placeholder={t("targetId")}
                      pattern="[1-9][0-9]{16,19}"
                    />
                    <input
                      name="category"
                      aria-label={t("category")}
                      placeholder={t("category")}
                      pattern={"[a-z][a-z\\-]{1,60}"}
                    />
                    <label>
                      {t("from")} <input type="date" name="from" />
                    </label>
                    <label>
                      {t("to")} <input type="date" name="to" />
                    </label>
                  </>
                )}
                <Button>{t("search")}</Button>
              </form>
            )}
            {selected === "channels" && (
              <section className="studio-workspace surface">
                <div className="studio-index">
                  <div className="heading">
                    <h2>{t("channelStudio")}</h2>
                    {session.writeChannels && (
                      <Button
                        onClick={() => {
                          setProfileId("");
                          stageChannelChange(undefined);
                        }}
                      >
                        {t("studioCreate")}
                      </Button>
                    )}
                  </div>
                  {(() => {
                    const channels = data?.items ?? [];
                    const categories = channels.filter(
                      (row) => row.type === "GuildCategory",
                    );
                    function entry(row: Row) {
                      const id = String(row.id);
                      const category = row.type === "GuildCategory";
                      return (
                        <li key={id}>
                          <button
                            type="button"
                            aria-pressed={profileId === id}
                            draggable={!!session?.writeChannels && !category}
                            onClick={() => {
                              setProfileId(id);
                              stageChannelChange(undefined);
                            }}
                            onDragStart={(event) =>
                              event.dataTransfer.setData(
                                "text/prime-channel",
                                id,
                              )
                            }
                            onDragOver={(event) => {
                              if (
                                session?.writeChannels &&
                                event.dataTransfer.types.includes(
                                  "text/prime-channel",
                                )
                              )
                                event.preventDefault();
                            }}
                            onDrop={(event) => {
                              event.preventDefault();
                              const source = channels.find(
                                (item) =>
                                  item.id ===
                                  event.dataTransfer.getData(
                                    "text/prime-channel",
                                  ),
                              );
                              if (
                                !session?.writeChannels ||
                                !source ||
                                source.id === id ||
                                source.type === "GuildCategory"
                              )
                                return;
                              setProfileId(String(source.id));
                              const parent = category ? id : row.parent;
                              stageChannelChange(
                                category || source.parent !== parent
                                  ? {
                                      action: "move",
                                      parent: parent ? String(parent) : null,
                                    }
                                  : {
                                      action: "position",
                                      position: Number(row.position),
                                    },
                              );
                            }}
                          >
                            <span aria-hidden="true">
                              {category
                                ? "▱"
                                : row.type === "GuildVoice"
                                  ? "◖"
                                  : "#"}
                            </span>
                            {row.name}
                          </button>
                        </li>
                      );
                    }
                    return (
                      <ul>
                        {channels
                          .filter(
                            (row) =>
                              row.type !== "GuildCategory" &&
                              !categories.some(
                                (category) => category.id === row.parent,
                              ),
                          )
                          .map(entry)}
                        {categories.map((category) => (
                          <li key={String(category.id)}>
                            <ul>{entry(category)}</ul>
                            <ul className="channel-children">
                              {channels
                                .filter((row) => row.parent === category.id)
                                .map(entry)}
                            </ul>
                          </li>
                        ))}
                      </ul>
                    );
                  })()}
                </div>
                <ChannelPanel
                  key={(profileId || "create") + JSON.stringify(channelChange)}
                  id={profileId}
                  language={language}
                  csrf={session.csrf}
                  canWrite={!!session.writeChannels}
                  staged={channelChange}
                  refresh={reload}
                />
              </section>
            )}
            {(selected === "cases" || selected === "audit") && profileId && (
              <EventDetails
                key={profileId}
                module={selected}
                id={profileId}
                language={language}
                close={() => setProfileId("")}
              />
            )}
            {selected === "roles" && (
              <RoleStudio
                roles={(data?.items ?? []) as unknown as StudioRole[]}
                owner={!!session.portalOwner}
                language={language}
                csrf={session.csrf}
                refresh={reload}
              />
            )}
            {selected === "roles" && session.portalOwner && (
              <RolePolicy language={language} csrf={session.csrf} />
            )}
            {selected === "staff" && (
              <StaffDirectory
                language={language}
                onSelect={setProfileId}
                revision={staffRevision}
              />
            )}
            {selected === "staff" &&
              profileId &&
              profileId !== session.user.id && (
                <StaffAccount
                  key={"account-" + profileId}
                  id={profileId}
                  language={language}
                  csrf={session.csrf}
                  onSaved={() => refreshStaff((value) => value + 1)}
                  capabilities={
                    Array.isArray(data?.capabilities) ? data.capabilities : []
                  }
                />
              )}
            {selected === "developer" && data && (
              <section className="surface action-form">
                <dl className="detail-grid">
                  {(
                    [
                      "gateway",
                      "database",
                      "api",
                      "readiness",
                      "uptimeSeconds",
                    ] as const
                  ).map((key) => (
                    <div key={key}>
                      <dt>{t(key)}</dt>
                      <dd>{display(key, data[key])}</dd>
                    </div>
                  ))}
                </dl>
                {!!data.sync && (
                  <div>
                    <h2>{t("synchronization")}</h2>
                    <dl className="detail-grid">
                      {(
                        [
                          "lastSuccess",
                          "lastEvent",
                          "lastFailure",
                          "heartbeatMs",
                        ] as const
                      ).map((key) => {
                        const value = (data.sync as Record<string, unknown>)[
                          key
                        ];
                        return (
                          <div key={key}>
                            <dt>{t(key)}</dt>
                            <dd>
                              {key === "heartbeatMs"
                                ? display(key, value)
                                : display("date", value)}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                    <Button
                      onClick={async () => {
                        if (!window.confirm(t("studioConfirm"))) return;
                        try {
                          await request(
                            "developer-sync",
                            undefined,
                            session.csrf,
                            { confirmed: true },
                          );
                          reload();
                        } catch (cause) {
                          setPreferenceError((cause as Error).message);
                        }
                      }}
                    >
                      {t("synchronize")}
                    </Button>
                  </div>
                )}
                {Array.isArray(data.security) && (
                  <div>
                    <h2>{t("securityEvents")}</h2>
                    {data.security.length ? (
                      <ul>
                        {data.security.map(
                          (
                            entry: { event: string; date: string },
                            index: number,
                          ) => (
                            <li key={index}>
                              {label(language, entry.event)} ·{" "}
                              {display("date", entry.date)}
                            </li>
                          ),
                        )}
                      </ul>
                    ) : (
                      <p>{t("empty")}</p>
                    )}
                  </div>
                )}
              </section>
            )}
            {selected === "registrations" &&
              session.grants.includes("verification.history") && (
                <RegistrationHistory language={language} />
              )}
            {selected === "registrations" &&
              session.grants.includes("configure") && (
                <VerificationSetup language={language} csrf={session.csrf} />
              )}
            {selected === "players" && profileId && (
              <PlayerProfile
                key={profileId}
                id={profileId}
                language={language}
                close={() => setProfileId("")}
              />
            )}
            {selected === "registrations" &&
              session.grants.includes("verification.settings") &&
              session.grants.includes("verification.view") && (
                <RegistrationSettings session={session} language={language} />
              )}
            {readable && error && (
              <div className="surface state" role="alert">
                {failure(language, error)}{" "}
                <Button
                  onClick={
                    error === "signedOut" ? () => location.reload() : reload
                  }
                >
                  {t("retry")}
                </Button>
              </div>
            )}
            {selected === "settings" && (
              <ServerSettings language={language} csrf={session.csrf} />
            )}
            {selected === "staffRoles" && (
              <StaffRoles language={language} csrf={session.csrf} />
            )}
            {selected !== "settings" &&
              selected !== "staffRoles" &&
              readable &&
              !data &&
              !error && (
                <div className="skeleton" role="status">
                  <span className="sr-only">{t("loading")}</span>
                </div>
              )}
            {data &&
              !error &&
              (selected === "overview" || selected === "automod") && (
                <div className="metrics">
                  {(selected === "overview"
                    ? [
                        "members",
                        "cases",
                        "temporary",
                        "staffCount",
                        "recentWarnings",
                        "recentAnnouncements",
                        "incidents",
                      ]
                    : ["mode", "revision"]
                  )
                    .filter((key) => data[key] != null)
                    .map((key) => (
                      <section key={key} className="surface metric">
                        <span>{label(language, key)}</span>
                        <strong>
                          {data[key] == null
                            ? t("unknown")
                            : display(key, data[key])}
                        </strong>
                      </section>
                    ))}
                </div>
              )}
            {selected === "overview" && !session.grants.length && (
              <section className="surface action-form">
                <p>{t("staffWelcome")}</p>
              </section>
            )}
            {selected === "overview" &&
              session.grants.length > 0 &&
              !!data &&
              !error && (
                <section className="surface action-form">
                  <h2>{t("quickActions")}</h2>
                  <div className="toolbar studio-tools">
                    {(["cases", "announcements", "temporary"] as const)
                      .filter((module) =>
                        modules[module].caps.some((cap) =>
                          session.grants.includes(cap),
                        ),
                      )
                      .map((module) => (
                        <Button key={module} onClick={() => navigate(module)}>
                          {t(module)}
                        </Button>
                      ))}
                  </div>
                  {Array.isArray(data.activity) && (
                    <>
                      <h3>{t("activityRecent")}</h3>
                      {data.activity.length ? (
                        <ul>
                          {data.activity.map((row: Row) => (
                            <li key={String(row.id)}>
                              {display("date", row.date)} ·{" "}
                              {display("action", row.action)} ·{" "}
                              {display("status", row.status)}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p>{t("empty")}</p>
                      )}
                    </>
                  )}
                </section>
              )}
            {selected === "overview" &&
              session.grants.includes("moderation.read") &&
              !!data &&
              !error && <Trends language={language} />}
            {selected === "audit" && !!data?.items?.length && !error && (
              <div>
                <Button asChild>
                  <a
                    href={
                      api +
                      "audit?" +
                      new URLSearchParams({
                        ...Object.fromEntries(
                          new URLSearchParams(auditFilters),
                        ),
                        page: String(page),
                        format: "csv",
                        ...(search ? { q: search } : {}),
                      })
                    }
                  >
                    {t("exportPage")}
                  </a>
                </Button>
                {new URLSearchParams(auditFilters).has("from") &&
                  new URLSearchParams(auditFilters).has("to") && (
                    <Button asChild>
                      <a
                        href={
                          api +
                          "audit?" +
                          new URLSearchParams({
                            ...Object.fromEntries(
                              new URLSearchParams(auditFilters),
                            ),
                            format: "csv-range",
                            ...(search ? { q: search } : {}),
                          })
                        }
                      >
                        {t("exportRange")}
                      </a>
                    </Button>
                  )}
              </div>
            )}
            {data?.items &&
              !error &&
              selected !== "staff" &&
              selected !== "roles" &&
              selected !== "channels" && (
                <section className="surface table-card">
                  {!data.items.length ? (
                    <p className="state">{t("empty")}</p>
                  ) : (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            {modules[selected].columns.map((key) => (
                              <th scope="col" key={key}>
                                {key === "displayName"
                                  ? t("name")
                                  : key === "date" && selected === "temporary"
                                    ? t("expiry")
                                    : label(language, key)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {data.items.map((row, index) => (
                            <tr key={String(row.id) + "-" + index}>
                              {modules[selected].columns.map((key) => (
                                <td key={key}>
                                  {(selected === "players" &&
                                    key === "displayName") ||
                                  (selected === "cases" && key === "number") ||
                                  (selected === "audit" && key === "action") ? (
                                    <Button
                                      onClick={() =>
                                        setProfileId(String(row.id))
                                      }
                                    >
                                      {selected === "players" &&
                                        typeof row.avatar === "string" && (
                                          <img
                                            src={row.avatar}
                                            alt=""
                                            width={24}
                                            height={24}
                                            referrerPolicy="no-referrer"
                                          />
                                        )}
                                      {display(key, row[key])}
                                    </Button>
                                  ) : selected === "temporary" &&
                                    key === "date" &&
                                    row.status === "active" &&
                                    row.date ? (
                                    <Countdown
                                      date={String(row.date)}
                                      language={language}
                                    />
                                  ) : (
                                    display(key, row[key])
                                  )}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            {data?.items && !error && (page > 0 || data.more) && (
              <div className="toolbar pages">
                <Button
                  disabled={page === 0}
                  onClick={() => {
                    setPage(page - 1);
                    reload();
                  }}
                >
                  {t("previous")}
                </Button>
                <span>{new Intl.NumberFormat(language).format(page + 1)}</span>
                <Button
                  disabled={!data.more}
                  onClick={() => {
                    setPage(page + 1);
                    reload();
                  }}
                >
                  {t("next")}
                </Button>
              </div>
            )}
          </motion.div>
        </main>
      </div>
    </MotionConfig>
  );
}
