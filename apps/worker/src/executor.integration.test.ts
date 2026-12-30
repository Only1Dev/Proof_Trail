import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import {
  calculateProjectCoverage,
  canonicalizeSteps,
  evaluateClaimStatus,
  type ClaimEvaluation,
  type TestStep,
} from "@prooftrail/shared";
import { handleDemoRequest } from "@prooftrail/demo-target";
import { executeTestRun } from "./executor.js";
import { scanLivePageElements } from "./scanner.js";

async function startEmbeddedDemoTarget(): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  const server = http.createServer((req, res) => {
    void handleDemoRequest(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

test("End-to-End Demo Verification: C1-C4 pass, C5 broken export fails, SSRF blocked", async () => {
  const server = await startEmbeddedDemoTarget();

  try {
    const scenarios: Array<{
      claimId: string;
      runId: string;
      steps: TestStep[];
      expectedStatus: "passed" | "failed" | "inconclusive";
      expectedErrorCategory: string;
    }> = [
      {
        claimId: "C1",
        runId: "run-c1",
        steps: [
          { action: "navigate", url: "/register" },
          { action: "fill", target: { label: "Email" }, value: "neha@jiit.ac.in" },
          { action: "fill", target: { label: "Password" }, value: "StrongPass123!" },
          { action: "select", target: { label: "Account Role" }, value: "student" },
          { action: "click", target: { role: "button", name: "Create Account" } },
          { action: "assertText", target: { role: "status" }, value: "Account created for neha@jiit.ac.in" },
          { action: "screenshot", label: "c1-register" },
        ],
        expectedStatus: "passed",
        expectedErrorCategory: "none",
      },
      {
        claimId: "C2",
        runId: "run-c2",
        steps: [
          { action: "navigate", url: "/login" },
          { action: "fill", target: { label: "Email" }, value: "organizer@jiit.ac.in" },
          { action: "fill", target: { label: "Password" }, value: "DemoPass123!" },
          { action: "click", target: { role: "button", name: "Sign In" } },
          { action: "assertText", target: { role: "status" }, value: "Welcome back, organizer@jiit.ac.in" },
        ],
        expectedStatus: "passed",
        expectedErrorCategory: "none",
      },
      {
        claimId: "C3",
        runId: "run-c3",
        steps: [
          { action: "navigate", url: "/events/new" },
          { action: "fill", target: { label: "Event Title" }, value: "Reliability Summit" },
          { action: "fill", target: { label: "Venue" }, value: "LT-4" },
          { action: "fill", target: { label: "Date" }, value: "2027-01-10" },
          { action: "click", target: { role: "button", name: "Publish Event" } },
          { action: "assertText", target: { role: "status" }, value: "Event published: Reliability Summit" },
        ],
        expectedStatus: "passed",
        expectedErrorCategory: "none",
      },
      {
        claimId: "C4",
        runId: "run-c4",
        steps: [
          { action: "navigate", url: "/events" },
          { action: "click", target: { role: "button", name: "Register for Event" } },
          { action: "fill", target: { label: "Email" }, value: "rohan@jiit.ac.in" },
          { action: "click", target: { role: "button", name: "Submit Registration" } },
          { action: "assertText", target: { role: "status" }, value: "Registration successful for rohan@jiit.ac.in" },
          { action: "navigate", url: "/events/participants" },
          { action: "assertText", value: "rohan@jiit.ac.in" },
        ],
        expectedStatus: "passed",
        expectedErrorCategory: "none",
      },
      {
        claimId: "C5",
        runId: "run-c5",
        steps: [
          { action: "navigate", url: "/events/participants" },
          { action: "click", target: { role: "button", name: "Export Participants CSV" } },
          { action: "assertText", value: "Export ready: participants.csv" },
        ],
        expectedStatus: "failed",
        expectedErrorCategory: "assertion_failed",
      },
    ];

    const evaluations: ClaimEvaluation[] = [];

    for (const s of scenarios) {
      const output = await executeTestRun({
        runId: s.runId,
        targetUrl: server.baseUrl,
        rawSteps: s.steps,
        stepTimeoutMs: 3000,
        overallTimeoutMs: 20000,
        securityOptions: { allowLocalTargets: true },
      });

      assert.equal(output.status, s.expectedStatus, `Claim ${s.claimId} status mismatch`);
      assert.equal(
        output.errorCategory,
        s.expectedErrorCategory,
        `Claim ${s.claimId} errorCategory mismatch`,
      );
      assert.ok(
        output.artifacts.some((a) => a.evidenceType === "screenshot" && a.sha256.length === 64),
        `Claim ${s.claimId} missing hashed screenshot`,
      );
      assert.ok(
        output.artifacts.some((a) => a.evidenceType === "trace" && a.sha256.length === 64),
        `Claim ${s.claimId} missing hashed trace.zip`,
      );

      if (s.claimId === "C5") {
        assert.ok(
          output.failedRequests.some((r) => r.status === 500),
          "Broken export should record HTTP 500 network failure",
        );
      }

      const evaluation = evaluateClaimStatus({
        claimId: s.claimId,
        linkedTests: [
          {
            testCaseId: `tc-${s.claimId}`,
            requiredForVerification: true,
            enabled: true,
            currentDefinitionSha256: output.definitionSha256,
          },
        ],
        latestCompletedRunsByTestId: {
          [`tc-${s.claimId}`]: {
            runId: s.runId,
            status: output.status,
            errorCategory: output.errorCategory,
            definitionSha256: output.definitionSha256,
            completedAt: new Date().toISOString(),
          },
        },
      });
      evaluations.push(evaluation);
    }

    // Add an unlinked C6 claim to confirm Untested status stays honest
    evaluations.push(
      evaluateClaimStatus({
        claimId: "C6",
        linkedTests: [],
        latestCompletedRunsByTestId: {},
      }),
    );

    const coverage = calculateProjectCoverage(evaluations);
    assert.equal(coverage.totalClaims, 6);
    assert.equal(coverage.verifiedClaims, 4);
    assert.equal(coverage.failedClaims, 1);
    assert.equal(coverage.untestedClaims, 1);

    // Confirm SSRF protection blocks metadata endpoint without launching browser
    const ssrfBlocked = await executeTestRun({
      runId: "run-ssrf",
      targetUrl: "http://169.254.169.254/latest/meta-data/",
      rawSteps: [
        { action: "navigate", url: "/" },
        { action: "assertText", value: "ami-id" },
      ],
      securityOptions: { allowLocalTargets: false },
    });
    assert.equal(ssrfBlocked.status, "inconclusive");
    assert.equal(ssrfBlocked.errorCategory, "invalid_definition");

    // Confirm missing element produces element_not_found rather than assertion_failed
    const missingEl = await executeTestRun({
      runId: "run-missing-el",
      targetUrl: server.baseUrl,
      rawSteps: [
        { action: "navigate", url: "/events" },
        { action: "click", target: { role: "button", name: "Nonexistent Button" } },
        { action: "assertText", value: "Ok" },
      ],
      stepTimeoutMs: 700,
      securityOptions: { allowLocalTargets: true },
    });
    assert.equal(missingEl.status, "failed");
    assert.equal(missingEl.errorCategory, "element_not_found");
    assert.ok(canonicalizeSteps(scenarios[0].steps).length > 0);

    // Confirm Playwright Live Page Element Scanner extracts interactive locators
    const scanResult = await scanLivePageElements({
      targetUrl: `${server.baseUrl}/events`,
      securityOptions: { allowLocalTargets: true },
    });
    assert.ok(scanResult.elements.length > 0);
    assert.ok(
      scanResult.elements.some(
        (el) => el.kind === "button" && el.label.includes("Register"),
      ),
    );
  } finally {
    await server.close();
  }
});
