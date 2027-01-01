import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  canonicalizeSteps,
  hasAtLeastOneAssertion,
  isIpAddressSafe,
  TestStepSchema,
  type ConsoleErrorEntry,
  type ErrorCategory,
  type EvidenceType,
  type FailedRequestEntry,
  type RunStatus,
  type StepResult,
  type TargetLocator,
  type TestStep,
  type UrlValidationOptions,
} from "@prooftrail/shared";
import { chromium, type Browser, type Locator, type Page } from "playwright";
import { z } from "zod";
import { assertSafeTargetUrl, SsrfBlockedError } from "./security.js";

export interface GeneratedArtifact {
  evidenceType: EvidenceType;
  fileName: string;
  buffer: Buffer;
  sizeBytes: number;
  sha256: string;
  capturedAt: string;
  metadata: Record<string, unknown>;
}

export interface ExecutionOutput {
  status: Exclude<RunStatus, "queued" | "running">;
  errorCategory: ErrorCategory;
  errorSummary: string | null;
  definitionSha256: string;
  environment: Record<string, unknown>;
  stepResults: StepResult[];
  consoleErrors: ConsoleErrorEntry[];
  failedRequests: FailedRequestEntry[];
  artifacts: GeneratedArtifact[];
  durationMs: number;
}

export interface ExecuteRunParams {
  runId: string;
  targetUrl: string;
  rawSteps: unknown;
  stepTimeoutMs?: number;
  overallTimeoutMs?: number;
  securityOptions?: UrlValidationOptions;
  onHeartbeat?: () => Promise<void>;
}

class AssertionFailureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssertionFailureError";
  }
}

class NavigationFailureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NavigationFailureError";
  }
}

class RateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RateLimitError";
  }
}

function sha256Buffer(buf: Buffer | string): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function sanitizeUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return rawUrl.slice(0, 120);
  }
}

function resolveTarget(page: Page, target: TargetLocator): Locator {
  const exact = target.exact ?? false;
  if (target.role) {
    return page.getByRole(
      target.role,
      target.name ? { name: target.name, exact } : undefined,
    );
  }
  if (target.label) return page.getByLabel(target.label, { exact });
  if (target.placeholder) return page.getByPlaceholder(target.placeholder, { exact });
  if (target.testId) return page.getByTestId(target.testId);
  if (target.text) return page.getByText(target.text, { exact });
  throw new Error("Target locator contains no supported field");
}

function describeTarget(target?: TargetLocator): string {
  if (!target) return "page body";
  if (target.role) return `role=${target.role}${target.name ? `[name="${target.name}"]` : ""}`;
  if (target.label) return `label="${target.label}"`;
  if (target.placeholder) return `placeholder="${target.placeholder}"`;
  if (target.testId) return `testId="${target.testId}"`;
  if (target.text) return `text="${target.text}"`;
  return "locator";
}

function classifyStepError(
  err: unknown,
  action: TestStep["action"],
): {
  category: ErrorCategory;
  runStatus: Exclude<RunStatus, "queued" | "running">;
  message: string;
} {
  const message = err instanceof Error ? err.message : String(err);

  if (err instanceof SsrfBlockedError) {
    return { category: "invalid_definition", runStatus: "inconclusive", message };
  }
  if (err instanceof RateLimitError) {
    return { category: "infrastructure_error", runStatus: "inconclusive", message };
  }
  if (
    message.includes("Target page, context or browser has been closed") ||
    message.includes("Browser closed")
  ) {
    return { category: "browser_crash", runStatus: "inconclusive", message };
  }
  if (
    err instanceof AssertionFailureError ||
    action === "assertText" ||
    action === "assertUrl" ||
    action === "assertVisible"
  ) {
    return { category: "assertion_failed", runStatus: "failed", message };
  }
  if (err instanceof NavigationFailureError || action === "navigate") {
    return { category: "navigation_error", runStatus: "failed", message };
  }
  if (message.toLowerCase().includes("timeout")) {
    return { category: "element_not_found", runStatus: "failed", message };
  }
  return { category: "infrastructure_error", runStatus: "inconclusive", message };
}

export async function launchChromium(): Promise<{ browser: Browser; channel: string }> {
  const args = [
    "--disable-dev-shm-usage",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-extensions",
  ];
  try {
    const browser = await chromium.launch({ headless: true, args });
    return { browser, channel: "chromium" };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("Executable doesn't exist")) {
      const browser = await chromium.launch({
        headless: true,
        channel: "msedge",
        args,
      });
      return { browser, channel: "msedge-fallback" };
    }
    throw err;
  }
}

const StepsArraySchema = z.array(TestStepSchema).min(1).max(30);

export async function executeTestRun(params: ExecuteRunParams): Promise<ExecutionOutput> {
  const startPerf = performance.now();
  const stepTimeoutMs = params.stepTimeoutMs ?? 5000;
  const overallTimeoutMs = params.overallTimeoutMs ?? 35000;
  const securityOptions = params.securityOptions ?? {};

  const parsedSteps = StepsArraySchema.safeParse(params.rawSteps);
  if (!parsedSteps.success) {
    const summary = parsedSteps.error.issues
      .map((i) => `${i.path.join(".") || "steps"}: ${i.message}`)
      .join("; ");
    return {
      status: "inconclusive",
      errorCategory: "invalid_definition",
      errorSummary: summary,
      definitionSha256: sha256Buffer(JSON.stringify(params.rawSteps ?? [])),
      environment: { nodeVersion: process.version, platform: process.platform },
      stepResults: [],
      consoleErrors: [],
      failedRequests: [],
      artifacts: [],
      durationMs: Math.round(performance.now() - startPerf),
    };
  }

  const steps = parsedSteps.data;
  const definitionSha256 = sha256Buffer(canonicalizeSteps(steps));

  if (!hasAtLeastOneAssertion(steps)) {
    return {
      status: "inconclusive",
      errorCategory: "invalid_definition",
      errorSummary: "Test definition must contain at least one assertion step.",
      definitionSha256,
      environment: { nodeVersion: process.version, platform: process.platform },
      stepResults: [],
      consoleErrors: [],
      failedRequests: [],
      artifacts: [],
      durationMs: Math.round(performance.now() - startPerf),
    };
  }

  let baseParsed: URL;
  try {
    baseParsed = await assertSafeTargetUrl(params.targetUrl, securityOptions);
  } catch (err) {
    return {
      status: "inconclusive",
      errorCategory: "invalid_definition",
      errorSummary: err instanceof Error ? err.message : String(err),
      definitionSha256,
      environment: { nodeVersion: process.version, platform: process.platform },
      stepResults: [],
      consoleErrors: [],
      failedRequests: [],
      artifacts: [],
      durationMs: Math.round(performance.now() - startPerf),
    };
  }

  const consoleErrors: ConsoleErrorEntry[] = [];
  const failedRequests: FailedRequestEntry[] = [];
  const stepResults: StepResult[] = [];
  const artifacts: GeneratedArtifact[] = [];

  let browser: Browser | undefined;
  let browserChannel = "unknown";
  let runStatus: Exclude<RunStatus, "queued" | "running"> = "passed";
  let errorCategory: ErrorCategory = "none";
  let errorSummary: string | null = null;
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), `prooftrail-${params.runId}-`));
  let heartbeatTimer: NodeJS.Timeout | undefined;

  try {
    if (params.onHeartbeat) {
      heartbeatTimer = setInterval(() => {
        params.onHeartbeat?.().catch(() => {});
      }, 15000);
    }

    const launched = await launchChromium();
    browser = launched.browser;
    browserChannel = launched.channel;

    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      ignoreHTTPSErrors: false,
    });
    await context.tracing.start({ screenshots: true, snapshots: true, sources: false });

    // Intercept non-HTTP(S) subresource requests and private redirect hops where visible
    await context.route("**/*", async (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith("data:") || reqUrl.startsWith("blob:") || reqUrl.startsWith("about:")) {
        await route.continue();
        return;
      }
      try {
        await assertSafeTargetUrl(reqUrl, securityOptions);
        await route.continue();
      } catch {
        await route.abort("blockedbyclient");
      }
    });

    const page = await context.newPage();
    page.setDefaultTimeout(stepTimeoutMs);

    let ssrfViolation: string | null = null;

    page.on("console", (msg) => {
      if (msg.type() === "error" && consoleErrors.length < 50) {
        consoleErrors.push({ text: msg.text().slice(0, 500), timestamp: new Date().toISOString() });
      }
    });
    page.on("pageerror", (err) => {
      if (consoleErrors.length < 50) {
        consoleErrors.push({
          text: `pageerror: ${err.message.slice(0, 500)}`,
          timestamp: new Date().toISOString(),
        });
      }
    });
    page.on("requestfailed", (req) => {
      if (failedRequests.length < 50) {
        failedRequests.push({
          url: sanitizeUrlForLog(req.url()),
          method: req.method(),
          reason: req.failure()?.errorText ?? "requestfailed",
        });
      }
    });
    page.on("response", async (res) => {
      // Defense-in-depth: inspect actual socket IP & redirect Location headers
      try {
        const remote = await res.serverAddr();
        if (remote?.ipAddress) {
          const safe = isIpAddressSafe(
            remote.ipAddress,
            securityOptions.allowLocalTargets ?? false,
          );
          if (!safe.allowed) {
            ssrfViolation = `Blocked network response from private/reserved IP ${remote.ipAddress}`;
          }
        }
        const status = res.status();
        if (status >= 300 && status < 400) {
          const loc = res.headers()["location"];
          if (loc) {
            const nextUrl = new URL(loc, res.url()).toString();
            await assertSafeTargetUrl(nextUrl, securityOptions);
          }
        }
      } catch (err) {
        if (err instanceof SsrfBlockedError) {
          ssrfViolation = err.message;
        }
      }

      if (res.status() >= 400 && failedRequests.length < 50) {
        failedRequests.push({
          url: sanitizeUrlForLog(res.url()),
          method: res.request().method(),
          status: res.status(),
          reason: `HTTP ${res.status()}`,
        });
      }
    });

    let aborted = false;
    let capturedExplicitScreenshot = false;

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];

      if (aborted) {
        stepResults.push({
          stepIndex: i,
          action: step.action,
          status: "skipped",
          durationMs: 0,
          expectedResult: "Not executed due to prior step failure",
          actualResult: "Skipped",
          errorCategory: "none",
        });
        continue;
      }

      if (ssrfViolation) {
        aborted = true;
        runStatus = "inconclusive";
        errorCategory = "invalid_definition";
        errorSummary = ssrfViolation;
        stepResults.push({
          stepIndex: i,
          action: step.action,
          status: "failed",
          durationMs: 0,
          expectedResult: "Network request stays within allowed external targets",
          actualResult: ssrfViolation,
          errorCategory: "invalid_definition",
          errorMessage: ssrfViolation,
        });
        continue;
      }

      if (performance.now() - startPerf > overallTimeoutMs) {
        aborted = true;
        runStatus = "inconclusive";
        errorCategory = "timeout";
        errorSummary = `Overall execution timeout (${overallTimeoutMs}ms) exceeded before step ${i + 1}`;
        stepResults.push({
          stepIndex: i,
          action: step.action,
          status: "failed",
          durationMs: 0,
          expectedResult: `Finish within ${overallTimeoutMs}ms overall budget`,
          actualResult: errorSummary,
          errorCategory: "timeout",
          errorMessage: errorSummary,
        });
        continue;
      }

      const stepStart = performance.now();
      let expectedResult = "";
      let actualResult = "";

      try {
        switch (step.action) {
          case "navigate": {
            // Preserve the configured base URL path when a test uses "/" on a subpath app
            // (e.g. https://webportal.jiit.ac.in/jiitwebkiosk/ instead of stripping to root origin).
            const targetUrl =
              step.url === "/" && baseParsed.pathname && baseParsed.pathname !== "/"
                ? baseParsed.toString()
                : new URL(step.url, baseParsed).toString();
            await assertSafeTargetUrl(targetUrl, securityOptions);
            expectedResult = `Navigate to ${sanitizeUrlForLog(targetUrl)} (HTTP < 400)`;
            let response = await page.goto(targetUrl, {
              waitUntil: "domcontentloaded",
              timeout: stepTimeoutMs,
            });
            const isTransientStatus = (status: number | undefined) =>
              status === 429 || status === 502 || status === 503 || status === 504;
            for (let retry = 0; retry < 2 && isTransientStatus(response?.status()); retry++) {
              const retryAfterSec = Number(response?.headers()["retry-after"] ?? "3");
              const delayMs = Math.min(6000, Math.max(2000, (Number.isFinite(retryAfterSec) ? retryAfterSec : 3) * 1000));
              await page.waitForTimeout(delayMs);
              response = await page.goto(targetUrl, {
                waitUntil: "domcontentloaded",
                timeout: stepTimeoutMs,
              });
            }
            if (ssrfViolation) {
              throw new SsrfBlockedError(ssrfViolation);
            }
            if (response?.status() === 429) {
              throw new RateLimitError(
                "Target server rate-limited requests (HTTP 429 Too Many Requests). Try waiting a few seconds before re-running.",
              );
            }
            if (response?.status() === 502 || response?.status() === 503 || response?.status() === 504) {
              throw new RateLimitError(
                `Target server was temporarily unavailable (HTTP ${response.status()}). Free-tier hosts like Render may be cold-starting or throttling — wait a few seconds and re-run.`,
              );
            }
            if (!response || response.status() >= 400) {
              throw new NavigationFailureError(
                `Navigation returned HTTP ${response?.status() ?? "no-response"}`,
              );
            }
            await assertSafeTargetUrl(page.url(), securityOptions);
            actualResult = `Navigated to ${sanitizeUrlForLog(page.url())} (HTTP ${response.status()})`;
            break;
          }
          case "click": {
            const desc = describeTarget(step.target);
            expectedResult = `Click ${desc}`;
            await resolveTarget(page, step.target).first().click({ timeout: stepTimeoutMs });
            actualResult = `Clicked ${desc}`;
            break;
          }
          case "fill": {
            const desc = describeTarget(step.target);
            expectedResult = `Fill ${desc}`;
            await resolveTarget(page, step.target).first().fill(step.value, {
              timeout: stepTimeoutMs,
            });
            actualResult = `Filled ${desc}`;
            break;
          }
          case "select": {
            const desc = describeTarget(step.target);
            expectedResult = `Select "${step.value}" in ${desc}`;
            await resolveTarget(page, step.target).first().selectOption(step.value, {
              timeout: stepTimeoutMs,
            });
            actualResult = `Selected "${step.value}" in ${desc}`;
            break;
          }
          case "waitFor": {
            const desc = describeTarget(step.target);
            const t = step.timeoutMs ?? stepTimeoutMs;
            expectedResult = `Wait for ${desc} to be visible`;
            await resolveTarget(page, step.target).first().waitFor({ state: "visible", timeout: t });
            actualResult = `${desc} became visible`;
            break;
          }
          case "assertText": {
            const locator = step.target ? resolveTarget(page, step.target) : page.locator("body");
            expectedResult = `Text contains "${step.value}" (${describeTarget(step.target)})`;
            const deadline = Date.now() + stepTimeoutMs;
            const normalize = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
            const expectedNorm = normalize(step.value);
            let lastObserved = "";
            let matched = false;
            while (Date.now() < deadline) {
              try {
                if ((await locator.count()) > 0) {
                  lastObserved = ((await locator.first().innerText({ timeout: 500 })) ?? "").trim();
                  if (normalize(lastObserved).includes(expectedNorm)) {
                    matched = true;
                    break;
                  }
                }
              } catch {
                // Retry until deadline for async fetch updates
              }
              await page.waitForTimeout(100);
            }
            if (!matched) {
              const snippet = lastObserved.replace(/\s+/g, " ").slice(0, 220);
              throw new AssertionFailureError(
                `Expected text "${step.value}" not found. Observed: "${snippet || "<empty>"}"`,
              );
            }
            actualResult = `Verified text contains "${step.value}"`;
            break;
          }
          case "assertUrl": {
            expectedResult = `URL contains "${step.value}"`;
            const deadline = Date.now() + stepTimeoutMs;
            let matched = false;
            while (Date.now() < deadline) {
              if (page.url().includes(step.value)) {
                matched = true;
                break;
              }
              await page.waitForTimeout(100);
            }
            if (!matched) {
              throw new AssertionFailureError(
                `Expected URL to contain "${step.value}", observed "${sanitizeUrlForLog(page.url())}"`,
              );
            }
            actualResult = `Verified URL is ${sanitizeUrlForLog(page.url())}`;
            break;
          }
          case "assertVisible": {
            const desc = describeTarget(step.target);
            expectedResult = `${desc} is visible`;
            try {
              await resolveTarget(page, step.target).first().waitFor({
                state: "visible",
                timeout: stepTimeoutMs,
              });
            } catch {
              throw new AssertionFailureError(
                `Expected ${desc} to be visible within ${stepTimeoutMs}ms`,
              );
            }
            actualResult = `Verified ${desc} is visible`;
            break;
          }
          case "screenshot": {
            const label = step.label ?? `step-${i + 1}`;
            const fileName = `${label}.png`;
            expectedResult = `Capture screenshot ${fileName}`;
            const buf = await page.screenshot({ fullPage: true });
            artifacts.push({
              evidenceType: "screenshot",
              fileName,
              buffer: buf,
              sizeBytes: buf.byteLength,
              sha256: sha256Buffer(buf),
              capturedAt: new Date().toISOString(),
              metadata: { stepIndex: i, fullPage: true },
            });
            capturedExplicitScreenshot = true;
            actualResult = `Captured ${fileName} (${buf.byteLength} bytes)`;
            break;
          }
        }

        if (ssrfViolation) {
          throw new SsrfBlockedError(ssrfViolation);
        }

        stepResults.push({
          stepIndex: i,
          action: step.action,
          status: "passed",
          durationMs: Math.round(performance.now() - stepStart),
          expectedResult,
          actualResult,
          errorCategory: "none",
        });
      } catch (err) {
        aborted = true;
        const classified = classifyStepError(err, step.action);
        runStatus = classified.runStatus;
        errorCategory = classified.category;
        errorSummary = classified.message;

        stepResults.push({
          stepIndex: i,
          action: step.action,
          status: "failed",
          durationMs: Math.round(performance.now() - stepStart),
          expectedResult,
          actualResult: classified.message,
          errorCategory: classified.category,
          errorMessage: classified.message,
        });
      }
    }

    if (!capturedExplicitScreenshot || runStatus !== "passed") {
      try {
        const fileName = runStatus === "passed" ? "final.png" : "failure.png";
        const buf = await page.screenshot({ fullPage: true });
        artifacts.push({
          evidenceType: "screenshot",
          fileName,
          buffer: buf,
          sizeBytes: buf.byteLength,
          sha256: sha256Buffer(buf),
          capturedAt: new Date().toISOString(),
          metadata: { automatic: true, status: runStatus },
        });
      } catch {
        // Page crashed; trace will capture available state
      }
    }

    const tracePath = path.join(tempDir, "trace.zip");
    await context.tracing.stop({ path: tracePath });
    const traceBuf = await fs.readFile(tracePath);
    artifacts.push({
      evidenceType: "trace",
      fileName: "trace.zip",
      buffer: traceBuf,
      sizeBytes: traceBuf.byteLength,
      sha256: sha256Buffer(traceBuf),
      capturedAt: new Date().toISOString(),
      metadata: { format: "playwright-trace-v1" },
    });

    await context.close();
  } catch (err) {
    runStatus = "inconclusive";
    errorCategory = err instanceof SsrfBlockedError ? "invalid_definition" : "infrastructure_error";
    errorSummary = err instanceof Error ? err.message : String(err);
  } finally {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (browser) await browser.close().catch(() => {});
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }

  return {
    status: runStatus,
    errorCategory,
    errorSummary,
    definitionSha256,
    environment: {
      nodeVersion: process.version,
      platform: process.platform,
      browser: "chromium",
      browserChannel,
      headless: true,
    },
    stepResults,
    consoleErrors,
    failedRequests,
    artifacts,
    durationMs: Math.round(performance.now() - startPerf),
  };
}
