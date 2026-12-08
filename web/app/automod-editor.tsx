"use client";

import { useEffect, useState } from "react";
import { Button } from "../components/ui/button";
import { failure, request } from "./management-client";
import { label, translate, type Language } from "./messages";

type Value = string | number | boolean | Value[] | { [name: string]: Value };
type Policy = { [name: string]: Value };
type Incident = {
  id: string;
  userId: string;
  channelId: string;
  severity: number;
  action: string;
  review: string;
  status: string;
  createdAt: string;
  evidence: string | null;
  caseNumber?: string;
  matches: { category: string; severity: number; action: string }[];
};
const capabilities: Record<string, string> = {
  rules: "rules",
  words: "words",
  language: "language",
  spam: "rules",
  links: "rules",
  mentions: "rules",
  punishment: "punishment",
  channels: "rules",
  exemptions: "exemptions",
  settings: "rules",
};
const names: Record<string, [string, string, string]> = {
  rules: ["Rules", "Правила", "Qaydalar"],
  words: ["Prohibited words", "Запрещённые слова", "Qadağan olunmuş sözlər"],
  language: ["Language protection", "Языковая защита", "Dil mühafizəsi"],
  spam: ["Spam and flood", "Спам и флуд", "Spam və flud"],
  links: ["Links and advertising", "Ссылки и реклама", "Keçidlər və reklam"],
  mentions: ["Mentions", "Упоминания", "Qeydlər"],
  punishment: ["Escalation", "Эскалация", "Cəzanın artırılması"],
  channels: ["Channels", "Каналы", "Kanallar"],
  exemptions: ["Exemptions", "Исключения", "İstisnalar"],
  settings: [
    "Retention and reminders",
    "Хранение и напоминания",
    "Saxlama və xatırlatmalar",
  ],
  incident: ["Incidents", "Инциденты", "Hadisələr"],
  evidence: ["View evidence", "Открыть доказательства", "Sübutlara bax"],
  statistics: [
    "Incident statistics",
    "Статистика инцидентов",
    "Hadisə statistikası",
  ],
  positive: [
    "Confirm violation",
    "Подтвердить нарушение",
    "Pozuntunu təsdiqlə",
  ],
  falsePositive: [
    "Mark false positive",
    "Ложное срабатывание",
    "Yanlış aşkarlanma kimi qeyd et",
  ],
  add: ["Add entry", "Добавить запись", "Qeyd əlavə et"],
  remove: ["Remove entry", "Удалить запись", "Qeydi sil"],
  key: ["Discord ID", "ID Discord", "Discord ID-si"],
  threshold: ["Threshold", "Порог", "Hədd"],
  term: ["Term", "Слово", "Söz"],
  kind: ["Type", "Тип", "Növ"],
  severity: ["Severity", "Тяжесть", "Ağırlıq"],
  seconds: ["Seconds", "Секунды", "Saniyə"],
  days: ["Days", "Дни", "Günlər"],
  evidenceDays: [
    "Evidence retention (days)",
    "Срок хранения доказательств (дни)",
    "Sübutların saxlanma müddəti (gün)",
  ],
  today: ["Today", "Сегодня", "Bu gün"],
  week: ["Last 7 days", "За 7 дней", "Son 7 gün"],
  month: ["Last 30 days", "За 30 дней", "Son 30 gün"],
  steps: ["Escalation steps", "Ступени эскалации", "Cəza mərhələləri"],
  global: ["Global", "Общие", "Ümumi"],
};
const actions = [
  "log",
  "channel",
  "dm",
  "delete",
  "warn",
  "delete-warn",
  "timeout",
  "delete-timeout",
  "review",
];
const wordKinds = [
  "profanity",
  "insult",
  "harassment",
  "discrimination",
  "explicit",
  "custom",
];
const emptyExemption = () => ({
  users: [],
  roles: [],
  channels: [],
  categories: [],
  terms: [],
});
const object = (value: Value | undefined): value is Policy =>
  !!value && typeof value === "object" && !Array.isArray(value);

function Fields({
  value,
  field,
  change,
  name,
}: {
  value: Value;
  field: string;
  change: (value: Value) => void;
  name: (key: string) => string;
}) {
  const [key, setKey] = useState("");
  if (Array.isArray(value)) {
    if (["steps", "punishment", "words"].includes(field)) {
      const sample: Value =
        field === "words"
          ? {
              term: "",
              language: "en",
              kind: "custom",
              enabled: true,
              severity: 1,
            }
          : field === "steps"
            ? { count: 2, action: "warn", seconds: 60 }
            : { days: 30, steps: [{ count: 2, action: "warn", seconds: 60 }] };
      return (
        <fieldset>
          <legend>{name(field)}</legend>
          {value.map((item, index) => (
            <div key={index}>
              <Fields
                value={item}
                field={String(index + 1)}
                name={name}
                change={(next) =>
                  change(value.map((entry, i) => (i === index ? next : entry)))
                }
              />
              <Button
                onClick={() => change(value.filter((_, i) => i !== index))}
              >
                {name("remove")}
              </Button>
            </div>
          ))}
          <Button onClick={() => change([...value, sample])}>
            {name("add")}
          </Button>
        </fieldset>
      );
    }
    return (
      <label>
        {name(field)}
        <input
          value={value.join(", ")}
          onChange={(event) =>
            change(
              event.target.value.split(",").map((entry) => entry.trimStart()),
            )
          }
          onBlur={() =>
            change(value.map((entry) => String(entry).trim()).filter(Boolean))
          }
        />
      </label>
    );
  }
  if (object(value)) {
    const mapDefault =
      field === "reminderChannels" || field === "reminderUsers" ? 60 : "en";
    const mapping =
      ["channels", "reminderChannels", "reminderUsers"].includes(field) &&
      !("include" in value);
    return (
      <fieldset>
        <legend>{name(field)}</legend>
        {Object.entries(value).map(([entry, current]) => (
          <div key={entry}>
            <Fields
              value={current}
              field={entry}
              name={name}
              change={(next) => change({ ...value, [entry]: next })}
            />
            {mapping && (
              <Button
                onClick={() =>
                  change(
                    Object.fromEntries(
                      Object.entries(value).filter(([id]) => id !== entry),
                    ),
                  )
                }
              >
                {name("remove")}
              </Button>
            )}
          </div>
        ))}
        {mapping && (
          <div className="toolbar">
            <label>
              {name("key")}
              <input
                value={key}
                onChange={(event) => setKey(event.target.value)}
              />
            </label>
            <Button
              disabled={!/^[1-9]\d{16,19}$/.test(key) || key in value}
              onClick={() => {
                change({ ...value, [key]: mapDefault });
                setKey("");
              }}
            >
              {name("add")}
            </Button>
          </div>
        )}
        {field === "exemptions" && (
          <div className="toolbar">
            {["words", "language", "spam", "links", "mentions"]
              .filter((entry) => !(entry in value))
              .map((entry) => (
                <Button
                  key={entry}
                  onClick={() =>
                    change({ ...value, [entry]: emptyExemption() })
                  }
                >
                  {name("add")} · {name(entry)}
                </Button>
              ))}
          </div>
        )}
        {field === "settings" && !("reminderText" in value) && (
          <Button
            onClick={() =>
              change({ ...value, reminderText: { en: "", ru: "", az: "" } })
            }
          >
            {name("add")} · {name("reminderText")}
          </Button>
        )}
      </fieldset>
    );
  }
  if (typeof value === "boolean")
    return (
      <label className="checkbox">
        <input
          type="checkbox"
          checked={value}
          onChange={(event) => change(event.target.checked)}
        />
        {name(field)}
      </label>
    );
  const choices =
    field === "action"
      ? actions
      : field === "kind"
        ? wordKinds
        : field === "language" ||
            (/^[1-9]\d{16,19}$/.test(field) && typeof value === "string")
          ? ["en", "ru", "az"]
          : [];
  return (
    <label>
      {name(field)}
      {choices.length ? (
        <select
          value={String(value)}
          onChange={(event) => change(event.target.value)}
        >
          {choices.map((choice) => (
            <option key={choice} value={choice}>
              {name(choice)}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={typeof value === "number" ? "number" : "text"}
          step="any"
          value={value}
          onChange={(event) =>
            change(
              typeof value === "number"
                ? Number(event.target.value)
                : event.target.value,
            )
          }
        />
      )}
    </label>
  );
}

export function AutoModerationEditor({
  language,
  policy,
  revision,
  grants,
  csrf,
  refresh,
}: {
  language: Language;
  policy: Policy;
  revision: number;
  grants: string[];
  csrf: string;
  refresh: () => void;
}) {
  const index = { en: 0, ru: 1, az: 2 }[language];
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const name = (key: string) => names[key]?.[index] ?? label(language, key);
  const allowed = (key: string) => grants.includes("automod." + key);
  const editable = Object.keys(capabilities).filter((name) =>
    allowed(capabilities[name]),
  );
  const [section, setSection] = useState(editable[0] ?? "");
  const [edited, edit] = useState<Value>();
  const [query, setQuery] = useState("");
  const [dictionary, setDictionary] = useState("");
  const [page, setPage] = useState(0);
  const [incidentPage, setIncidentPage] = useState(0);
  const [incidents, setIncidents] = useState<{
    items: Incident[];
    more: boolean;
  }>();
  const [detail, setDetail] = useState<Incident>();
  const [stats, setStats] = useState<Record<string, unknown>>();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const history = allowed("history");
  useEffect(() => {
    const controller = new AbortController();
    request<Record<string, unknown>>("automod/stats", controller.signal)
      .then(setStats)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [reload]);
  useEffect(() => {
    if (!history) return;
    const controller = new AbortController();
    request<{ items: Incident[]; more: boolean }>(
      "automod/incidents?page=" + incidentPage,
      controller.signal,
    )
      .then(setIncidents)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [history, incidentPage, reload]);
  async function work(callback: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await callback();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const value = edited ?? policy[section];
  const words = section === "words" && Array.isArray(value) ? value : undefined;
  const matching = words
    ?.map((item, index) => ({ item, index }))
    .filter(
      ({ item }) =>
        object(item) &&
        (!dictionary || item.language === dictionary) &&
        String(item.term)
          .toLocaleLowerCase()
          .includes(query.toLocaleLowerCase()),
    );
  return (
    <section className="surface action-form">
      <h2>{t("automod")}</h2>
      {error && <p role="alert">{failure(language, error)}</p>}
      {stats && (
        <div className="toolbar studio-tools">
          <strong>{name("statistics")}</strong>
          {[
            "today",
            "week",
            "month",
            "falsePositive",
            "warned",
            "timedOut",
          ].map((key) => (
            <span key={key}>
              {name(key)} ·{" "}
              {new Intl.NumberFormat(language).format(Number(stats[key] ?? 0))}
            </span>
          ))}
        </div>
      )}
      {!!editable.length && (
        <div className="studio-editor">
          <label>
            {t("category")}
            <select
              value={section}
              onChange={(event) => {
                setSection(event.target.value);
                edit(undefined);
                setPage(0);
              }}
            >
              {editable.map((key) => (
                <option key={key} value={key}>
                  {name(key)}
                </option>
              ))}
            </select>
          </label>
          {words && matching ? (
            <>
              <div className="toolbar studio-tools">
                <label>
                  {t("search")}
                  <input
                    value={query}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setPage(0);
                    }}
                  />
                </label>
                <label>
                  {t("language")}
                  <select
                    value={dictionary}
                    onChange={(event) => {
                      setDictionary(event.target.value);
                      setPage(0);
                    }}
                  >
                    {["", "en", "ru", "az"].map((code) => (
                      <option key={code} value={code}>
                        {code.toUpperCase() || "—"}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  disabled={words.length >= 500}
                  onClick={() => {
                    edit([
                      {
                        term: "",
                        language: dictionary || "en",
                        enabled: true,
                        severity: 1,
                        kind: "custom",
                      },
                      ...words,
                    ]);
                    setQuery("");
                    setPage(0);
                  }}
                >
                  {name("add")}
                </Button>
              </div>
              {matching
                .slice(page * 6, (page + 1) * 6)
                .map(({ item, index }) => (
                  <div key={index}>
                    <Fields
                      name={name}
                      field={String(index + 1)}
                      value={item}
                      change={(next) =>
                        edit(
                          words.map((word, position) =>
                            position === index ? next : word,
                          ),
                        )
                      }
                    />
                    <Button
                      onClick={() => {
                        edit(words.filter((_, position) => position !== index));
                        setPage(0);
                      }}
                    >
                      {name("remove")}
                    </Button>
                  </div>
                ))}
              <div className="toolbar">
                <Button disabled={!page} onClick={() => setPage(page - 1)}>
                  {t("previous")}
                </Button>
                <Button
                  disabled={(page + 1) * 6 >= matching.length}
                  onClick={() => setPage(page + 1)}
                >
                  {t("next")}
                </Button>
              </div>
            </>
          ) : (
            value !== undefined && (
              <Fields name={name} field={section} value={value} change={edit} />
            )
          )}
          <Button
            variant="primary"
            disabled={edited === undefined || busy}
            onClick={() =>
              void work(async () => {
                await request("automod/policy", undefined, csrf, {
                  revision,
                  section,
                  value: edited,
                });
                edit(undefined);
                refresh();
              })
            }
          >
            {t("save")}
          </Button>
        </div>
      )}
      {history && (
        <section>
          <h3>{name("incident")}</h3>
          {!incidents ? (
            <p>{t("loading")}</p>
          ) : incidents.items.length === 0 ? (
            <p>{t("empty")}</p>
          ) : (
            <ul>
              {incidents.items.map((incident) => (
                <li key={incident.id}>
                  <Button
                    onClick={() => {
                      setDetail(incident);
                      setNote("");
                    }}
                  >
                    {new Date(incident.createdAt).toLocaleString(language)} ·{" "}
                    {name(incident.action)} · {incident.userId}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="toolbar">
            <Button
              disabled={!incidentPage}
              onClick={() => setIncidentPage(incidentPage - 1)}
            >
              {t("previous")}
            </Button>
            <Button
              disabled={!incidents?.more}
              onClick={() => setIncidentPage(incidentPage + 1)}
            >
              {t("next")}
            </Button>
          </div>
          {detail && (
            <section className="studio-tools">
              <h3>{detail.id}</h3>
              <p>
                {detail.userId} · {detail.channelId} · {name(detail.status)} ·{" "}
                {name(detail.review)}{" "}
                {detail.caseNumber && " · #" + detail.caseNumber}
              </p>
              <ul>
                {detail.matches.map((match, index) => (
                  <li key={index}>
                    {name(match.category)} · {name(match.action)} ·{" "}
                    {match.severity}
                  </li>
                ))}
              </ul>
              {allowed("evidence") && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    void work(async () => {
                      const result = await request<{ items: Incident[] }>(
                        "automod/incidents?id=" + detail.id + "&evidence=true",
                      );
                      if (!result.items[0]) throw new Error("missing");
                      setDetail(result.items[0]);
                    })
                  }
                >
                  {name("evidence")}
                </Button>
              )}
              {detail.evidence && (
                <pre className="studio-evidence">{detail.evidence}</pre>
              )}
              {allowed("review") && (
                <div className="toolbar">
                  <label>
                    {t("reason")}
                    <input
                      maxLength={400}
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                    />
                  </label>
                  {(["confirmed", "false-positive"] as const).map(
                    (decision) => (
                      <Button
                        key={decision}
                        disabled={busy}
                        onClick={() =>
                          void work(async () => {
                            await request("automod/review", undefined, csrf, {
                              id: detail.id,
                              decision,
                              note,
                            });
                            setDetail(undefined);
                            setReload((value) => value + 1);
                          })
                        }
                      >
                        {name(
                          decision === "confirmed"
                            ? "positive"
                            : "falsePositive",
                        )}
                      </Button>
                    ),
                  )}
                </div>
              )}
            </section>
          )}
        </section>
      )}
    </section>
  );
}
