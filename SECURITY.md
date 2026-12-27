# Security Policy & Threat Model

## Scope of Verification Guarantees
PROOFTRAIL establishes **what was observed during a recorded test execution against a target URL** under a specific frozen JSON test definition. It does **not** certify that an application is bug-free, penetration-tested, or compliant.

## Built-In Security Controls
1. **Constrained JSON Execution DSL (`packages/shared/src/dsl.ts`)**:
   - No `eval()`, no arbitrary user JavaScript, no custom shell execution, and no repository build scripts.
   - Locators are restricted to semantic accessible selectors (`role` enum, `label`, `placeholder`, `text`, `testId`).
2. **SSRF & Redirect Defense (`apps/worker/src/security.ts` & `packages/shared/src/ssrf-core.ts`)**:
   - Only `http:` and `https:` schemes are permitted.
   - Hostnames are resolved via `dns.lookup(..., { all: true })` prior to browser launch; loopback, RFC1918, link-local (`169.254.0.0/16` cloud metadata), CGNAT, and private/link-local IPv6 addresses (including IPv4-mapped `::ffff:` addresses) are blocked unless `ALLOW_LOCAL_TARGETS=true` is explicitly set for local development.
   - Worker inspects Playwright subresource requests, `3xx` `Location` headers, and remote socket peer IPs (`response.serverAddr()`).
   - **Production Requirement:** Always deploy `apps/worker` in an isolated network namespace / container egress firewall blocking private RFC1918 and cloud metadata ranges, because browser-level route hooks alone do not fully eliminate OS-level DNS rebinding windows.
3. **Browser & Storage Isolation**:
   - Every test run creates an isolated Playwright `BrowserContext`, bounded by per-step (`5s`) and overall (`35s`) timeouts and `finally { browser.close() }`.
   - Evidence artifacts (`*.png`, `trace.zip`) reside in a **private** Supabase Storage bucket (`public = false`) indexed by SHA-256 checksums. Public reports issue short-lived signed URLs only when `projects.is_public_report = true`.

## Reporting a Vulnerability
Do not open a public issue with live exploit details. Contact the maintainers privately via GitHub Security Advisories.
