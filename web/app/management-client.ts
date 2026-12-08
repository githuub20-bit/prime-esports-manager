import { label, translate, type Language } from "./messages";

export const api = "/api/v1/management/";

export async function request<T>(
  path: string,
  signal?: AbortSignal,
  csrf?: string,
  body?: unknown,
) {
  const response = await fetch(api + path, {
    signal,
    cache: "no-store",
    ...(csrf
      ? {
          method: "POST",
          headers: { "x-prime-csrf": csrf, "content-type": "application/json" },
          body: JSON.stringify(body ?? {}),
        }
      : {}),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error ?? "unavailable");
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function failure(language: Language, error: string) {
  if (error === "denied") return translate(language, "forbidden");
  const value = label(language, error);
  return value === error ? translate(language, "unavailable") : value;
}
