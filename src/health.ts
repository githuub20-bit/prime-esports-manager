import express from "express";

export interface ServiceStatus {
  readonly gateway: boolean;
  readonly database: boolean;
}

export function createHealthApp(
  status: () => ServiceStatus,
  isServing: () => boolean,
) {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  app.get("/healthz", (_req, res) => {
    res.json({ status: "alive" });
  });
  app.get("/readyz", (_req, res) => {
    const services = isServing() ? status() : undefined;
    const ready = services?.gateway === true && services.database;
    res
      .status(ready ? 200 : 503)
      .json({ status: ready ? "ready" : "unavailable" });
  });
  return app;
}
