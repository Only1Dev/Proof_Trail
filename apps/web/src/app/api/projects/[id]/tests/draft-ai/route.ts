import { NextResponse } from "next/server";
import { GoogleGenAI } from "@google/genai";
import {
  ALLOWED_ROLES,
  DraftTestWithAiSchema,
  TestStepSchema,
  hasAtLeastOneAssertion,
  type TestStep,
} from "@prooftrail/shared";
import { ensureProjectOwner, jsonError, requireAuthenticatedUser } from "@/lib/api-helpers";

const DRAFT_RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string" },
    description: { type: "string" },
    steps: {
      type: "array",
      items: { type: "object" },
    },
  },
  required: ["name", "steps"],
};

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return auth.response;

  const { id: projectId } = await context.params;
  const ownership = await ensureProjectOwner(auth.supabase, projectId, auth.user.id);
  if (ownership.response) return ownership.response;

  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    return jsonError(
      "GEMINI_API_KEY is not configured on the server yet. Add GEMINI_API_KEY to enable AI step drafting, or use the zero-AI Page Element Scanner above.",
      503,
    );
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonError("Invalid JSON request body.", 400);
  }

  const parsed = DraftTestWithAiSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("AI draft request validation failed.", 400, parsed.error.flatten());
  }

  const { claimTitle, expectedBehaviour, pagePath, scannedElements } = parsed.data;

  const systemInstruction = [
    "You are a QA test architect generating a STRICT JSON Playwright test scenario for PROOFTRAIL.",
    "Never output JavaScript code, CSS selectors, or prose outside JSON.",
    "Supported step actions ONLY:",
    '- {"action":"navigate","url":"/relative-path"}',
    `- {"action":"click","target":{"role":"button|link|...","name":"..."}} (allowed roles: ${ALLOWED_ROLES.join(", ")})`,
    '- {"action":"fill","target":{"label":"..." OR "placeholder":"..."},"value":"..."}',
    '- {"action":"select","target":{"label":"..."},"value":"..."}',
    '- {"action":"waitFor","target":{"role":"status"},"timeoutMs":4000}',
    '- {"action":"assertText","target":{"role":"status"} (optional),"value":"expected substring"}',
    '- {"action":"assertUrl","value":"/expected-path"}',
    '- {"action":"assertVisible","target":{"role":"heading","name":"..."}}',
    '- {"action":"screenshot","label":"evidence-shot"}',
    "Always start with a navigate step and include at least one assertion step (assertText, assertUrl, or assertVisible).",
    "When scannedElements are provided, use ONLY exact labels/names/roles from those scanned elements.",
  ].join("\n");

  const userPrompt = JSON.stringify(
    {
      applicationUrl: ownership.project.application_url,
      targetPath: pagePath || "/",
      claimTitle,
      expectedBehaviour,
      scannedElements: scannedElements ?? [],
    },
    null,
    2,
  );

  try {
    const ai = new GoogleGenAI({ apiKey });
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: systemInstruction,
      input: `Generate a deterministic PROOFTRAIL JSON test scenario for this claim:\n${userPrompt}`,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: DRAFT_RESPONSE_SCHEMA,
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      return jsonError("Gemini returned an empty response.", 502);
    }

    let candidate: { name?: unknown; description?: unknown; steps?: unknown };
    try {
      candidate = JSON.parse(rawText) as {
        name?: unknown;
        description?: unknown;
        steps?: unknown;
      };
    } catch {
      return jsonError("Gemini returned non-JSON output.", 502);
    }

    const rawSteps = Array.isArray(candidate.steps) ? candidate.steps : [];
    const validSteps: TestStep[] = [];
    for (const item of rawSteps.slice(0, 25)) {
      const checked = TestStepSchema.safeParse(item);
      if (checked.success) {
        validSteps.push(checked.data);
      }
    }

    if (validSteps.length === 0) {
      return jsonError(
        "No valid PROOFTRAIL DSL steps were produced. Try scanning the live page first so Gemini has exact element labels.",
        422,
      );
    }

    if (!hasAtLeastOneAssertion(validSteps)) {
      validSteps.push({
        action: "assertText",
        value: expectedBehaviour.slice(0, 80),
      });
    }

    const draftName =
      typeof candidate.name === "string" && candidate.name.trim().length >= 2
        ? candidate.name.trim().slice(0, 115)
        : `Verify: ${claimTitle.slice(0, 100)}`;

    const draftDescription =
      typeof candidate.description === "string"
        ? candidate.description.trim().slice(0, 500)
        : `AI-proposed steps for "${claimTitle}" (review before saving).`;

    return NextResponse.json({
      model: "gemini-helium",
      testName: draftName,
      description: draftDescription,
      steps: validSteps,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return jsonError(`Gemini draft failed: ${msg.slice(0, 300)}`, 502);
  }
}
