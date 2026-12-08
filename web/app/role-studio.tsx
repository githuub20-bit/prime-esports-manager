"use client";

import { useState } from "react";
import { Button } from "../components/ui/button";
import { failure, request } from "./management-client";
import { translate, type Language } from "./messages";

const permissions = [
  "ViewChannel",
  "SendMessages",
  "ReadMessageHistory",
  "AddReactions",
  "AttachFiles",
  "Connect",
  "Speak",
  "UseApplicationCommands",
] as const;

export type StudioRole = {
  id: string;
  name: string;
  color: string;
  position: number;
  managed?: boolean;
  hoist?: boolean;
  mentionable?: boolean;
  permissions?: string[];
};

export function RoleStudio({
  roles,
  owner,
  language,
  csrf,
  refresh,
}: {
  roles: StudioRole[];
  owner: boolean;
  language: Language;
  csrf: string;
  refresh: () => void;
}) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const [selected, select] = useState<string>();
  const [action, setAction] = useState("create");
  const [position, setPosition] = useState<number>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const role = roles.find((entry) => entry.id === selected);
  const editable = owner && !role?.managed;
  const metadata = action === "create" || action === "edit";

  return (
    <section className="studio-workspace surface">
      <div className="studio-index">
        <div className="heading">
          <h2>{t("roleStudio")}</h2>
          {owner && (
            <Button
              onClick={() => {
                select(undefined);
                setAction("create");
                setNotice("");
              }}
            >
              {t("studioCreate")}
            </Button>
          )}
        </div>
        <ul>
          {roles.map((entry) => (
            <li
              key={entry.id}
              draggable={owner && !entry.managed}
              onDragStart={(event) =>
                event.dataTransfer.setData("text/prime-role", entry.id)
              }
              onDragOver={(event) => {
                if (
                  owner &&
                  !entry.managed &&
                  event.dataTransfer.types.includes("text/prime-role")
                )
                  event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                const id = event.dataTransfer.getData("text/prime-role");
                if (
                  !owner ||
                  id === entry.id ||
                  !roles.some((item) => item.id === id && !item.managed)
                )
                  return;
                select(id);
                setAction("position");
                setPosition(entry.position);
                setNotice("");
              }}
            >
              <button
                type="button"
                aria-pressed={selected === entry.id}
                onClick={() => {
                  select(entry.id);
                  setAction("edit");
                  setPosition(undefined);
                  setNotice("");
                }}
              >
                <span
                  aria-hidden="true"
                  className="role-dot"
                  style={{
                    background: /^#[a-f0-9]{6}$/i.test(entry.color)
                      ? entry.color
                      : undefined,
                  }}
                />
                {entry.name}
                <small>{entry.position}</small>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="studio-inspector">
        {role && (
          <div>
            <h3>{role.name}</h3>
            <p>{role.permissions?.join(", ") || "—"}</p>
          </div>
        )}
        {editable && (
          <form
            key={(selected ?? "new") + action + (position ?? "")}
            onSubmit={async (event) => {
              event.preventDefault();
              if (busy || !window.confirm(t("studioConfirm"))) return;
              const fields = new FormData(event.currentTarget);
              setBusy(true);
              setNotice("");
              try {
                await request("role", undefined, csrf, {
                  action,
                  id: crypto.randomUUID(),
                  confirmed: true,
                  reason: fields.get("reason"),
                  ...(role ? { target: role.id } : {}),
                  ...(metadata
                    ? {
                        name: fields.get("name"),
                        color: fields.get("color"),
                        hoist: fields.has("hoist"),
                        mentionable: fields.has("mentionable"),
                        permissions: fields.getAll("permission"),
                      }
                    : {}),
                  ...(action === "position"
                    ? { position: Number(fields.get("position")) }
                    : {}),
                });
                if (action === "delete") {
                  select(undefined);
                  setAction("create");
                }
                setNotice("completed");
                refresh();
              } catch (error) {
                setNotice((error as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {role && (
              <label>
                {t("action")}
                <select
                  value={action}
                  onChange={(event) => setAction(event.target.value)}
                >
                  <option value="edit">{t("studioEdit")}</option>
                  <option value="clone">{t("studioClone")}</option>
                  <option value="delete">{t("studioDelete")}</option>
                  <option value="position">{t("position")}</option>
                </select>
              </label>
            )}
            {metadata && (
              <>
                <label>
                  {t("name")}
                  <input
                    name="name"
                    required
                    maxLength={100}
                    defaultValue={role?.name}
                  />
                </label>
                <label>
                  {t("color")}
                  <input
                    name="color"
                    type="color"
                    defaultValue={role?.color ?? "#a99bff"}
                  />
                </label>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    name="hoist"
                    defaultChecked={role?.hoist}
                  />
                  {t("roleHoist")}
                </label>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    name="mentionable"
                    defaultChecked={role?.mentionable}
                  />
                  {t("roleMentionable")}
                </label>
                <fieldset className="studio-permissions">
                  <legend>{t("memberPermissions")}</legend>
                  {permissions.map((permission) => (
                    <label className="checkbox" key={permission}>
                      <input
                        type="checkbox"
                        name="permission"
                        value={permission}
                        defaultChecked={role?.permissions?.includes(permission)}
                      />
                      {permission}
                    </label>
                  ))}
                </fieldset>
              </>
            )}
            {action === "position" && (
              <label>
                {t("position")}
                <input
                  type="number"
                  min={1}
                  max={249}
                  required
                  name="position"
                  defaultValue={position ?? role?.position}
                />
              </label>
            )}
            <label>
              {t("reason")}
              <input name="reason" required minLength={5} maxLength={400} />
            </label>
            <Button variant="primary" disabled={busy}>
              {t("save")}
            </Button>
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
