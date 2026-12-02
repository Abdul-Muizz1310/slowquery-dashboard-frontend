/**
 * tests/setup.ts starts MSW so that any request without a handler fails,
 * which is what keeps the suite from silently reaching the real backend.
 *
 * The target here is a real server on 127.0.0.1 that would answer 200. If
 * MSW ever let an unhandled request through (an option renamed in a major,
 * a setup edit), the fetch would succeed and this test would fail by name,
 * instead of the suite quietly starting to depend on the network.
 */

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let target: Server;
let url: string;

beforeAll(async () => {
  target = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("reached the network");
  });
  await new Promise<void>((done) => target.listen(0, "127.0.0.1", done));
  url = `http://127.0.0.1:${(target.address() as AddressInfo).port}/unmocked`;
});

afterAll(async () => {
  await new Promise<void>((done) => target.close(() => done()));
});

describe("MSW in the unit suite", () => {
  it("rejects a request that no handler matches", async () => {
    await expect(fetch(url)).rejects.toThrow();
  });
});
