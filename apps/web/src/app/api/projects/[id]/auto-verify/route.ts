import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import {
  ALLOWED_ROLES,
  TestStepSchema,
  hasAtLeastOneAssertion,
  type PageScanResult,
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
          claimCodes: { type: "array", items: { type: "string" } },
          steps: { type: "array", items: { type: "object" } },
        },
        required: ["name", "steps"],
      },
    },
  },
  required: ["tests"],
};

interface GeneratedTestDraft {
  name: string;
  description: string;
  claimIds: string[];
  steps: TestStep[];
}

async function draftTestsWithGemini(input: {
  applicationUrl: string;
  claims: Array<{ id: string; code: string; title: string; expected_behaviour: string }>;
  scan: PageScanResult | null;
}): Promise<GeneratedTestDraft[]> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey || input.claims.length === 0) return [];

  const systemInstruction = [
    "You are a QA automation architect generating 1 to 3 concise, reliable Playwright JSON DSL tests for PROOFTRAIL.",
    "Never output JavaScript or CSS selectors. Use ONLY these actions:",
    '- {"action":"navigate","url":"/relative-path"}',
    `- {"action":"click","target":{"role":"button|link|...","name":"..."}} (allowed roles: ${ALLOWED_ROLES.join(", ")})`,
    '- {"action":"fill","target":{"label":"..." OR "placeholder":"..."},"value":"..."}',
    '- {"action":"assertText","target":{"role":"heading"} (optional),"value":"expected visible text"}',
    '- {"action":"assertUrl","value":"/"}',
    '- {"action":"assertVisible","target":{"role":"heading","name":"..."}}',
    '- {"action":"screenshot","label":"auto-evidence"}',
    "Every test MUST start with navigate and include at least one assertion + a screenshot step.",
    "If scannedElements are provided, prefer ONLY exact labels/names/roles from scannedElements so tests succeed reliably.",
  ].join("\n");

  const promptPayload = JSON.stringify(
    {
      applicationUrl: input.applicationUrl,
      claims: input.claims.slice(0, 6).map((c) => ({
        code: c.code,
        title: c.title,
        expectedBehaviour: c.expected_behaviour,
      })),
      scannedPageTitle: input.scan?.title ?? "",
      scannedElements: input.scan?.elements?.slice(0, 35) ?? [],
      visibleTextSnippets: input.scan?.textSnippets?.slice(0, 12) ?? [],
    },
    null,
    2,
  );

  try {
    const ai = new GoogleGenAI({ apiKey });
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: systemInstruction,
      input: `Generate 1 to 3 deterministic JSON tests covering the top claims:\n${promptPayload}`,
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
    for (const rawTest of (parsed.tests ?? []).slice(0, 3)) {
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

      const codes = Array.isArray(rawTest.claimCodes)
        ? rawTest.claimCodes.map((x) => String(x).toUpperCase())
        : [];
      const matchedIds = codes
        .map((code) => claimByCode.get(code))
        .filter((id): id is string => Boolean(id));

      drafts.push({
        name:
          typeof rawTest.name === "string" && rawTest.name.trim().length >= 2
            ? rawTest.name.trim().slice(0, 110)
            : `Auto Test ${drafts.length + 1}`,
        description:
          typeof rawTest.description === "string"
            ? rawTest.description.trim().slice(0, 400)
            : "Auto-generated Playwright verification flow.",
        claimIds: matchedIds.length > 0 ? matchedIds : [input.claims[0].id],
        steps: validSteps,
      });
    }
    return drafts;
  } catch {
    return [];
  }
}

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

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

  let claims = existingClaims ?? [];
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
    if (createdClaim) claims = [createdClaim];
  }

  let createdTestsCount = 0;

  if ((existingTests ?? []).length === 0 && claims.length > 0) {
    const scanResult = (latestScan?.result_json as PageScanResult | null) ?? null;
    let drafts = await draftTestsWithGemini({
      applicationUrl: appUrl,
      claims,
      scan: scanResult,
    });

    // Deterministic zero-AI fallback if Gemini is unavailable or produced no drafts
    if (drafts.length === 0) {
      const firstText = scanResult?.textSnippets?.find((t) => t.trim().length >= 3);
      const smokeSteps: TestStep[] = [
        { action: "navigate", url: "/" },
        firstText
          ? { action: "assertText", value: firstText.slice(0, 80) }
          : { action: "assertUrl", value: "/" },
        { action: "screenshot", label: "landing-evidence" },
      ];
      drafts = [
        {
          name: "Core UI & Landing Verification",
          description: "Auto-generated smoke verification against the live deployed URL.",
          claimIds: [claims[0].id],
          steps: smokeSteps,
        },
      ];
    }

    for (const draft of drafts) {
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
