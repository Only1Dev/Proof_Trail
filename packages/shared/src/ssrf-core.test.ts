import assert from "node:assert/strict";
import test from "node:test";
import { isIpAddressSafe, validateUrlSyntaxAndHost } from "./ssrf-core.js";

test("SSRF blocks localhost, metadata IPs, private CIDRs, and IPv4-mapped IPv6", () => {
  const blockedUrls = [
    "http://localhost:3000",
    "http://127.0.0.1:8080",
    "http://169.254.169.254/latest/meta-data/",
    "http://10.0.0.1/admin",
    "http://172.16.5.4/internal",
    "http://192.168.1.1",
    "http://[::1]:3000",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:7f00:1]/",
    "http://2130706433/",
    "http://metadata.google.internal/",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "https://user:pass@example.com/",
  ];

  for (const url of blockedUrls) {
    const res = validateUrlSyntaxAndHost(url, { allowLocalTargets: false });
    assert.equal(res.allowed, false, `Expected ${url} to be blocked`);
  }
});

test("SSRF allows public HTTPS URLs and blocks private resolved IPs", () => {
  assert.equal(validateUrlSyntaxAndHost("https://example.com/events").allowed, true);
  assert.equal(isIpAddressSafe("93.184.216.34").allowed, true);
  assert.equal(isIpAddressSafe("100.64.0.1").allowed, false);
  assert.equal(isIpAddressSafe("fd12:3456:789a::1").allowed, false);
  assert.equal(isIpAddressSafe("fe80::1").allowed, false);
});

test("SSRF host allowlist restricts targets even for public hosts", () => {
  const allowed = validateUrlSyntaxAndHost("https://demo.prooftrail.dev/events", {
    allowedHosts: ["demo.prooftrail.dev"],
  });
  assert.equal(allowed.allowed, true);

  const denied = validateUrlSyntaxAndHost("https://evil.example.com/events", {
    allowedHosts: ["demo.prooftrail.dev"],
  });
  assert.equal(denied.allowed, false);
});
