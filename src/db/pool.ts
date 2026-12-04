import { Pool } from "pg";

export function isLoopbackHost(hostname: string) {
  return (
    hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]"
  );
}

export function createPool(connectionString: string) {
  return new Pool({
    connectionString,
    ssl: !isLoopbackHost(new URL(connectionString).hostname),
    max: 5,
    connectionTimeoutMillis: 3000,
    idleTimeoutMillis: 30000,
    query_timeout: 3000,
  });
}
