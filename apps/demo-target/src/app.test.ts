import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { handleDemoRequest } from "./app.js";

test("demo-target endpoints: health, auth, registration work while /api/export deliberately returns 500", async () => {
  const server = http.createServer((req, res) => {
    void handleDemoRequest(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "organizer@jiit.ac.in", password: "DemoPass123!" }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = loginRes.headers.get("set-cookie");
    assert.ok(cookie?.includes("pt_demo_state="), "Expected signed session state cookie");

    const regRes = await fetch(`${baseUrl}/api/events/register`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: cookie!.split(";")[0],
      },
      body: JSON.stringify({
        eventTitle: "Inner Circle Hack '26",
        email: "verify@jiit.ac.in",
        role: "student",
      }),
    });
    assert.equal(regRes.status, 201);

    const exportRes = await fetch(`${baseUrl}/api/export`);
    assert.equal(exportRes.status, 500);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    );
  }
});
