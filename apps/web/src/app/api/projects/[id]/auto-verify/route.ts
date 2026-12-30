import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import {
  ALLOWED_ROLES,
  TestStepSchema,
  hasAtLeastOneAssertion,
  validateUrlSyntaxAndHost,
  type PageScanResult,
  type ScannedElement,
  type TargetLocator,
  type TestStep,
} from "@prooftrail/shared";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";
import { hashStepsCanonical } from "@/lib/hash";
import { enqueueProjectVerificationRun } from "@/lib/run-enqueuer";

const AUTO_DRAFT_SCHEMA = {
  type: "object",
  properties: {
    tests: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          claimCode: { type: "string" },
          steps: { type: "array", items: { type: "object" } },
        },
        required: ["name", "claimCode", "steps"],
      },
    },
  },
  required: ["tests"],
};

interface ClaimRow {
  id: string;
  code: string;
  title: string;
  expected_behaviour: string;
}

interface GeneratedTestDraft {
  name: string;
  description: string;
  claimIds: string[];
  steps: TestStep[];
}

function stripTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Fast SSRF-checked HTML probe used when the async Playwright page_scans job
 * hasn't finished yet, so auto-verify always has real routes, buttons, and headings.
 */
async function fetchQuickPageContext(targetUrl: string): Promise<PageScanResult | null> {
  const allowLocal = process.env.ALLOW_LOCAL_TARGETS === "true";
  const check = validateUrlSyntaxAndHost(targetUrl, { allowLocalTargets: allowLocal });
  if (!check.allowed) return null;

  try {
    const res = await fetch(targetUrl, {
      redirect: "manual",
      signal: AbortSignal.timeout(3000),
      headers: { "User-Agent": "ProofTrail-Verifier/1.0" },
    });
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 120_000);

    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? stripTags(titleMatch[1]).slice(0, 120) : "";

    const elements: ScannedElement[] = [];
    const textSnippets: string[] = [];
    const links: Array<{ text: string; href: string }> = [];

    for (const m of html.matchAll(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi)) {
      const txt = stripTags(m[1]).slice(0, 100);
      if (txt) {
        textSnippets.push(txt);
        elements.push({
          kind: "heading",
          label: txt,
          suggestedAction: "assertText",
          target: { role: "heading", name: txt },
        });
      }
      if (textSnippets.length >= 10) break;
    }

    for (const m of html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/gi)) {
      const txt = stripTags(m[1]).slice(0, 80);
      if (txt) {
        elements.push({
          kind: "button",
          label: txt,
          suggestedAction: "click",
          target: { role: "button", name: txt },
        });
      }
      if (elements.length >= 30) break;
    }

    for (const m of html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      const href = m[1].trim();
      const txt = stripTags(m[2]).slice(0, 80);
      if (txt && href && !href.startsWith("javascript:") && !href.startsWith("#")) {
        links.push({ text: txt, href: href.slice(0, 160) });
        elements.push({
          kind: "link",
          label: txt,
          suggestedAction: "click",
          target: { role: "link", name: txt },
        });
      }
      if (links.length >= 15) break;
    }

    return {
      url: targetUrl,
      finalUrl: targetUrl,
      title,
      scannedAt: new Date().toISOString(),
      elements: elements.slice(0, 45),
      textSnippets: textSnippets.slice(0, 15),
      links,
    };
  } catch {
    return null;
  }
}

async function draftTestsWithGemini(input: {
  applicationUrl: string;
  claims: ClaimRow[];
  scan: PageScanResult | null;
}): Promise<GeneratedTestDraft[]> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey || input.claims.length === 0) return [];

  const systemInstruction = [
    "You are a QA automation architect generating ONE functional Playwright JSON DSL test PER claim.",
    "Never output JavaScript or CSS selectors. Use ONLY these actions:",
    '- {"action":"navigate","url":"/relative-path"}',
    `- {"action":"click","target":{"role":"button|link|...","name":"..."}} (allowed roles: ${ALLOWED_ROLES.join(", ")})`,
    '- {"action":"fill","target":{"label":"..." OR "placeholder":"..."},"value":"..."}',
    '- {"action":"waitFor","target":{"role":"heading|status|button"},"timeoutMs":4000}',
    '- {"action":"assertText","target":{"role":"heading"} (optional),"value":"stable observed text"}',
    '- {"action":"assertUrl","value":"/"}',
    '- {"action":"assertVisible","target":{"role":"button|heading|link","name":"..."}}',
    '- {"action":"screenshot","label":"evidence"}',
    "CRITICAL POST-CLICK & GROUNDING RULES (ZERO FALSE FAILURES):",
    "1. Every test MUST start with navigate and end with screenshot.",
    "2. If a test clicks a button/link/card from exploredPaths (viaClickText), the next assertion MUST assert ONLY from that flow's postClickAppearedText or postClickElements (for instance, if clicking 'Login / Sign Up' opened modalDetected=true showing 'Secure Login', assert 'Secure Login' — NEVER assert background landing text that got covered by the modal!).",
    "3. If no click happens, assert ONLY from rootPageElements or rootTextSnippets.",
    "4. Prefer real interactive actions (fill input + click button) whenever inputs exist in the target view.",
    "5. NEVER assert timestamps, clocks (e.g. 18:13:12), or invented words not present in the scan.",
  ].join("\n");

  const promptPayload = JSON.stringify(
    {
      applicationUrl: input.applicationUrl,
      claims: input.claims.slice(0, 8).map((c) => ({
        claimCode: c.code,
        title: c.title,
        expectedBehaviour: c.expected_behaviour,
      })),
      rootPageTitle: input.scan?.title ?? "",
      discoveredLinks: input.scan?.links?.slice(0, 12) ?? [],
      rootPageElements: input.scan?.elements?.slice(0, 35) ?? [],
      rootTextSnippets: input.scan?.textSnippets?.slice(0, 15) ?? [],
      exploredFlows: (input.scan?.exploredPaths ?? []).map((p) => ({
        clicked: p.viaClickText,
        reachedPath: p.path,
        modalDetected: Boolean(p.modalDetected),
        postClickAppearedText: (p.appearedTextSnippets ?? p.textSnippets).slice(0, 10),
        postClickElements: p.elements.slice(0, 20),
      })),
    },
    null,
    2,
  );

  try {
    const ai = new GoogleGenAI({ apiKey });
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: systemInstruction,
      input: `Generate 1 independent JSON test for EACH claimCode listed:\n${promptPayload}`,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: AUTO_DRAFT_SCHEMA,
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) return [];
    const parsed = JSON.parse(text) as { tests?: Array<Record<string, unknown>> };
    const claimByCode = new Map(input.claims.map((c) => [c.code.toUpperCase(), c.id]));

    const drafts: GeneratedTestDraft[] = [];
    for (const rawTest of (parsed.tests ?? []).slice(0, 8)) {
      const rawSteps = Array.isArray(rawTest.steps) ? rawTest.steps : [];
      const validSteps: TestStep[] = [];
      for (const s of rawSteps.slice(0, 20)) {
        const checked = TestStepSchema.safeParse(s);
        if (checked.success) validSteps.push(checked.data);
      }
      if (validSteps.length === 0) continue;
      if (!hasAtLeastOneAssertion(validSteps)) {
        validSteps.push({ action: "assertUrl", value: "/" });
      }

      const code = String(rawTest.claimCode ?? "").trim().toUpperCase();
      const matchedId = claimByCode.get(code);
      if (!matchedId) continue;

      drafts.push({
        name:
          typeof rawTest.name === "string" && rawTest.name.trim().length >= 2
            ? rawTest.name.trim().slice(0, 110)
            : `${code}: Automated Verification`,
        description:
          typeof rawTest.description === "string"
            ? rawTest.description.trim().slice(0, 400)
            : `Automated verification for ${code}.`,
        claimIds: [matchedId],
        steps: validSteps,
      });
    }
    return drafts;
  } catch {
    return [];
  }
}

function buildFallbackTestForClaim(claim: ClaimRow, scan: PageScanResult | null): GeneratedTestDraft {
  const keywords = `${claim.title} ${claim.expected_behaviour}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4);

  // Check explored inner pages/modals first (only assert text that actually appeared after the click!)
  const exploredMatch = scan?.exploredPaths?.find((ep) => {
    const appeared = ep.appearedTextSnippets ?? ep.textSnippets;
    const hay = `${ep.title} ${ep.viaClickText ?? ""} ${appeared.join(" ")}`.toLowerCase();
    return keywords.some((k) => hay.includes(k)) && appeared.length > 0;
  });

  if (exploredMatch) {
    const appeared = exploredMatch.appearedTextSnippets ?? exploredMatch.textSnippets;
    const observedText = appeared.find((t) => t.trim().length >= 3);
    const steps: TestStep[] = [{ action: "navigate", url: "/" }];
    if (exploredMatch.viaClickText) {
      steps.push({
        action: "click",
        target: { text: exploredMatch.viaClickText },
      });
    }
    steps.push(
      observedText
        ? { action: "assertText", value: observedText.slice(0, 60) }
        : { action: "assertUrl", value: exploredMatch.path || "/" },
    );
    steps.push({ action: "screenshot", label: `${claim.code.toLowerCase()}-evidence` });
    return {
      name: `${claim.code}: ${claim.title.slice(0, 90)}`,
      description: claim.expected_behaviour.slice(0, 350),
      claimIds: [claim.id],
      steps,
    };
  }

  const matchingLink = scan?.links?.find((l) => {
    const hay = `${l.text} ${l.href}`.toLowerCase();
    return keywords.some((k) => hay.includes(k));
  });

  const targetPath =
    matchingLink?.href && matchingLink.href.startsWith("/") && !matchingLink.href.startsWith("//")
      ? matchingLink.href
      : "/";

  // Build functional interaction steps when inputs or buttons exist on the page
  const firstInput = scan?.elements?.find((el) => el.kind === "input");
  const matchingButton =
    scan?.elements?.find(
      (el) =>
        el.kind === "button" &&
        keywords.some((k) => el.label.toLowerCase().includes(k)),
    ) ?? scan?.elements?.find((el) => el.kind === "button");
  const stableHeading = scan?.elements?.find((el) => el.kind === "heading");

  const steps: TestStep[] = [{ action: "navigate", url: targetPath }];

  if (firstInput) {
    const fillStep = {
      action: "fill" as const,
      target: firstInput.target as TargetLocator,
      value: firstInput.sampleValue ?? "Test verification workflow",
    };
    if (TestStepSchema.safeParse(fillStep).success) {
      steps.push(fillStep);
    }
  }

  if (matchingButton && matchingButton.target.role === "button") {
    steps.push({
      action: "assertVisible",
      target: { role: "button", name: matchingButton.label },
    });
  } else if (matchingLink) {
    steps.push({ action: "assertText", value: matchingLink.text.slice(0, 60) });
  } else if (stableHeading) {
    steps.push({ action: "assertText", value: stableHeading.label.slice(0, 60) });
  } else {
    steps.push({ action: "assertUrl", value: targetPath });
  }

  steps.push({ action: "screenshot", label: `${claim.code.toLowerCase()}-evidence` });

  return {
    name: `${claim.code}: ${claim.title.slice(0, 90)}`,
    description: claim.expected_behaviour.slice(0, 350),
    claimIds: [claim.id],
    steps,
  };
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  const { searchParams } = new URL(req.url);
  const regenerate = searchParams.get("regenerate") === "true";

  const appUrl = (ownership.project.application_url ?? "").trim();
  if (!appUrl) {
    return jsonError(
      "This project has no Deployed Application URL yet. Add a live URL to run automated browser tests.",
      400,
    );
  }

  const [{ data: existingClaims }, { data: existingTests }, { data: latestScan }] =
    await Promise.all([
      auth.supabase
        .from("claims")
        .select("id, code, title, expected_behaviour")
        .eq("project_id", projectId)
        .order("code"),
      auth.supabase
        .from("test_cases")
        .select("id")
        .eq("project_id", projectId)
        .eq("enabled", true),
      auth.supabase
        .from("page_scans")
        .select("status, result_json")
        .eq("project_id", projectId)
        .eq("status", "completed")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

  let claims = (existingClaims ?? []) as ClaimRow[];
  if (claims.length === 0) {
    const { data: createdClaim } = await auth.supabase
      .from("claims")
      .insert({
        project_id: projectId,
        code: "C1",
        title: "Application loads and renders primary UI",
        description: "Auto-created baseline availability claim",
        expected_behaviour: "Deployed URL loads cleanly and renders visible UI content.",
        priority: "high",
      })
      .select("id, code, title, expected_behaviour")
      .single();
    if (createdClaim) claims = [createdClaim as ClaimRow];
  }

  if (regenerate) {
    await auth.supabase.from("test_cases").delete().eq("project_id", projectId);
  }

  // Find which claims currently have ZERO enabled linked tests
  const claimIds = claims.map((c) => c.id);
  const { data: existingLinks } =
    !regenerate && claimIds.length > 0
      ? await auth.supabase
          .from("claim_test_links")
          .select("claim_id, test_case_id")
          .in("claim_id", claimIds)
      : { data: [] };

  const enabledTestSet = regenerate
    ? new Set<string>()
    : new Set((existingTests ?? []).map((t) => t.id));
  const coveredClaimIds = new Set(
    (existingLinks ?? [])
      .filter((l) => enabledTestSet.has(l.test_case_id))
      .map((l) => l.claim_id),
  );
  const uncoveredClaims = claims.filter((c) => !coveredClaimIds.has(c.id));

  let createdTestsCount = 0;

  if (uncoveredClaims.length > 0) {
    let scanResult = regenerate ? null : ((latestScan?.result_json as PageScanResult | null) ?? null);

    // Wait briefly (up to 12s) for the worker's Chromium scan if one isn't completed yet
    if (!scanResult) {
      const { data: activeScan } = await auth.supabase
        .from("page_scans")
        .select("id, status")
        .eq("project_id", projectId)
        .in("status", ["queued", "running"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      let scanIdToWait = activeScan?.id ?? null;
      if (!scanIdToWait) {
        const { data: queued } = await auth.supabase
          .from("page_scans")
          .insert({
            project_id: projectId,
            requested_by: auth.user.id,
            target_url: appUrl,
            status: "queued",
          })
          .select("id")
          .single();
        scanIdToWait = queued?.id ?? null;
      }

      if (scanIdToWait) {
        const deadline = Date.now() + 18000;
        while (Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 1200));
          const { data: polled } = await auth.supabase
            .from("page_scans")
            .select("status, result_json")
            .eq("id", scanIdToWait)
            .maybeSingle();
          if (polled?.status === "completed" && polled.result_json) {
            scanResult = polled.result_json as PageScanResult;
            break;
          }
          if (polled?.status === "failed") break;
        }
      }
    }

    if (!scanResult) {
      scanResult = await fetchQuickPageContext(appUrl);
    }

    const aiDrafts = await draftTestsWithGemini({
      applicationUrl: appUrl,
      claims: uncoveredClaims,
      scan: scanResult,
    });

    const aiCoveredIds = new Set(aiDrafts.flatMap((d) => d.claimIds));
    const missingAfterAi = uncoveredClaims
      .filter((c) => !aiCoveredIds.has(c.id))
      .map((c) => buildFallbackTestForClaim(c, scanResult));

    const allNewDrafts = [...aiDrafts, ...missingAfterAi];

    for (const draft of allNewDrafts) {
      const sha = hashStepsCanonical(draft.steps);
      const { data: tc } = await auth.supabase
        .from("test_cases")
        .insert({
          project_id: projectId,
          name: draft.name,
          description: draft.description,
          enabled: true,
          steps_json: draft.steps,
          definition_version: 1,
          definition_sha256: sha,
        })
        .select("id")
        .single();

      if (tc) {
        createdTestsCount += 1;
        await auth.supabase.from("claim_test_links").insert(
          draft.claimIds.map((claimId) => ({
            claim_id: claimId,
            test_case_id: tc.id,
            required_for_verification: true,
          })),
        );
      }
    }
  }

  const outcome = await enqueueProjectVerificationRun({
    supabase: auth.supabase,
    projectId,
    defaultApplicationUrl: appUrl,
    triggeredByUserId: auth.user.id,
    triggerSource: "manual",
  });

  if (!outcome.ok) {
    return jsonError(outcome.error, outcome.status);
  }

  return NextResponse.json(
    {
      createdTestsCount,
      verificationRunId: outcome.verificationRunId,
      testRunIds: outcome.testRunIds,
      queuedCount: outcome.queuedCount,
    },
    { status: 202 },
  );
}
