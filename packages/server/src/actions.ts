// Solana Actions (Blinks) for Sledge pools, plus the public pool read the frontend uses for
// share pages and images. Only confirmed public pools can be syndicated.
import { PublicKey } from "@solana/web3.js";
import type { Hono } from "hono";
import { checkBlinkFunding, grantTopUp, type Database, type solanaMarkets } from "@vertigo/consumer-api";

type Markets = NonNullable<ReturnType<typeof solanaMarkets>>;
const CHAIN_IDS: Record<string, string> = { devnet: "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1", localnet: "solana:localnet" };

export function money(minor: bigint, dp = 2) {
  const whole = minor / 1_000_000n;
  const frac = (minor % 1_000_000n).toString().padStart(6, "0").slice(0, dp);
  return `${whole.toLocaleString("en-US")}${dp ? "." + frac : ""}`;
}
export function parseMoney(text: string): bigint {
  const m = text.trim().match(/^(\d{1,9})(?:\.(\d{0,6}))?$/);
  if (!m) throw new Error("Enter an amount like 5 or 2.50");
  return BigInt(m[1]!) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0") || "0");
}

/** Fixed-window, in-memory limiter (per process). Good enough to slow down scripted abuse of the
 * unauthenticated Blink; the faucet itself is also capped per wallet in the database. */
export function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { count: number; reset: number }>();
  return (key: string, now = Date.now()) => {
    const h = hits.get(key);
    if (!h || h.reset <= now) {
      hits.set(key, { count: 1, reset: now + windowMs });
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
      return true;
    }
    h.count += 1;
    return h.count <= max;
  };
}

export function mountActions(
  app: Hono,
  markets: Markets,
  opts: { frontend: string; apiOrigin?: string; db?: () => Promise<Database | undefined> },
) {
  const perAccount = limiter(20, 60_000);
  const perIp = limiter(60, 60_000);
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
    "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
    "X-Action-Version": "2.4",
    "X-Blockchain-Ids": CHAIN_IDS[markets.chain.cluster] ?? CHAIN_IDS.devnet!,
    "Cache-Control": "no-store",
  };
  const fail = (message: string, status = 400) => new Response(JSON.stringify({ message }), { status, headers: { ...headers, "Content-Type": "application/json" } });
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...headers, "Content-Type": "application/json" } });
  async function published(db: Database, address: string) {
    const rows=await db.query(`SELECT 1 FROM consumer.market_pools p JOIN consumer.groups g ON g.id=p.group_id
      WHERE p.address=$1 AND p.cluster=$2 AND p.program_id=$3 AND g.visibility='public' AND p.confirmed_at IS NOT NULL`,
      [address,markets.chain.cluster,markets.chain.programId]);
    return rows.rows.length>0;
  }
  const read = async (address: string) => {
    try {
      const db=await opts.db?.();
      if(!db || !(await published(db,address)))return null;
      const [pool] = await markets.chain.readPools([new PublicKey(address).toBase58()]);
      return pool ?? null;
    } catch {
      return null;
    }
  };

  app.get("/actions.json", () =>
    json({ rules: [{ pathPattern: "/api/actions/**", apiPath: "/api/actions/**" }] }),
  );

  // Public pool read for the frontend's share page and image (no auth, visibility checked per request).
  app.get("/api/public/pools/:address", async (c) => {
    const pool = await read(c.req.param("address"));
    return pool ? json({ ok: true, data: { address: c.req.param("address"), ...pool } }) : fail("Pool not found.", 404);
  });

  app.options("/api/actions/*", () => new Response(null, { headers }));
  app.get("/api/actions/pool/:address", async (c) => {
    const address = c.req.param("address");
    const pool = await read(address);
    if (!pool) return fail("Pool not found.", 404);
    const yes = BigInt(pool.yesTotal);
    const no = BigInt(pool.noTotal);
    const now = Date.now() / 1000;
    const open = pool.status === "open" && pool.closeAt > now;
    const base = opts.apiOrigin ?? new URL(c.req.url).origin;
    const href = (side: string, amount: string) => `${base}/api/actions/pool/${address}?side=${side}&amount=${amount}`;
    const x = (a: bigint, b: bigint) => (a === 0n ? "first in" : `${(1 + Number(b) / Number(a)).toFixed(2)}×`);
    const mins = Math.max(0, Math.round((pool.closeAt - now) / 60));
    return json({
      type: "action",
      icon: `${opts.frontend}/api/og/pool/${address}`,
      title: pool.question,
      description: `Yes ${money(yes, 0)} (${x(yes, no)}) · No ${money(no, 0)} (${x(no, yes)}) · ${pool.yesPeople + pool.noPeople} in · ${open ? (mins < 120 ? `closes in ${mins} min` : `closes in ${Math.round(mins / 60)} h`) : "closed"}. Winners split the losing side, no house. Devnet test USDC; your first stake comes with 50 free.`,
      label: open ? "Stake" : "Closed",
      disabled: !open,
      ...(open
        ? {
            links: {
              actions: [
                { type: "transaction", label: "Yes · 5", href: href("yes", "5") },
                { type: "transaction", label: "No · 5", href: href("no", "5") },
                { type: "transaction", label: "Back Yes", href: href("yes", "{amount}"), parameters: [{ name: "amount", label: "Test USDC on Yes", type: "number", required: true }] },
                { type: "transaction", label: "Back No", href: href("no", "{amount}"), parameters: [{ name: "amount", label: "Test USDC on No", type: "number", required: true }] },
              ],
            },
          }
        : { error: { message: pool.status === "final" ? `Settled: ${pool.outcome.toUpperCase()}` : "Entries are closed" } }),
    });
  });
  app.post("/api/actions/pool/:address", async (c) => {
    const ip = c.req.header("cf-connecting-ip") ?? c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
    if (!perIp(ip)) return fail("Too many requests. Try again in a minute.", 429);
    try {
      const side = c.req.query("side");
      if (side !== "yes" && side !== "no") return fail("Pick Yes or No.");
      const amount = parseMoney(c.req.query("amount") ?? "");
      const { account } = (await c.req.json()) as { account?: string };
      const owner = new PublicKey(String(account));
      if (!perAccount(owner.toBase58())) return fail("Too many requests for this wallet. Try again in a minute.", 429);
      const pool = new PublicKey(c.req.param("address"));
      const { chain } = markets;
      // The faucet only runs with the database (to cap grants per wallet); otherwise the wallet pays.
      const database = opts.db ? await opts.db() : undefined;
      if (!database) return fail("Funding is temporarily unavailable.", 503);
      if (!(await published(database,pool.toBase58()))) return fail("Pool not found.",404);
      if (database) await markets.assertEntriesOpen(database);
      if (database) await checkBlinkFunding(database, chain.cluster, owner.toBase58());
      const topUp = database ? await grantTopUp(database, chain, chain.cluster, owner, amount) : [];
      const transaction = await chain.sponsored([...topUp, await chain.stake(pool, owner, side === "yes" ? 0 : 1, amount)]);
      return json({
        type: "transaction",
        transaction,
        message: `You backed ${side.toUpperCase()} with ${money(amount)} test USDC${topUp.length ? " (50 free test USDC included)" : ""}. Talk is cheap.`,
      });
    } catch (e) {
      return fail(e instanceof Error ? e.message : "Could not build the transaction.");
    }
  });
}
