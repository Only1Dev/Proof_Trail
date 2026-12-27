import fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import {
  calculateProjectCoverage,
  evaluateClaimStatus,
  type ClaimEvaluation,
  type TestStep,
} from "@prooftrail/shared";
import { handleDemoRequest } from "@prooftrail/demo-target";
import { executeTestRun, type ExecutionOutput } from "./executor.js";

interface DemoClaimDef {
  code: string;
  title: string;
  expectedBehaviour: string;
  steps?: TestStep[];
}

const DEMO_CLAIMS: DemoClaimDef[] = [
  {
    code: "C1",
    title: "Users can register an account",
    expectedBehaviour: "Submitting valid email, password, and role confirms account creation.",
    steps: [
      { action: "navigate", url: "/register" },
      { action: "fill", target: { label: "Email" }, value: "ananya@jiit.ac.in" },
      { action: "fill", target: { label: "Password" }, value: "StrongPass123!" },
      { action: "select", target: { label: "Account Role" }, value: "student" },
      { action: "click", target: { role: "button", name: "Create Account" } },
      { action: "assertText", target: { role: "status" }, value: "Account created for ananya@jiit.ac.in" },
      { action: "screenshot", label: "c1-register" },
    ],
  },
  {
    code: "C2",
    title: "Users can log in",
    expectedBehaviour: "Valid seeded credentials sign in and display welcome banner.",
    steps: [
      { action: "navigate", url: "/login" },
      { action: "fill", target: { label: "Email" }, value: "organizer@jiit.ac.in" },
      { action: "fill", target: { label: "Password" }, value: "DemoPass123!" },
      { action: "click", target: { role: "button", name: "Sign In" } },
      { action: "assertText", target: { role: "status" }, value: "Welcome back, organizer@jiit.ac.in" },
      { action: "screenshot", label: "c2-login" },
    ],
  },
  {
    code: "C3",
    title: "Organizers can create events",
    expectedBehaviour: "Event publishing form persists event and shows confirmation.",
    steps: [
      { action: "navigate", url: "/events/new" },
      { action: "fill", target: { label: "Event Title" }, value: "AI Reliability Track" },
      { action: "fill", target: { label: "Venue" }, value: "JIIT Auditorium" },
      { action: "fill", target: { label: "Date" }, value: "2027-01-12" },
      { action: "click", target: { role: "button", name: "Publish Event" } },
      { action: "assertText", target: { role: "status" }, value: "Event published: AI Reliability Track" },
      { action: "screenshot", label: "c3-create-event" },
    ],
  },
  {
    code: "C4",
    title: "Students can register for events & appear in participant list",
    expectedBehaviour: "Student registration appears immediately in /events/participants.",
    steps: [
      { action: "navigate", url: "/events" },
      { action: "click", target: { role: "button", name: "Register for Event" } },
      { action: "fill", target: { label: "Email" }, value: "rohan@jiit.ac.in" },
      { action: "click", target: { role: "button", name: "Submit Registration" } },
      { action: "assertText", target: { role: "status" }, value: "Registration successful for rohan@jiit.ac.in" },
      { action: "navigate", url: "/events/participants" },
      { action: "assertText", value: "rohan@jiit.ac.in" },
      { action: "screenshot", label: "c4-participant-list" },
    ],
  },
  {
    code: "C5",
    title: "Organizers can export participants as CSV",
    expectedBehaviour: "Export status confirms participants.csv is ready.",
    steps: [
      { action: "navigate", url: "/events/participants" },
      { action: "click", target: { role: "button", name: "Export Participants CSV" } },
      { action: "assertText", value: "Export ready: participants.csv" },
    ],
  },
  {
    code: "C6",
    title: "Organizers receive daily email digest",
    expectedBehaviour: "Daily email summary sent to organizers (intentionally unlinked).",
  },
];

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function main(): Promise<void> {
  const outRoot = path.resolve(process.cwd(), "output", "local-demo");
  await fs.rm(outRoot, { recursive: true, force: true });
  await fs.mkdir(outRoot, { recursive: true });

  const server = http.createServer((req, res) => {
    void handleDemoRequest(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[PROOFTRAIL Local Demo] Demo Target running at ${baseUrl}`);

  const evaluations: ClaimEvaluation[] = [];
  const resultsByClaim = new Map<string, { output: ExecutionOutput; runDir: string }>();

  try {
    for (const claim of DEMO_CLAIMS) {
      if (!claim.steps) {
        evaluations.push(
          evaluateClaimStatus({
            claimId: claim.code,
            linkedTests: [],
            latestCompletedRunsByTestId: {},
          }),
        );
        console.log(`[${claim.code}] UNTESTED — ${claim.title}`);
        continue;
      }

      const runId = `local-${claim.code.toLowerCase()}`;
      const output = await executeTestRun({
        runId,
        targetUrl: baseUrl,
        rawSteps: claim.steps,
        stepTimeoutMs: 3500,
        overallTimeoutMs: 25000,
        securityOptions: { allowLocalTargets: true },
      });

      const runDir = path.join(outRoot, runId);
      await fs.mkdir(runDir, { recursive: true });
      for (const art of output.artifacts) {
        await fs.writeFile(path.join(runDir, art.fileName), art.buffer);
      }
      await fs.writeFile(
        path.join(runDir, "result.json"),
        JSON.stringify(
          {
            runId,
            claimCode: claim.code,
            status: output.status,
            errorCategory: output.errorCategory,
            errorSummary: output.errorSummary,
            definitionSha256: output.definitionSha256,
            stepResults: output.stepResults,
            consoleErrors: output.consoleErrors,
            failedRequests: output.failedRequests,
            artifacts: output.artifacts.map((a) => ({
              type: a.evidenceType,
              fileName: a.fileName,
              sizeBytes: a.sizeBytes,
              sha256: a.sha256,
            })),
          },
          null,
          2,
        ),
      );

      resultsByClaim.set(claim.code, { output, runDir });

      const evaluation = evaluateClaimStatus({
        claimId: claim.code,
        linkedTests: [
          {
            testCaseId: `tc-${claim.code}`,
            requiredForVerification: true,
            enabled: true,
            currentDefinitionSha256: output.definitionSha256,
          },
        ],
        latestCompletedRunsByTestId: {
          [`tc-${claim.code}`]: {
            runId,
            status: output.status,
            errorCategory: output.errorCategory,
            definitionSha256: output.definitionSha256,
            completedAt: new Date().toISOString(),
          },
        },
      });
      evaluations.push(evaluation);
      console.log(
        `[${claim.code}] ${evaluation.status.toUpperCase()} (${output.errorCategory}) — ${claim.title}`,
      );
    }

    const coverage = calculateProjectCoverage(evaluations);
    const cardsHtml = DEMO_CLAIMS.map((claim, idx) => {
      const ev = evaluations[idx];
      const res = resultsByClaim.get(claim.code);
      const screenshots = res
        ? res.output.artifacts
            .filter((a) => a.evidenceType === "screenshot")
            .map(
              (a) =>
                `<div class="shot"><img src="./local-${claim.code.toLowerCase()}/${escapeHtml(a.fileName)}" alt="${escapeHtml(a.fileName)}" /><div class="meta">${escapeHtml(a.fileName)} &middot; sha256:${a.sha256.slice(0, 14)}...</div></div>`,
            )
            .join("")
        : "";
      const errBlock = res?.output.errorSummary
        ? `<div class="err">${escapeHtml(res.output.errorSummary)}</div>`
        : "";

      return `<div class="card">
        <div class="row"><strong>${escapeHtml(claim.code)}: ${escapeHtml(claim.title)}</strong><span class="badge ${ev.status}">${ev.status}</span></div>
        <p class="reason">${escapeHtml(ev.reason)}</p>
        ${errBlock}
        <div class="shots">${screenshots}</div>
      </div>`;
    }).join("");

    const reportHtml = `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><title>PROOFTRAIL Local Verification Report</title>
<style>
  body { font-family: system-ui, sans-serif; max-width: 920px; margin: 32px auto; padding: 0 16px; background: #f8fafc; color: #0f172a; }
  .summary { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin: 20px 0; }
  .stat { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin-bottom: 14px; }
  .row { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .badge { padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; text-transform: uppercase; }
  .verified { background: #dcfce7; color: #166534; }
  .failed { background: #fee2e2; color: #991b1b; }
  .untested { background: #e2e8f0; color: #334155; }
  .reason { font-size: 13px; color: #475569; }
  .err { background: #fee2e2; color: #991b1b; padding: 10px; border-radius: 6px; font-size: 12px; margin: 8px 0; }
  .shots { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; margin-top: 10px; }
  .shot img { width: 100%; border: 1px solid #cbd5e1; border-radius: 6px; }
  .meta { font-family: monospace; font-size: 11px; color: #475569; margin-top: 4px; }
</style></head><body>
  <h1>PROOFTRAIL — Local Verification Report (JIIT EventHub)</h1>
  <p>Generated live by Playwright against ${escapeHtml(baseUrl)} at ${new Date().toISOString()}</p>
  <div class="summary">
    <div class="stat"><div>Total</div><strong>${coverage.totalClaims}</strong></div>
    <div class="stat"><div>Verified</div><strong>${coverage.verifiedClaims}</strong></div>
    <div class="stat"><div>Failed</div><strong>${coverage.failedClaims}</strong></div>
    <div class="stat"><div>Untested</div><strong>${coverage.untestedClaims}</strong></div>
    <div class="stat"><div>Coverage</div><strong>${coverage.verifiedPercentage}%</strong></div>
  </div>
  ${cardsHtml}
</body></html>`;

    const reportPath = path.join(outRoot, "report.html");
    await fs.writeFile(reportPath, reportHtml);
    console.log(`\n[PROOFTRAIL Local Demo] Report written to: ${reportPath}`);
    console.log(
      `[PROOFTRAIL Local Demo] Summary: ${coverage.verifiedClaims}/${coverage.totalClaims} verified, ${coverage.failedClaims} failed, ${coverage.untestedClaims} untested`,
    );
  } finally {
    await server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
