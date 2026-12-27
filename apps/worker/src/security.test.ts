import assert from "node:assert/strict";
import test from "node:test";
import { assertSafeTargetUrl, SsrfBlockedError } from "./security.js";

test("assertSafeTargetUrl rejects localhost, loopback, and cloud metadata endpoints", async () => {
  const unsafe = [
    "http://localhost:3000/events",
    "http://127.0.0.1:5432/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[::1]:3005/",
    "ftp://example.com/file",
  ];

  for (const url of unsafe) {
    await assert.rejects(
      () => assertSafeTargetUrl(url, { allowLocalTargets: false }),
      SsrfBlockedError,
      `Expected ${url} to be rejected`,
    );
  }
});

test("assertSafeTargetUrl permits localhost only when allowLocalTargets=true", async () => {
  const parsed = await assertSafeTargetUrl("http://127.0.0.1:3005/events", {
    allowLocalTargets: true,
  });
  assert.equal(parsed.hostname, "127.0.0.1");
});

test("assertSafeTargetUrl enforces allowedHosts when configured", async () => {
  await assert.rejects(
    () =>
      assertSafeTargetUrl("https://untrusted.example.com", {
        allowLocalTargets: false,
        allowedHosts: ["demo.prooftrail.dev"],
      }),
    SsrfBlockedError,
  );
});
