import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { executeTestRun } from "./executor.js";
import { scanLivePageElements } from "./scanner.js";
import { getSecurityOptionsFromEnv } from "./security.js";
import { uploadEvidenceArtifacts } from "./storage.js";

function loadLocalEnvIfPresent(): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(currentDir, "..", ".env"),
  ];
  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim();
      if (!(key in process.env)) {
        process.env[key] = value;
      }
    }
    break;
  }
}

loadLocalEnvIfPresent();

interface ClaimedTestRunRow {
  id: string;
  verification_run_id: string | null;
  project_id: string;
  test_case_id: string | null;
  test_name_snapshot: string;
  target_url_snapshot: string;
  steps_snapshot_json: unknown;
}

interface ClaimedPageScanRow {
  id: string;
  project_id: string;
  target_url: string;
}

let missingScanRpcWarned = false;

const workerId = process.env.WORKER_ID ?? `worker-${process.pid}`;
const pollIntervalMs = Number(process.env.POLL_INTERVAL_MS ?? 2000);
const stepTimeoutMs = Number(process.env.STEP_TIMEOUT_MS ?? 5000);
const overallTimeoutMs = Number(process.env.OVERALL_TIMEOUT_MS ?? 35000);
const leaseSeconds = Number(process.env.LEASE_SECONDS ?? 90);
const maxConcurrentRuns = Math.max(1, Number(process.env.MAX_CONCURRENT_RUNS ?? 1));

let shuttingDown = false;
let activeRuns = 0;
const lastHostRunAt = new Map<string, number>();
const HOST_COOLDOWN_MS = 1800;

function createServiceClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Configure apps/worker/.env first.",
    );
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function processRun(supabase: SupabaseClient, run: ClaimedTestRunRow): Promise<void> {
  const securityOptions = getSecurityOptionsFromEnv();
  console.log(`[worker:${workerId}] Claimed run ${run.id} (${run.test_name_snapshot})`);

  try {
    const host = new URL(run.target_url_snapshot).host;
    const last = lastHostRunAt.get(host) ?? 0;
    const waitMs = HOST_COOLDOWN_MS - (Date.now() - last);
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    lastHostRunAt.set(host, Date.now());
  } catch {
    // Ignore malformed URL here; executor/security validates next
  }

  try {
    const result = await executeTestRun({
      runId: run.id,
      targetUrl: run.target_url_snapshot,
      rawSteps: run.steps_snapshot_json,
      stepTimeoutMs,
      overallTimeoutMs,
      securityOptions,
      onHeartbeat: async () => {
        await supabase.rpc("renew_run_lease", {
          p_run_id: run.id,
          p_worker_id: workerId,
          p_lease_seconds: leaseSeconds,
        });
      },
    });

    const uploaded = await uploadEvidenceArtifacts({
      supabase,
      projectId: run.project_id,
      testRunId: run.id,
      artifacts: result.artifacts,
    });

    if (result.stepResults.length > 0) {
      const stepRows = result.stepResults.map((s) => ({
        test_run_id: run.id,
        step_index: s.stepIndex,
        action: s.action,
        status: s.status,
        duration_ms: s.durationMs,
        actual_result: s.actualResult,
        expected_result: s.expectedResult,
        error_category: s.errorCategory,
        error_message: s.errorMessage ?? null,
      }));
      const { error: stepsErr } = await supabase.from("test_results").insert(stepRows);
      if (stepsErr) {
        throw new Error(`Failed inserting test_results: ${stepsErr.message}`);
      }
    }

    if (uploaded.length > 0) {
      const evidenceRows = uploaded.map((e) => ({
        project_id: run.project_id,
        test_run_id: run.id,
        evidence_type: e.evidenceType,
        file_name: e.fileName,
        storage_path: e.storagePath,
        size_bytes: e.sizeBytes,
        sha256: e.sha256,
        captured_at: e.capturedAt,
        metadata_json: e.metadata,
      }));
      const { error: evErr } = await supabase.from("evidence").insert(evidenceRows);
      if (evErr) {
        throw new Error(`Failed inserting evidence: ${evErr.message}`);
      }
    }

    const { error: updateErr } = await supabase
      .from("test_runs")
      .update({
        status: result.status,
        error_category: result.errorCategory,
        completed_at: new Date().toISOString(),
        environment_json: result.environment,
        error_summary: result.errorSummary,
        console_errors_json: result.consoleErrors,
        failed_requests_json: result.failedRequests,
        lease_expires_at: null,
      })
      .eq("id", run.id);

    if (updateErr) {
      throw new Error(`Failed updating test_runs: ${updateErr.message}`);
    }

    if (run.verification_run_id) {
      await supabase.rpc("sync_verification_run_status", {
        p_verification_run_id: run.verification_run_id,
      });
    }

    console.log(
      `[worker:${workerId}] Completed run ${run.id} -> ${result.status} (${result.errorCategory}) in ${result.durationMs}ms`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[worker:${workerId}] Run ${run.id} failed in persistence/infra:`, msg);
    await supabase
      .from("test_runs")
      .update({
        status: "inconclusive",
        error_category: "infrastructure_error",
        completed_at: new Date().toISOString(),
        error_summary: msg.slice(0, 1000),
        lease_expires_at: null,
      })
      .eq("id", run.id);

    if (run.verification_run_id) {
      await supabase.rpc("sync_verification_run_status", {
        p_verification_run_id: run.verification_run_id,
      });
    }
  }
}

async function processPageScan(supabase: SupabaseClient, scan: ClaimedPageScanRow): Promise<void> {
  const securityOptions = getSecurityOptionsFromEnv();
  console.log(`[worker:${workerId}] Claimed page scan ${scan.id} (${scan.target_url})`);

  try {
    const result = await scanLivePageElements({
      targetUrl: scan.target_url,
      securityOptions,
      timeoutMs: 15000,
    });
    await supabase
      .from("page_scans")
      .update({
        status: "completed",
        result_json: result,
        completed_at: new Date().toISOString(),
        lease_expires_at: null,
      })
      .eq("id", scan.id);
    console.log(
      `[worker:${workerId}] Completed page scan ${scan.id} (${result.elements.length} elements)`,
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[worker:${workerId}] Page scan ${scan.id} failed:`, msg);
    await supabase
      .from("page_scans")
      .update({
        status: "failed",
        error_message: msg.slice(0, 800),
        completed_at: new Date().toISOString(),
        lease_expires_at: null,
      })
      .eq("id", scan.id);
  }
}

async function main(): Promise<void> {
  const supabase = createServiceClient();
  console.log(
    `[worker:${workerId}] Started (maxConcurrent=${maxConcurrentRuns}, pollMs=${pollIntervalMs}, allowLocalTargets=${process.env.ALLOW_LOCAL_TARGETS === "true"})`,
  );

  // Initial stale-run recovery
  try {
    await supabase.rpc("reap_stale_runs");
  } catch (err) {
    console.warn("[worker] Initial reap_stale_runs warning:", err);
  }

  const reaper = setInterval(() => {
    if (!shuttingDown) {
      void Promise.resolve(supabase.rpc("reap_stale_runs")).catch(() => {});
    }
  }, 30000);

  const handleSignal = (sig: string) => {
    console.log(`[worker:${workerId}] Received ${sig}, draining active runs (${activeRuns})...`);
    shuttingDown = true;
    clearInterval(reaper);
  };
  process.on("SIGINT", () => handleSignal("SIGINT"));
  process.on("SIGTERM", () => handleSignal("SIGTERM"));

  while (!shuttingDown) {
    if (activeRuns < maxConcurrentRuns) {
      const { data, error } = await supabase.rpc("claim_next_test_run", {
        p_worker_id: workerId,
        p_lease_seconds: leaseSeconds,
      });

      if (error) {
        console.error(`[worker:${workerId}] claim_next_test_run error:`, error.message);
      } else if (Array.isArray(data) && data.length > 0) {
        const claimed = data[0] as ClaimedTestRunRow;
        activeRuns += 1;
        void processRun(supabase, claimed).finally(() => {
          activeRuns -= 1;
        });
        continue;
      }

      const { data: scanData, error: scanErr } = await supabase.rpc("claim_next_page_scan", {
        p_worker_id: workerId,
        p_lease_seconds: 45,
      });

      if (scanErr) {
        if (scanErr.code === "PGRST202") {
          if (!missingScanRpcWarned) {
            console.warn(
              `[worker:${workerId}] claim_next_page_scan RPC not installed yet (run 005_page_scans.sql to enable Live Page Scanner).`,
            );
            missingScanRpcWarned = true;
          }
        } else {
          console.error(`[worker:${workerId}] claim_next_page_scan error:`, scanErr.message);
        }
      } else if (Array.isArray(scanData) && scanData.length > 0) {
        const claimedScan = scanData[0] as ClaimedPageScanRow;
        activeRuns += 1;
        void processPageScan(supabase, claimedScan).finally(() => {
          activeRuns -= 1;
        });
        continue;
      }
    }

    await new Promise((r) => setTimeout(r, pollIntervalMs));
  }

  while (activeRuns > 0) {
    await new Promise((r) => setTimeout(r, 250));
  }
  console.log(`[worker:${workerId}] Shutdown complete.`);
}

main().catch((err) => {
  console.error("[worker] Fatal startup error:", err);
  process.exit(1);
});
