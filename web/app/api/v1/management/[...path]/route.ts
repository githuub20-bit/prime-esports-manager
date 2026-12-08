const prefix = "/api/v1/management/";

async function proxy(
  request: Request,
  context: RouteContext<"/api/v1/management/[...path]">,
) {
  const origin = process.env.MANAGEMENT_BACKEND_ORIGIN;
  const proxySecret = process.env.MANAGEMENT_PROXY_SECRET;
  const { path } = await context.params;
  const error = (status: number, code: string) =>
    Response.json(
      { error: code },
      { status, headers: { "Cache-Control": "no-store" } },
    );
  if (!origin || !proxySecret) return error(503, "unavailable");
  if (!path.every((part) => /^(?:[a-z][a-z0-9-]*|[1-9]\d{16,19})$/.test(part)))
    return error(404, "missing");
  try {
    const base = new URL(origin);
    if (
      base.origin !== origin ||
      (base.protocol !== "https:" &&
        !(
          base.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)
        ))
    )
      return error(503, "unavailable");
    const url = new URL(
      prefix + path.join("/") + new URL(request.url).search,
      base,
    );
    const headers = new Headers({ "x-prime-proxy": proxySecret });
    for (const name of ["cookie", "origin", "content-type", "x-prime-csrf"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    if (process.env.VERCEL === "1") {
      const ip = request.headers
        .get("x-vercel-forwarded-for")
        ?.split(",")[0]
        ?.trim();
      if (ip) headers.set("x-prime-client", ip);
    }
    let body: ArrayBuffer | undefined;
    if (request.method === "POST" && request.body) {
      const reader = request.body.getReader();
      const studio =
        path.length === 1 &&
        ["announcements", "announcement-template"].includes(path[0]);
      const bounded = new Uint8Array(studio ? 384 * 1024 : 16384);
      let length = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (length + value.length > bounded.length) {
          await reader.cancel();
          return error(413, "invalid");
        }
        bounded.set(value, length);
        length += value.length;
      }
      body = bounded.buffer.slice(0, length);
    }
    const upstream = await fetch(url, {
      method: request.method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const outgoing = new Headers({ "Cache-Control": "no-store" });
    for (const name of [
      "content-type",
      "content-disposition",
      "location",
      "x-request-id",
      "referrer-policy",
      "content-security-policy",
      "x-content-type-options",
    ]) {
      const value = upstream.headers.get(name);
      if (value) outgoing.set(name, value);
    }
    for (const cookie of upstream.headers.getSetCookie())
      outgoing.append("set-cookie", cookie);
    return new Response(upstream.body, {
      status: upstream.status,
      headers: outgoing,
    });
  } catch {
    return error(503, "unavailable");
  }
}

export { proxy as GET, proxy as POST };
