"use client";

import { permissionDetails } from "./permission-catalog";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "../components/ui/button";
import { failure, request } from "./management-client";
import { EntityPicker } from "./entity-picker";
import { label, translate, type Language, type Message } from "./messages";

type People = {
  id: string;
  displayName: string;
  roles: { id: string; name: string }[];
  grants: string[];
  protected?: boolean;
  avatar?: string;
  username?: string;
  account?: {
    title: string;
    status: string;
    web: boolean;
    bot: boolean;
    lastLoginAt: string | null;
    expiresAt: string | null;
  };
};
type Entry = Record<string, unknown>;
type Listing<T> = { items: T[]; more: boolean };
const terms = {
  detail: ["Details", "Подробности", "Ətraflı"],
  create: ["Create channel", "Создать канал", "Kanal yarat"],
  edit: ["Edit channel", "Изменить канал", "Kanalı redaktə et"],
  delete: ["Delete channel", "Удалить канал", "Kanalı sil"],
  position: ["Move channel", "Переместить канал", "Kanalı köçür"],
  overwrite: [
    "Edit role overwrite",
    "Изменить права роли",
    "Rol icazəsini dəyiş",
  ],
  topic: ["Topic", "Тема", "Mövzu"],
  type: ["Channel type", "Тип канала", "Kanal növü"],
  voice: ["Voice", "Голосовой", "Səsli"],
  parent: ["Parent category", "Родительская категория", "Üst kateqoriya"],
  permission: ["Permission", "Право", "İcazə"],
  permissions: ["Permissions", "Разрешения", "İcazələr"],
  inherit: ["Inherit", "Наследовать", "İrsən al"],
  rolePolicy: [
    "Assignable role policy",
    "Назначаемые роли",
    "Təyin edilə bilən rol qaydası",
  ],
  assignable: ["Assignable", "Назначаемая", "Təyin edilə bilər"],
  protected: ["Protected", "Защищённая", "Qorunan"],
  directory: ["Staff directory", "Справочник персонала", "Heyət siyahısı"],
  history: [
    "Registration history",
    "История регистраций",
    "Qeydiyyat tarixçəsi",
  ],
  setup: [
    "Verification setup",
    "Настройка верификации",
    "Təsdiqləmə quraşdırması",
  ],
  verifyChannel: [
    "Verification channel",
    "Канал верификации",
    "Təsdiqləmə kanalı",
  ],
  entranceChannel: ["Entrance channel", "Входной канал", "Giriş kanalı"],
  rulesChannel: ["Rules channel", "Канал правил", "Qaydalar kanalı"],
  verifyLogs: [
    "Verification log channel",
    "Канал журнала верификации",
    "Təsdiqləmə jurnalı kanalı",
  ],
  verified: [
    "Verified role",
    "Роль проверенного участника",
    "Təsdiqlənmiş rol",
  ],
  welcome: ["Welcome message", "Приветствие", "Salamlama"],
  rules: ["Rules text", "Текст правил", "Qaydaların mətni"],
  instructions: [
    "Verification instructions",
    "Инструкции верификации",
    "Təsdiqləmə təlimatı",
  ],
  confirm: [
    "Confirm this change?",
    "Подтвердить изменение?",
    "Dəyişikliyi təsdiqləyirsiniz?",
  ],
  logging: ["Logging destinations", "Каналы журналов", "Jurnal kanalları"],
  retention: ["Retention (days)", "Хранение (дни)", "Saxlama (gün)"],
  announcements: [
    "Publication destinations",
    "Каналы публикаций",
    "Yayım kanalları",
  ],
  directMessages: [
    "Player DM actions",
    "Личные уведомления игроков",
    "Oyunçulara şəxsi bildirişlər",
  ],
};
function words(language: Language, key: keyof typeof terms) {
  return terms[key][{ en: 0, ru: 1, az: 2 }[language]];
}

function Records({
  items,
  language,
  fields,
}: {
  items: Entry[];
  fields: string[];
  language: Language;
}) {
  return !items.length ? (
    <p>{translate(language, "empty")}</p>
  ) : (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            {fields.map((field) => (
              <th key={field}>{label(language, field)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((row, index) => (
            <tr key={String(row.id ?? index)}>
              {fields.map((field) => (
                <td key={field}>
                  {field === "date" && row[field]
                    ? new Date(String(row[field])).toLocaleString(language)
                    : label(language, String(row[field] ?? "—"))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Pager({
  page,
  more,
  onPage,
  language,
}: {
  page: number;
  more?: boolean;
  onPage: (page: number) => void;
  language: Language;
}) {
  return (
    <div className="toolbar studio-tools">
      <Button disabled={!page} onClick={() => onPage(page - 1)}>
        {translate(language, "previous")}
      </Button>
      <Button disabled={!more} onClick={() => onPage(page + 1)}>
        {translate(language, "next")}
      </Button>
    </div>
  );
}

export function EventDetails({
  module,
  id,
  language,
  close,
}: {
  module: "cases" | "audit";
  id: string;
  language: Language;
  close: () => void;
}) {
  const [result, setResult] = useState<Entry>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request<Entry>(
      (module === "cases" ? "case" : "audit-event") + "?id=" + id,
      controller.signal,
    )
      .then(setResult)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [id, module]);
  return (
    <section className="surface action-form">
      <div className="heading">
        <h2>{words(language, "detail")}</h2>
        <Button onClick={close}>{translate(language, "close")}</Button>
      </div>
      {error ? (
        <p role="alert">{failure(language, error)}</p>
      ) : result ? (
        <dl className="detail-grid">
          {Object.entries(result).map(([key, value]) => (
            <div key={key}>
              <dt>{label(language, key)}</dt>
              <dd>
                {value && ["date", "expires"].includes(key)
                  ? new Date(String(value)).toLocaleString(language)
                  : label(language, String(value ?? "—"))}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>{translate(language, "loading")}</p>
      )}
    </section>
  );
}

export function ChannelPanel({
  id,
  language,
  csrf,
  canWrite,
  refresh,
  staged,
}: {
  id: string;
  language: Language;
  csrf: string;
  canWrite: boolean;
  refresh: () => void;
  staged?:
    | { action: "position"; position: number }
    | { action: "move"; parent: string | null };
}) {
  const t = (key: Message) => translate(language, key);
  const w = (key: keyof typeof terms) => words(language, key);
  const [detail, setDetail] = useState<Entry>();
  const [action, setAction] = useState(
    staged?.action ?? (id ? "edit" : "create"),
  );
  const [subjectType, setSubjectType] = useState<"role" | "member">("role");
  const [effective, setEffective] = useState<string[]>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, reload] = useState(0);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    request<Entry>("channel?id=" + id, controller.signal)
      .then(setDetail)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setStatus(cause.message);
      });
    return () => controller.abort();
  }, [id, revision]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !window.confirm(w("confirm"))) return;
    const fields = new FormData(event.currentTarget);
    const input = {
      id: crypto.randomUUID(),
      ...(typeof detail?.revision === "string"
        ? { revision: detail.revision }
        : {}),
      action,
      reason: fields.get("reason"),
      confirmed: true,
    };
    const parent = fields.get("parent");
    const parameters =
      action === "create"
        ? {
            name: fields.get("name"),
            type: fields.get("type"),
            ...(parent ? { parent } : {}),
          }
        : action === "edit"
          ? {
              target: id,
              name: fields.get("name"),
              ...(fields.has("topic") ? { topic: fields.get("topic") } : {}),
              ...(fields.has("interval")
                ? { interval: Number(fields.get("interval")) }
                : {}),
              ...(typeof detail?.nsfw === "boolean" &&
              ["GuildText", "GuildForum", "GuildAnnouncement"].includes(
                String(detail.type),
              )
                ? { nsfw: fields.has("nsfw") }
                : {}),
              ...(fields.has("bitrate")
                ? { bitrate: Number(fields.get("bitrate")) }
                : {}),
              ...(fields.has("userLimit")
                ? { userLimit: Number(fields.get("userLimit")) }
                : {}),
            }
          : action === "position"
            ? { target: id, position: Number(fields.get("position")) }
            : action === "move"
              ? { target: id, parent: parent || null }
              : action === "overwrite"
                ? {
                    target: id,
                    role: fields.get("role"),
                    subjectType,
                    permission: fields.get("permission"),
                    decision: fields.get("decision"),
                  }
                : { target: id };
    setBusy(true);
    setStatus("");
    try {
      await request("channel", undefined, csrf, { ...input, ...parameters });
      if (action === "delete") setDetail(undefined);
      else reload((value) => value + 1);
      setStatus("completed");
      refresh();
    } catch (cause) {
      setStatus((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!id && !canWrite) return null;
  return (
    <section className="surface action-form">
      <h2>{detail ? String(detail.name) : id ? w("detail") : w("create")}</h2>
      {canWrite && detail?.canEdit === true && (
        <div className="toolbar channel-tabs">
          <Button
            type="button"
            aria-pressed={action === "edit"}
            onClick={() => setAction("edit")}
          >
            {t("overview")}
          </Button>
          <Button
            type="button"
            aria-pressed={action === "overwrite"}
            onClick={() => setAction("overwrite")}
          >
            {w("permissions")}
          </Button>
        </div>
      )}
      {detail && (
        <dl className="detail-grid">
          {["id", "type", "position", "parent", "topic", "interval"].map(
            (key) => (
              <div key={key}>
                <dt>
                  {key in terms
                    ? w(key as keyof typeof terms)
                    : label(language, key)}
                </dt>
                <dd>{String(detail[key] ?? "—")}</dd>
              </div>
            ),
          )}
          <div>
            <dt>{w("permissions")}</dt>
            <dd>
              {Array.isArray(detail.permissions)
                ? detail.permissions.join(", ")
                : "—"}
            </dd>
          </div>
          {Array.isArray(detail.overwrites) &&
            detail.overwrites.map(
              (row: { id: string; allow: string[]; deny: string[] }) => (
                <div key={row.id}>
                  <dt>{row.id}</dt>
                  <dd>
                    {t("allowed")} · {row.allow.join(", ") || "—"}
                  </dd>
                  <dd>
                    {t("denied")} · {row.deny.join(", ") || "—"}
                  </dd>
                </div>
              ),
            )}
        </dl>
      )}
      {canWrite && (!id || detail?.canEdit === true) && (
        <form key={action + revision} onSubmit={submit}>
          {id && (
            <label>
              {t("action")}
              <select
                value={action}
                onChange={(event) => setAction(event.target.value)}
              >
                {(
                  [
                    "edit",
                    "position",
                    "move",
                    "clone",
                    "sync",
                    "overwrite",
                    "delete",
                  ] as const
                )
                  .filter(
                    (key) =>
                      (!["position", "move", "clone", "sync"].includes(key) ||
                        detail?.canPosition === true) &&
                      (!["move", "clone"].includes(key) ||
                        detail?.type !== "GuildCategory") &&
                      (key !== "sync" || !!detail?.parent),
                  )
                  .map((key) => (
                    <option key={key} value={key}>
                      {key === "move"
                        ? t("studioMove")
                        : key === "clone"
                          ? t("studioClone")
                          : key === "sync"
                            ? t("studioSync")
                            : w(key)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {["create", "edit"].includes(action) && (
            <label>
              {t("name")}
              <input
                name="name"
                required
                maxLength={100}
                defaultValue={String(detail?.name ?? "")}
              />
            </label>
          )}
          {action === "create" && (
            <>
              <label>
                {w("type")}
                <select name="type">
                  <option value="text">{t("text")}</option>
                  <option value="voice">{w("voice")}</option>
                  <option value="category">{t("category")}</option>
                  <option value="forum">{t("studioForum")}</option>
                  <option value="announcement">
                    {t("studioAnnouncement")}
                  </option>
                </select>
              </label>
              <EntityPicker
                kind="channel"
                name="parent"
                title={w("parent")}
                language={language}
                optional
              />
            </>
          )}
          {action === "edit" &&
            detail &&
            ["GuildText", "GuildForum", "GuildAnnouncement"].includes(
              String(detail.type),
            ) && (
              <>
                <label>
                  {w("topic")}
                  <input
                    name="topic"
                    maxLength={1024}
                    defaultValue={String(detail.topic ?? "")}
                  />
                </label>
                {detail.type === "GuildText" && (
                  <label>
                    {t("slowmode")}
                    <input
                      name="interval"
                      type="number"
                      required
                      min={0}
                      max={21600}
                      defaultValue={Number(detail.interval ?? 0)}
                    />
                  </label>
                )}
                {typeof detail.nsfw === "boolean" && (
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      name="nsfw"
                      defaultChecked={detail.nsfw}
                    />
                    {t("ageRestricted")}
                  </label>
                )}
              </>
            )}
          {action === "edit" &&
            detail?.type === "GuildVoice" &&
            typeof detail.bitrate === "number" && (
              <>
                <label>
                  {t("voiceBitrate")}
                  <input
                    type="number"
                    name="bitrate"
                    min={8000}
                    max={Number(detail.maximumBitrate ?? 96000)}
                    defaultValue={detail.bitrate}
                    required
                  />
                </label>
                <label>
                  {t("voiceUserLimit")}
                  <input
                    type="number"
                    name="userLimit"
                    min={0}
                    max={99}
                    defaultValue={Number(detail.userLimit ?? 0)}
                    required
                  />
                </label>
              </>
            )}
          {action === "position" && (
            <label>
              {w("position")}
              <input
                name="position"
                type="number"
                required
                min={0}
                max={499}
                defaultValue={
                  staged?.action === "position"
                    ? staged.position
                    : Number(detail?.position ?? 0)
                }
              />
            </label>
          )}
          {action === "move" && (
            <EntityPicker
              kind="channel"
              name="parent"
              title={w("parent")}
              language={language}
              initial={
                staged?.action === "move"
                  ? (staged.parent ?? "")
                  : String(detail?.parent ?? "")
              }
              optional
            />
          )}
          {action === "overwrite" && (
            <>
              <label>
                {t("targetId")}
                <select
                  value={subjectType}
                  onChange={(event) => {
                    setSubjectType(event.target.value as "role" | "member");
                    setEffective(undefined);
                  }}
                >
                  <option value="role">{t("roles")}</option>
                  <option value="member">{t("players")}</option>
                </select>
              </label>
              <EntityPicker
                key={subjectType}
                kind={subjectType}
                name="role"
                title={t(subjectType === "role" ? "roleId" : "targetId")}
                language={language}
              />
              <label>
                {w("permission")}
                <select name="permission">
                  {[
                    "ViewChannel",
                    ...(detail?.type === "GuildText"
                      ? ["SendMessages"]
                      : detail?.type === "GuildVoice"
                        ? ["Connect", "Speak"]
                        : []),
                  ].map((key) => (
                    <option key={key}>{key}</option>
                  ))}
                </select>
              </label>
              <Button
                type="button"
                onClick={async (event) => {
                  if (!event.currentTarget.form) return;
                  const subject = String(
                    new FormData(event.currentTarget.form).get("role") ?? "",
                  );
                  if (!/^[1-9][0-9]{16,19}$/.test(subject)) {
                    setStatus("invalid");
                    return;
                  }
                  try {
                    setStatus("");
                    const result = await request<{ effective: string[] }>(
                      "channel?" +
                        new URLSearchParams({ id, subject, kind: subjectType }),
                    );
                    setEffective(result.effective);
                  } catch (error) {
                    setStatus((error as Error).message);
                  }
                }}
              >
                {t("effectiveAccess")}
              </Button>
              {effective && <p>{effective.join(", ") || "—"}</p>}
              <label>
                {t("status")}
                <select name="decision">
                  <option value="inherit">{w("inherit")}</option>
                  <option value="deny">{t("denied")}</option>
                  <option value="allow">{t("allowed")}</option>
                </select>
              </label>
            </>
          )}
          <label>
            {t("reason")}
            <input name="reason" minLength={5} maxLength={400} required />
          </label>
          <Button variant="primary" disabled={busy}>
            {action === "move"
              ? t("studioMove")
              : action === "clone"
                ? t("studioClone")
                : action === "sync"
                  ? t("studioSync")
                  : w(
                      action as
                        "create" | "edit" | "position" | "overwrite" | "delete",
                    )}
          </Button>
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

export function RolePolicy({
  language,
  csrf,
}: {
  language: Language;
  csrf: string;
}) {
  const t = (key: Message) => translate(language, key);
  const [result, setResult] = useState<{
    items: { roleId: string; assignable: boolean; protectedRole: boolean }[];
  }>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    request<NonNullable<typeof result>>("role-policies", controller.signal)
      .then(setResult)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setStatus(cause.message);
      });
    return () => controller.abort();
  }, [revision]);
  return (
    <section className="surface action-form">
      <h2>{words(language, "rolePolicy")}</h2>
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || !window.confirm(words(language, "confirm"))) return;
          const values = new FormData(event.currentTarget);
          setBusy(true);
          setStatus("");
          try {
            await request("role-policies", undefined, csrf, {
              roleId: values.get("roleId"),
              assignable: values.has("assignable"),
              protectedRole: values.has("protected"),
              confirmed: true,
            });
            setStatus("completed");
            reload((value) => value + 1);
          } catch (cause) {
            setStatus((cause as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <EntityPicker
          kind="role"
          name="roleId"
          title={t("roleId")}
          language={language}
        />
        <label className="checkbox">
          <input type="checkbox" name="assignable" />
          {words(language, "assignable")}
        </label>
        <label className="checkbox">
          <input type="checkbox" name="protected" />
          {words(language, "protected")}
        </label>
        <Button disabled={busy} variant="primary">
          {t("save")}
        </Button>
      </form>
      {result && (
        <ul>
          {result.items.map((row) => (
            <li key={row.roleId}>
              {row.roleId} ·{" "}
              {row.assignable ? words(language, "assignable") : "—"} ·{" "}
              {row.protectedRole ? words(language, "protected") : "—"}
            </li>
          ))}
        </ul>
      )}
      {status && (
        <p role={status === "completed" ? "status" : "alert"}>
          {status === "completed" ? t("completed") : failure(language, status)}
        </p>
      )}
    </section>
  );
}

export function RegistrationHistory({
  language,
  target,
}: {
  language: Language;
  target?: string;
}) {
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<Listing<Entry>>();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request<Listing<Entry>>(
      "registration-history?" +
        new URLSearchParams({
          page: String(page),
          ...(target ? { target } : {}),
        }),
      controller.signal,
    )
      .then(setResult)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [page, target]);
  return (
    <section className="surface action-form">
      <h2>{words(language, "history")}</h2>
      {error ? (
        <p role="alert">{failure(language, error)}</p>
      ) : result ? (
        <Records
          items={result.items}
          language={language}
          fields={["userId", "action", "before", "nickname", "date"]}
        />
      ) : (
        <p>{translate(language, "loading")}</p>
      )}
      <Pager
        page={page}
        more={result?.more}
        onPage={setPage}
        language={language}
      />
    </section>
  );
}

export function VerificationSetup({
  language,
  csrf,
}: {
  language: Language;
  csrf: string;
}) {
  type Copy = { welcome?: string; rules?: string; instructions?: string };
  type State = {
    verifyChannel?: string;
    verifyLogs?: string;
    entranceChannel?: string;
    rulesChannel?: string;
    verified?: string;
    copy?: Partial<Record<Language, Copy>>;
    preview?: {
      slot: "entrance" | "verification";
      embed: { title?: string; fields?: { name: string; value: string }[] };
    }[];
  };
  const t = (key: Message) => translate(language, key);
  const [result, setResult] = useState<State>();
  const [revision, reload] = useState(0);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [editorLanguage, selectLanguage] = useState(language);
  const [draft, setDraft] = useState<Copy>();
  const [field, setField] = useState<
    "verifyChannel" | "verifyLogs" | "entranceChannel" | "rulesChannel"
  >("verifyChannel");
  useEffect(() => {
    const controller = new AbortController();
    request<State>("verification-setup", controller.signal)
      .then(setResult)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setStatus(cause.message);
      });
    return () => controller.abort();
  }, [revision]);
  const value = draft ?? result?.copy?.[editorLanguage] ?? {};
  async function change(action: Entry) {
    if (busy || !window.confirm(words(language, "confirm"))) return;
    setBusy(true);
    setStatus("");
    try {
      await request("verification-setup", undefined, csrf, {
        ...action,
        confirmed: true,
      });
      if (action.action === "text") setDraft(undefined);
      setStatus("completed");
      reload((current) => current + 1);
    } catch (cause) {
      setStatus((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="surface action-form">
      <h2>{words(language, "setup")}</h2>
      {result && (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void change({
                action: "channel",
                field,
                id: new FormData(event.currentTarget).get("id"),
              });
            }}
          >
            <label>
              {t("channel")}
              <select
                value={field}
                onChange={(event) =>
                  setField(event.target.value as typeof field)
                }
              >
                {(
                  [
                    "verifyChannel",
                    "entranceChannel",
                    "rulesChannel",
                    "verifyLogs",
                  ] as const
                ).map((name) => (
                  <option value={name} key={name}>
                    {words(language, name)}
                  </option>
                ))}
              </select>
            </label>
            <EntityPicker
              key={field + revision}
              kind="channel"
              name="id"
              title={words(language, field)}
              initial={result[field]}
              language={language}
            />
            <Button disabled={busy}>{t("save")}</Button>
          </form>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void change({
                action: "role",
                id: new FormData(event.currentTarget).get("id"),
              });
            }}
          >
            <EntityPicker
              key={revision}
              kind="role"
              name="id"
              title={words(language, "verified")}
              initial={result.verified}
              language={language}
            />
            <Button disabled={busy}>{t("save")}</Button>
          </form>
          <div className="studio-layout">
            <div className="studio-editor">
              <label>
                {t("language")}
                <select
                  value={editorLanguage}
                  onChange={(event) => {
                    selectLanguage(event.target.value as Language);
                    setDraft(undefined);
                  }}
                >
                  {["en", "ru", "az"].map((locale) => (
                    <option key={locale} value={locale}>
                      {locale.toUpperCase()}
                    </option>
                  ))}
                </select>
              </label>
              {(["welcome", "rules", "instructions"] as const).map((key) => (
                <label key={key}>
                  {words(language, key)}
                  <textarea
                    maxLength={key === "instructions" ? 500 : 350}
                    value={value[key] ?? ""}
                    onChange={(event) =>
                      setDraft({ ...value, [key]: event.target.value })
                    }
                  />
                </label>
              ))}
              <Button
                disabled={!draft || busy}
                onClick={() =>
                  void change({
                    action: "text",
                    language: editorLanguage,
                    welcome: value.welcome ?? "",
                    rules: value.rules ?? "",
                    instructions: value.instructions ?? "",
                  })
                }
              >
                {t("save")}
              </Button>
              <Button
                disabled={
                  !!draft ||
                  busy ||
                  !result.verified ||
                  !result.verifyChannel ||
                  !result.entranceChannel ||
                  !result.rulesChannel
                }
                onClick={() =>
                  void change({ action: "publish", language: editorLanguage })
                }
              >
                {t("publish")}
              </Button>
            </div>
            <div className="announcement-preview">
              <h3>{t("preview")}</h3>
              {draft ? (
                <div className="studio-embed">
                  {[value.welcome, value.rules, value.instructions].map(
                    (text, index) => (
                      <p key={index}>{text}</p>
                    ),
                  )}
                </div>
              ) : (
                result.preview?.map(({ slot, embed }) => (
                  <div key={slot} className="studio-embed">
                    <h4>
                      {embed.title} ·{" "}
                      {words(
                        language,
                        slot === "entrance"
                          ? "entranceChannel"
                          : "verifyChannel",
                      )}
                    </h4>
                    {embed.fields?.map((field) => (
                      <div key={field.name}>
                        <strong>{field.name}</strong>
                        <p>{field.value}</p>
                      </div>
                    ))}
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
      {status && (
        <p role={status === "completed" ? "status" : "alert"}>
          {status === "completed" ? t("completed") : failure(language, status)}
        </p>
      )}
    </section>
  );
}

export function StaffDirectory({
  language,
  onSelect,
  revision = 0,
}: {
  language: Language;
  onSelect?: (id: string) => void;
  revision?: number;
}) {
  const t = (key: Message) => translate(language, key);
  const [query, setQuery] = useState("");
  const [directoryPage, setDirectoryPage] = useState(0);
  const [directoryMore, setDirectoryMore] = useState(false);
  const [invite, setInvite] = useState(false);
  const [results, setResults] = useState<People[]>();
  const [staff, select] = useState<People>();
  const [page, setPage] = useState(0);
  const [activity, setActivity] = useState<
    Listing<Entry> & { cases: number; announcements: number; temporary: number }
  >();
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request<{ items: People[]; more?: boolean }>(
      "staff-directory?" +
        new URLSearchParams(
          query ? { q: query } : { page: String(directoryPage) },
        ),
      controller.signal,
    )
      .then((value) => {
        setResults(value.items);
        setDirectoryMore(!!value.more);
        select((previous) =>
          previous
            ? (value.items.find((person) => person.id === previous.id) ??
              previous)
            : undefined,
        );
      })
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [query, directoryPage, revision]);
  useEffect(() => {
    if (!staff) return;
    const controller = new AbortController();
    request<NonNullable<typeof activity>>(
      "staff-activity?" +
        new URLSearchParams({ target: staff.id, page: String(page) }),
      controller.signal,
    )
      .then(setActivity)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [staff, page]);
  return (
    <section className="surface action-form">
      <div className="heading">
        <h2>{t("staff")}</h2>
        <Button
          type="button"
          variant="primary"
          onClick={() => {
            setInvite((open) => !open);
            if (!invite)
              document.getElementById("staff-member-search")?.focus();
            select(undefined);
            onSelect?.("");
          }}
        >
          {t(invite ? "close" : "addStaff")}
        </Button>
      </div>
      <p>{t("staffDirectoryHint")}</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(
            String(new FormData(event.currentTarget).get("q") ?? "").trim(),
          );
          setDirectoryPage(0);
          select(undefined);
          onSelect?.("");
          setError("");
        }}
      >
        <label>
          {t("playerSearch")}
          <input id="staff-member-search" name="q" maxLength={80} />
        </label>
        <Button>{t("search")}</Button>
      </form>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              {(
                [
                  "name",
                  "title",
                  "status",
                  "webAccess",
                  "botAccess",
                  "lastLogin",
                  "expiry",
                ] as const
              ).map((key) => (
                <th key={key} scope="col">
                  {t(key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {results?.map((person) => (
              <tr key={person.id}>
                <th scope="row">
                  <Button
                    type="button"
                    onClick={() => {
                      select(person);
                      onSelect?.(person.protected ? "" : person.id);
                      setPage(0);
                      setActivity(undefined);
                    }}
                  >
                    {person.avatar && (
                      <img
                        src={person.avatar}
                        alt=""
                        width={26}
                        height={26}
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <span>
                      {person.displayName}
                      {person.username && <small>@{person.username}</small>}
                    </span>
                  </Button>
                </th>
                <td>{person.account?.title ?? "—"}</td>
                <td>
                  {person.account
                    ? label(language, person.account.status)
                    : "—"}
                </td>
                <td>
                  {person.account
                    ? t(person.account.web ? "enabled" : "disabled")
                    : "—"}
                </td>
                <td>
                  {person.account
                    ? t(person.account.bot ? "enabled" : "disabled")
                    : "—"}
                </td>
                <td>
                  {person.account?.lastLoginAt
                    ? new Date(person.account.lastLoginAt).toLocaleString(
                        language,
                      )
                    : "—"}
                </td>
                <td>
                  {person.account?.expiresAt
                    ? new Date(person.account.expiresAt).toLocaleString(
                        language,
                      )
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!query && (
        <Pager
          language={language}
          page={directoryPage}
          more={directoryMore}
          onPage={setDirectoryPage}
        />
      )}
      {results?.length === 0 && <p>{t("empty")}</p>}
      {staff && (
        <>
          <h3>{staff.displayName}</h3>
          {(staff.username || staff.roles.length > 0) && (
            <p>
              {[
                staff.username && "@" + staff.username,
                ...staff.roles.map((role) => role.name),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          <p>
            {t("capability")} ·{" "}
            {staff.grants
              .map((cap) => permissionDetails(language, cap)?.name)
              .filter(Boolean)
              .join(", ") || t("noPrivileges")}
          </p>
          {activity && staff.account !== null && (
            <>
              <div className="toolbar studio-tools">
                {(["cases", "announcements", "temporary"] as const).map(
                  (key) => (
                    <span key={key}>
                      {t(key)} · {activity[key]}
                    </span>
                  ),
                )}
              </div>
              <Records
                language={language}
                fields={["action", "status", "date"]}
                items={activity.items}
              />
              <Pager
                language={language}
                page={page}
                more={activity.more}
                onPage={setPage}
              />
            </>
          )}
        </>
      )}
      {error && <p role="alert">{failure(language, error)}</p>}
    </section>
  );
}

export function MemberPermissionMatrix({
  id,
  capabilities,
  language,
  csrf,
}: {
  id: string;
  capabilities: string[];
  language: Language;
  csrf: string;
}) {
  type Policies = {
    items: { capability: string; allowed: boolean }[];
    grants: string[];
  };
  const t = (key: Message) => translate(language, key);
  const [data, setData] = useState<Policies>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [revision, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    request<Policies>("staff-member-policy?id=" + id, controller.signal)
      .then(setData)
      .catch((error: Error) => {
        if (!controller.signal.aborted) setNotice(error.message);
      });
    return () => controller.abort();
  }, [id, revision]);
  return (
    <section className="surface action-form">
      <h2>{t("memberPermissions")}</h2>
      <p>{t("permissionHint")}</p>
      {data && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>{t("capability")}</th>
                <th>{t("effectiveAccess")}</th>
                <th>{t("action")}</th>
              </tr>
            </thead>
            <tbody>
              {capabilities
                .filter((capability) => permissionDetails(language, capability))
                .map((capability) => {
                  const decision =
                    data.items.find((item) => item.capability === capability)
                      ?.allowed ?? null;
                  return (
                    <tr key={capability}>
                      <th scope="row">
                        <strong>
                          {permissionDetails(language, capability)?.name}
                        </strong>
                        <small>
                          {permissionDetails(language, capability)?.description}
                        </small>
                      </th>
                      <td>
                        {t(
                          data.grants.includes(capability)
                            ? "allowed"
                            : "denied",
                        )}
                      </td>
                      <td>
                        <div className="toolbar">
                          {([true, false, null] as const).map((allowed) => (
                            <Button
                              key={String(allowed)}
                              disabled={busy}
                              aria-pressed={decision === allowed}
                              onClick={async () => {
                                if (
                                  decision === allowed ||
                                  !window.confirm(t("confirmPolicy"))
                                )
                                  return;
                                setBusy(true);
                                setNotice("");
                                try {
                                  await request(
                                    "staff-member-policy",
                                    undefined,
                                    csrf,
                                    {
                                      id,
                                      capability,
                                      allowed,
                                      confirmed: true,
                                    },
                                  );
                                  setNotice("completed");
                                  reload((value) => value + 1);
                                } catch (error) {
                                  setNotice((error as Error).message);
                                } finally {
                                  setBusy(false);
                                }
                              }}
                            >
                              {t(
                                allowed === null
                                  ? "inheritPolicy"
                                  : allowed
                                    ? "allowed"
                                    : "denied",
                              )}
                            </Button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      )}
      {notice && (
        <p role={notice === "completed" ? "status" : "alert"}>
          {failure(language, notice)}
        </p>
      )}
    </section>
  );
}

export function ServerSettings({
  language,
  csrf,
}: {
  language: Language;
  csrf: string;
}) {
  type Settings = {
    guild: string;
    locale: string;
    playerDmActions: string[] | null;
    status: { gateway: boolean; database: boolean };
    logging: {
      categories: string[];
      policies: {
        category: string;
        enabled: boolean;
        retentionDays: number;
        language: string;
      }[];
      destinations: { category: string; channelId: string }[];
    } | null;
    announcement: { destinations: string[]; log?: string } | null;
  };
  const t = (key: Message) => translate(language, key);
  const w = (key: keyof typeof terms) => words(language, key);
  const [settings, setSettings] = useState<Settings>();
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [version, reload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    request<Settings>("settings", controller.signal)
      .then(setSettings)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setStatus(cause.message);
      });
    return () => controller.abort();
  }, [version]);
  const currentCategory = category || settings?.logging?.categories[0] || "";
  const policy = settings?.logging?.policies.find(
    (row) => row.category === currentCategory,
  );
  const destination = settings?.logging?.destinations.find(
    (row) => row.category === currentCategory,
  );
  async function save(action: Entry) {
    if (busy || !window.confirm(w("confirm"))) return;
    setBusy(true);
    setStatus("");
    try {
      await request("settings", undefined, csrf, {
        ...action,
        confirmed: true,
      });
      setStatus("completed");
      reload((value) => value + 1);
    } catch (cause) {
      setStatus((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="surface action-form">
      {settings && (
        <div className="studio-editor">
          <h2>
            {settings.guild} · {settings.locale}
          </h2>
          {settings.playerDmActions && (
            <p>
              {w("directMessages")} ·{" "}
              {settings.playerDmActions
                .map((action) => label(language, action))
                .join(", ") || "—"}
            </p>
          )}
          {settings.logging && (
            <>
              <h3>{w("logging")}</h3>
              <label>
                {t("category")}
                <select
                  value={currentCategory}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  {settings.logging.categories.map((key) => (
                    <option key={key}>{key}</option>
                  ))}
                </select>
              </label>
              <form
                key={currentCategory + version}
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  const channel = data.get("channel");
                  void save({
                    action: "logging",
                    category: currentCategory,
                    ...(channel ? { channel } : {}),
                    enabled: data.has("enabled"),
                    retentionDays: Number(data.get("retention")),
                    language: data.get("language"),
                  });
                }}
              >
                <EntityPicker
                  kind="channel"
                  name="channel"
                  title={t("channel")}
                  language={language}
                  initial={destination?.channelId}
                  optional
                />
                <label className="checkbox">
                  <input
                    type="checkbox"
                    name="enabled"
                    defaultChecked={policy?.enabled}
                  />
                  {t("enabled")}
                </label>
                <label>
                  {w("retention")}
                  <input
                    type="number"
                    min={1}
                    max={90}
                    required
                    name="retention"
                    defaultValue={policy?.retentionDays ?? 30}
                  />
                </label>
                <label>
                  {t("language")}
                  <select
                    name="language"
                    defaultValue={policy?.language ?? language}
                  >
                    {["en", "ru", "az"].map((code) => (
                      <option key={code} value={code}>
                        {code.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <Button disabled={busy}>{t("save")}</Button>
              </form>
            </>
          )}
          {settings.announcement && (
            <>
              <h3>{w("announcements")}</h3>
              <form
                key={"publish" + version}
                onSubmit={(event) => {
                  event.preventDefault();
                  const channels = String(
                    new FormData(event.currentTarget).get("channels") ?? "",
                  )
                    .split(",")
                    .map((id) => id.trim())
                    .filter(Boolean);
                  void save({ action: "announcement-channels", channels });
                }}
              >
                <label>
                  {w("announcements")}
                  <input
                    name="channels"
                    defaultValue={settings.announcement.destinations.join(", ")}
                  />
                </label>
                <Button disabled={busy}>{t("save")}</Button>
              </form>
              <form
                key={"log" + version}
                onSubmit={(event) => {
                  event.preventDefault();
                  void save({
                    action: "announcement-log",
                    channel: new FormData(event.currentTarget).get("channel"),
                  });
                }}
              >
                <EntityPicker
                  kind="channel"
                  name="channel"
                  title={w("logging")}
                  language={language}
                  initial={settings.announcement.log}
                />
                <Button disabled={busy}>{t("save")}</Button>
              </form>
            </>
          )}
        </div>
      )}
      {!settings && !status && <p>{t("loading")}</p>}
      {status && (
        <p role={status === "completed" ? "status" : "alert"}>
          {status === "completed" ? t("completed") : failure(language, status)}
        </p>
      )}
    </section>
  );
}

export function Countdown({
  date,
  language,
}: {
  date: string;
  language: Language;
}) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const tick = () =>
      setSeconds(
        Math.max(0, Math.ceil((Date.parse(date) - Date.now()) / 1000)),
      );
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [date]);
  const number = new Intl.NumberFormat(language, {
    minimumIntegerDigits: 2,
    useGrouping: false,
  });
  return (
    <time dateTime={date} title={new Date(date).toLocaleString(language)}>
      {seconds <= 0
        ? translate(language, "expired")
        : [
            Math.floor(seconds / 3600),
            Math.floor(seconds / 60) % 60,
            seconds % 60,
          ]
            .map((part) => number.format(part))
            .join(":")}
    </time>
  );
}
