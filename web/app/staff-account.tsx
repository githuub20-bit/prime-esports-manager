"use client";

import { useEffect, useState } from "react";
import { Button } from "../components/ui/button";
import { failure, request } from "./management-client";
import { translate, type Language } from "./messages";
import type { StaffRole, StaffRolesData } from "./staff-roles";
import { permissionDetails } from "./permission-catalog";
import { MemberPermissionMatrix } from "./management-panels";

type Account = {
  title: string;
  status: string;
  web: boolean;
  bot: boolean;
  expiresAt: string | null;
  note: string;
  roleId: string | null;
};

export function StaffAccount({
  id,
  language,
  csrf,
  capabilities,
  onSaved,
}: {
  id: string;
  language: Language;
  csrf: string;
  capabilities: string[];
  onSaved: () => void;
}) {
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  const [account, setAccount] = useState<Account | null>();
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [roles, setRoles] = useState<StaffRole[]>([]);
  const [roleId, selectRole] = useState("");
  const [step, setStep] = useState(0);
  const [review, setReview] = useState({ web: false, bot: false, expiry: "" });
  const role = roles.find((entry) => entry.id === roleId);
  const inviting = account === null;
  const steps = ["chooseRole", "configureAccess", "reviewInvite"] as const;
  useEffect(() => {
    const controller = new AbortController();
    request<{ account: Account | null }>(
      "staff-account?id=" + id,
      controller.signal,
    )
      .then(({ account }) => {
        setAccount(account);
        selectRole(account?.roleId ?? "");
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setNotice(error.message);
      });
    request<StaffRolesData>("staff-roles", controller.signal)
      .then(({ items }) => setRoles(items))
      .catch((error: Error) => {
        if (!controller.signal.aborted) setNotice(error.message);
      });
    return () => controller.abort();
  }, [id]);
  return (
    <>
      <section className="surface action-form staff-workflow">
        <h2>{t(inviting ? "inviteStaff" : "staffAccount")}</h2>
        {inviting && (
          <ol className="invite-steps">
            {steps.map((key, index) => (
              <li key={key} aria-current={index === step ? "step" : undefined}>
                {t(key)}
              </li>
            ))}
          </ol>
        )}
        {account !== undefined && (
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const expiry = String(form.get("expiresAt") ?? "");
              if (saving) return;
              if (inviting && step < 2) {
                setReview({
                  web: form.has("web"),
                  bot: form.has("bot"),
                  expiry,
                });
                setStep(step + 1);
                return;
              }
              if (!window.confirm(t("confirmPolicy"))) return;
              const values = {
                title: String(form.get("title")),
                status: String(form.get("status")),
                web: form.has("web"),
                bot: form.has("bot"),
                note: String(form.get("note")),
                roleId: String(form.get("roleId") ?? "") || null,
                expiresAt: expiry ? new Date(expiry).toISOString() : null,
              };
              setSaving(true);
              setNotice("");
              try {
                await request("staff-account", undefined, csrf, {
                  id,
                  ...values,
                  confirmed: true,
                });
                setAccount(values);
                onSaved();
                setNotice("completed");
              } catch (error) {
                setNotice((error as Error).message);
              } finally {
                setSaving(false);
              }
            }}
          >
            <fieldset
              hidden={inviting && step !== 0}
              className="workflow-fields"
            >
              <label>
                {t("title")}
                <input
                  name="title"
                  defaultValue={account?.title ?? "Staff"}
                  required
                  maxLength={60}
                />
              </label>
              <label>
                {t("staffRoles")}
                <select
                  name="roleId"
                  value={roleId}
                  onChange={(event) => selectRole(event.target.value)}
                >
                  <option value="">{t("demoStaff")}</option>
                  {roles.map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="workflow-hint">
                {role?.description || (!role ? t("noPrivileges") : "")}
              </p>
            </fieldset>
            <fieldset
              hidden={inviting && step !== 1}
              className="workflow-fields"
            >
              {!inviting && (
                <label>
                  {t("status")}
                  <select
                    name="status"
                    defaultValue={account?.status ?? "invited"}
                  >
                    {(
                      ["invited", "active", "suspended", "revoked"] as const
                    ).map((value) => (
                      <option value={value} key={value}>
                        {t(value)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {inviting && (
                <input type="hidden" name="status" value="invited" />
              )}
              <label className="checkbox workflow-switch">
                <input
                  type="checkbox"
                  role="switch"
                  name="web"
                  defaultChecked={account?.web}
                />
                {t("webAccess")}
              </label>
              <label className="checkbox workflow-switch">
                <input
                  type="checkbox"
                  role="switch"
                  name="bot"
                  defaultChecked={account?.bot}
                />
                {t("botAccess")}
              </label>
              <label>
                {t("expiry")}
                <input
                  name="expiresAt"
                  type="datetime-local"
                  defaultValue={
                    account?.expiresAt
                      ? new Date(
                          Date.parse(account.expiresAt) -
                            new Date(account.expiresAt).getTimezoneOffset() *
                              60_000,
                        )
                          .toISOString()
                          .slice(0, 16)
                      : ""
                  }
                />
              </label>
              <label>
                {t("staffNote")}
                <textarea
                  name="note"
                  maxLength={500}
                  defaultValue={account?.note}
                />
              </label>
            </fieldset>
            {inviting && step === 2 && (
              <div className="invite-review">
                <strong>{role?.name || t("demoStaff")}</strong>
                <dl>
                  <dt>{t("webAccess")}</dt>
                  <dd>{t(review.web ? "enabled" : "disabled")}</dd>
                  <dt>{t("botAccess")}</dt>
                  <dd>{t(review.bot ? "enabled" : "disabled")}</dd>
                  {review.expiry && (
                    <>
                      <dt>{t("expiry")}</dt>
                      <dd>
                        {new Date(review.expiry).toLocaleString(language)}
                      </dd>
                    </>
                  )}
                </dl>
                {role?.grants.length ? (
                  <ul>
                    {role.grants.map((cap) => {
                      const permission = permissionDetails(language, cap);
                      return permission && <li key={cap}>{permission.name}</li>;
                    })}
                  </ul>
                ) : (
                  <p>{t("noPrivileges")}</p>
                )}
              </div>
            )}
            <div className="toolbar workflow-actions">
              {inviting && step > 0 && (
                <Button type="button" onClick={() => setStep(step - 1)}>
                  {t("previous")}
                </Button>
              )}
              <Button variant="primary" disabled={saving}>
                {t(inviting ? (step < 2 ? "next" : "inviteStaff") : "save")}
              </Button>
            </div>
          </form>
        )}
        {notice && (
          <p role={notice === "completed" ? "status" : "alert"}>
            {failure(language, notice)}
          </p>
        )}
      </section>
      {account && capabilities.length > 0 && (
        <MemberPermissionMatrix
          id={id}
          capabilities={capabilities}
          language={language}
          csrf={csrf}
        />
      )}
    </>
  );
}
