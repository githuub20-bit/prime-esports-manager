"use client";

import { permissionDetails } from "./permission-catalog";
import { useEffect, useState } from "react";
import { Button } from "../components/ui/button";
import { failure, request } from "./management-client";
import { translate, type Language } from "./messages";

export type StaffRole = {
  id: string;
  name: string;
  description: string;
  color: string;
  grants: string[];
  members?: number;
};
export type StaffRolesData = { items: StaffRole[]; capabilities: string[] };

export function StaffRoles({
  language,
  csrf,
}: {
  language: Language;
  csrf: string;
}) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const [data, setData] = useState<StaffRolesData>();
  const [selected, select] = useState("");
  const [query, search] = useState("");
  const [permissionQuery, searchPermission] = useState("");
  const [tab, setTab] = useState<"general" | "permissions">("general");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    request<StaffRolesData>("staff-roles", controller.signal)
      .then(setData)
      .catch((error: Error) => {
        if (!controller.signal.aborted) setNotice(error.message);
      });
    return () => controller.abort();
  }, [revision]);
  const role = data?.items.find((entry) => entry.id === selected);
  const grouped = new Map<
    string,
    { id: string; name: string; description: string; matches: boolean }[]
  >();
  const term = permissionQuery.trim().toLocaleLowerCase(language);
  for (const id of data?.capabilities ?? []) {
    const permission = permissionDetails(language, id);
    if (!permission) continue;
    const group = grouped.get(permission.group) ?? [];
    group.push({
      id,
      ...permission,
      matches: [permission.name, permission.description, permission.group].some(
        (value) => value.toLocaleLowerCase(language).includes(term),
      ),
    });
    grouped.set(permission.group, group);
  }
  async function save(body: object) {
    if (busy || !window.confirm(t("confirmPolicy"))) return;
    setBusy(true);
    setNotice("");
    try {
      await request("staff-roles", undefined, csrf, {
        ...body,
        confirmed: true,
      });
      setNotice("completed");
      refresh((value) => value + 1);
    } catch (error) {
      setNotice((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="studio-workspace surface">
      <div className="studio-index">
        <div className="heading">
          <h2>{t("staffRoles")}</h2>
          <Button onClick={() => select("")}>{t("studioCreate")}</Button>
        </div>
        <input
          type="search"
          value={query}
          onChange={(event) => search(event.target.value)}
          aria-label={t("search")}
        />
        <ul>
          {data?.items
            .filter((entry) =>
              entry.name.toLowerCase().includes(query.toLowerCase()),
            )
            .map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  aria-pressed={selected === entry.id}
                  onClick={() => select(entry.id)}
                >
                  <span
                    className="role-dot"
                    style={{ backgroundColor: entry.color }}
                    aria-hidden="true"
                  />
                  {entry.name}
                </button>
              </li>
            ))}
        </ul>
      </div>
      <div className="studio-inspector">
        {data && (
          <form
            key={selected + revision}
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void save({
                action: "save",
                ...(role ? { id: role.id } : {}),
                name: form.get("name"),
                description: form.get("description"),
                color: form.get("color"),
                grants: form.getAll("capability"),
              });
            }}
          >
            <div className="toolbar channel-tabs">
              <Button
                type="button"
                aria-pressed={tab === "general"}
                onClick={() => setTab("general")}
              >
                {t("generalTab")}
              </Button>
              <Button
                type="button"
                aria-pressed={tab === "permissions"}
                onClick={() => setTab("permissions")}
              >
                {t("memberPermissions")}
              </Button>
            </div>
            <div className="workflow-fields" hidden={tab !== "general"}>
              <label>
                {t("name")}
                <input
                  name="name"
                  defaultValue={role?.name}
                  required
                  maxLength={60}
                />
              </label>
              <label>
                {t("description")}
                <textarea
                  name="description"
                  defaultValue={role?.description}
                  maxLength={250}
                />
              </label>
              <label>
                {t("color")}
                <input
                  type="color"
                  name="color"
                  defaultValue={role?.color ?? "#a99bff"}
                />
              </label>
            </div>
            <fieldset
              className="studio-permissions"
              hidden={tab !== "permissions"}
            >
              <legend>{t("capability")}</legend>
              <input
                type="search"
                value={permissionQuery}
                onChange={(event) => searchPermission(event.target.value)}
                aria-label={t("search")}
                placeholder={t("search")}
              />
              {[...grouped].map(([name, entries]) => (
                <details
                  key={name}
                  className="permission-group"
                  open
                  hidden={!entries.some((entry) => entry.matches)}
                >
                  <summary>{name}</summary>
                  {entries.map(({ id, name, description, matches }) => (
                    <label
                      className="checkbox permission-option"
                      hidden={!matches}
                      key={id}
                    >
                      <input
                        type="checkbox"
                        name="capability"
                        value={id}
                        defaultChecked={role?.grants.includes(id)}
                      />
                      <span>
                        <strong>{name}</strong>
                        <small>{description}</small>
                      </span>
                    </label>
                  ))}
                </details>
              ))}
              {![...grouped.values()].some((rows) =>
                rows.some((row) => row.matches),
              ) && <p>{t("empty")}</p>}
            </fieldset>
            <div className="toolbar">
              <Button variant="primary" disabled={busy}>
                {t("save")}
              </Button>
              {role && (
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void save({
                      action: "save",
                      name: role.name + " (2)",
                      description: role.description,
                      color: role.color,
                      grants: role.grants,
                    })
                  }
                >
                  {t("studioClone")}
                </Button>
              )}
              {role && (
                <Button
                  type="button"
                  disabled={busy || !!role.members}
                  onClick={() => void save({ action: "delete", id: role.id })}
                >
                  {t("studioDelete")}
                </Button>
              )}
            </div>
            {role?.members !== undefined && (
              <p>
                {t("members")} · {role.members}
              </p>
            )}
          </form>
        )}
        {notice && (
          <p role={notice === "completed" ? "status" : "alert"}>
            {failure(language, notice)}
          </p>
        )}
      </div>
    </section>
  );
}
