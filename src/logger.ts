import pino from "pino";

export function createLogger(level = "info") {
  return pino({
    level,
    base: { service: "prime-esports-manager" },
    redact: {
      paths: [
        "token",
        "authorization",
        "uri",
        "password",
        "req.headers.authorization",
      ],
      remove: true,
    },
  });
}

// External exceptions can contain credentials, URLs and interaction bodies.
export function errorDetails(error: unknown) {
  const code =
    error instanceof Error && "code" in error ? error.code : undefined;
  return {
    code:
      typeof code === "number" ||
      (typeof code === "string" && /^[A-Z][A-Z0-9_]{0,39}$/.test(code))
        ? code
        : undefined,
  };
}
