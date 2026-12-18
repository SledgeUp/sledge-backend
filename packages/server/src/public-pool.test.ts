import { Hono } from "hono";
import { expect, it, vi } from "vitest";
import { mountActions } from "./actions";

it("checks publication before reading the chain, including after revocation", async () => {
  let visible = false;
  const address = "11111111111111111111111111111111";
  const readPools = vi.fn(async () => [{ question: "Test" }]);
  const query = vi.fn(async () => ({ rows: visible ? [{}] : [] }));
  const app = new Hono();
  mountActions(
    app,
    {
      chain: { cluster: "devnet", programId: "demo", readPools },
    } as unknown as Parameters<typeof mountActions>[1],
    { frontend: "http://localhost", db: async () => ({ query }) as never },
  );
  for (const published of [false, true, false]) {
    visible = published;
    const r = await app.request("/api/public/pools/" + address);
    expect(r.status).toBe(published ? 200 : 404);
    expect(r.headers.get("cache-control")).toBe("no-store");
  }
  expect((await app.request("/api/actions/pool/" + address)).status).toBe(404);
  expect(readPools).toHaveBeenCalledTimes(1);
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining("g.visibility='public'"),
    [address, "devnet", "demo"],
  );
});
