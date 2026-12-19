import pg from "pg";

/** Helpers for two-session concurrency tests. */

export function testUrl(database = "tech_gamer_test"): string {
  const p = new URL(process.env.TEST_DATABASE_URL!);
  p.pathname = `/${database}`;
  return p.toString();
}

export async function openSession(database = "tech_gamer_test"): Promise<pg.Client> {
  const c = new pg.Client({ connectionString: testUrl(database) });
  await c.connect();
  return c;
}

export async function backendPid(c: pg.Client): Promise<number> {
  return (await c.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0].pid;
}

/** Polls pg_stat_activity (cluster-wide) until `pid` is waiting on a heavyweight lock. */
/** Uses its own superuser (maintenance DB) session: a player role cannot see other sessions' wait state. */
export async function waitUntilBlocked(pid: number, timeoutMs = 10000): Promise<void> {
  const monitor = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await monitor.connect();
  try {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const r = await monitor.query<{ wait_event_type: string | null }>(
        "select wait_event_type from pg_stat_activity where pid = $1",
        [pid],
      );
      if (r.rows[0]?.wait_event_type === "Lock") return;
      await new Promise((res) => setTimeout(res, 25));
    }
    throw new Error(`session ${pid} never blocked on a lock`);
  } finally {
    await monitor.end();
  }
}

/** Starts a transaction on `c` acting as the authenticated player `uid`. */
export async function beginAs(c: pg.Client, uid: string): Promise<void> {
  await c.query("begin");
  await c.query("set local role authenticated");
  await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: uid, role: "authenticated" })]);
}

