"use client";

import { useId, useState } from "react";
import { Button } from "../components/ui/button";
import { failure, request } from "./management-client";
import { translate, type Language } from "./messages";

export function EntityPicker({
  kind,
  name,
  title,
  language,
  initial = "",
  optional = false,
}: {
  kind: "member" | "channel" | "role";
  name: string;
  title: string;
  language: Language;
  initial?: string;
  optional?: boolean;
}) {
  const id = useId();
  const [value, setValue] = useState(initial);
  const [items, setItems] =
    useState<{ id: string; name: string; avatar?: string }[]>();
  const [picked, setPicked] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="entity-picker">
      {picked ? (
        <div className="toolbar" aria-live="polite">
          <input type="hidden" name={name} value={value} />
          <strong>{picked}</strong>
          <Button
            type="button"
            onClick={() => {
              setPicked(undefined);
              setValue("");
            }}
          >
            {translate(language, "clear")}
          </Button>
        </div>
      ) : (
        <label>
          {title}
          <input
            name={name}
            required={!optional}
            pattern="[1-9][0-9]{16,19}"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
      )}
      <div className="toolbar">
        <input
          id={id}
          aria-label={translate(language, "search") + " · " + title}
          maxLength={80}
          placeholder={translate(language, "search")}
        />
        <Button
          type="button"
          disabled={busy}
          onClick={async () => {
            const q =
              (document.getElementById(id) as HTMLInputElement | null)?.value ??
              "";
            setBusy(true);
            setError("");
            try {
              setItems(
                await request("select?" + new URLSearchParams({ kind, q })),
              );
            } catch (cause) {
              setError((cause as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {translate(language, "search")}
        </Button>
      </div>
      {items && (
        <div className="entity-options">
          {items.length ? (
            items.map((entry) => (
              <Button
                key={entry.id}
                type="button"
                onClick={() => {
                  setValue(entry.id);
                  setPicked(entry.name);
                  setItems(undefined);
                }}
              >
                {entry.avatar && (
                  <img
                    src={entry.avatar}
                    alt=""
                    width={20}
                    height={20}
                    referrerPolicy="no-referrer"
                  />
                )}
                {entry.name}
              </Button>
            ))
          ) : (
            <span>{translate(language, "empty")}</span>
          )}
        </div>
      )}
      {error && <p role="alert">{failure(language, error)}</p>}
    </div>
  );
}
