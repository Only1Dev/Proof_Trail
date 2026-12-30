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
          claimCodes: { type: "array", items: { type: "string" } },
          steps: { type: "array", items: { type: "object" } },
        },
        required: ["name", "claimCodes", "steps"],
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

function isBotChallengeScan(scan: PageScanResult | null): boolean {
  if (!scan) return false;
  const hay = `${scan.title ?? ""} ${(scan.textSnippets ?? []).slice(0, 6).join(" ")}`;
  return /\b(just a moment|performing security verification|verify you are human|attention required! \| cloudflare|checking your browser)\b/i.test(
    hay,
  );
}

async function draftTestsWithGemini(input: {
  applicationUrl: string;
  claims: ClaimRow[];
  scan: PageScanResult | null;
}): Promise<GeneratedTestDraft[]> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey || input.claims.length === 0) return [];

  const systemInstruction = [
    "You are a QA automation architect generating AT MOST 2 fast, bulletproof Playwright JSON DSL tests that together cover all provided claims.",
    "Why max 2 tests? Launching fewer browser sessions prevents target rate limits (HTTP 429) while testing real UI functionality end-to-end.",
    "Never output JavaScript or CSS selectors. Use ONLY these actions:",
    '- {"action":"navigate","url":"/relative-path"}',
    `- {"action":"click","target":{"role":"button|link|...","name":"..."}} (allowed roles: ${ALLOWED_ROLES.join(", ")})`,
    '- {"action":"fill","target":{"label":"..." OR "placeholder":"..."},"value":"..."}',
    '- {"action":"waitFor","target":{"role":"heading|status|button"},"timeoutMs":4000}',
    '- {"action":"assertText","target":{"role":"heading"} (optional),"value":"stable observed text"}',
    '- {"action":"assertUrl","value":"/"}',
    '- {"action":"assertVisible","target":{"role":"button|heading|link","name":"..."}}',
    '- {"action":"screenshot","label":"evidence"}',
    "CRITICAL RULES:",
    "1. Generate 1 or 2 tests total (never 6+ separate tests). Each test can have multiple claimCodes listed.",
    "2. Together, your 1-2 tests MUST cover ALL claimCodes provided.",
    "3. Test 1 should verify landing UI + any discovered form input (fill + assertVisible button) + stable heading/text + screenshot.",
    "4. Test 2 (optional, only if exploredFlows has a verified post-click view/modal) should click that discovered button/link and assert ONLY text/elements from postClickAppearedText or postClickElements.",
    "5. NEVER assert timestamps/clocks or unverified strings.",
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
      input: `Generate 1 to 2 grounded functional JSON tests that together cover all listed claims:\n${promptPayload}`,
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
    for (const rawTest of (parsed.tests ?? []).slice(0, 2)) {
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

      const codesRaw = Array.isArray(rawTest.claimCodes)
        ? rawTest.claimCodes
        : rawTest.claimCode
          ? [rawTest.claimCode]
          : [];
      const matchedIds = codesRaw
        .map((code) => claimByCode.get(String(code).trim().toUpperCase()))
        .filter((id): id is string => Boolean(id));

      drafts.push({
        name:
          typeof rawTest.name === "string" && rawTest.name.trim().length >= 2
            ? rawTest.name.trim().slice(0, 110)
            : `Functional Verification ${drafts.length + 1}`,
        description:
          typeof rawTest.description === "string"
            ? rawTest.description.trim().slice(0, 400)
            : `Automated functional verification suite.`,
        claimIds: matchedIds.length > 0 ? matchedIds : input.claims.map((c) => c.id),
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

interface DiscoveredFeature {
  title: string;
  description: string;
  expectedBehaviour: string;
  priority: "high" | "medium" | "low";
  steps: TestStep[];
}

const SKIP_ROUTE_RE = /^\/(terms|privacy|legal|cookies|policy|sitemap|robots|favicon)/i;

function isInternalAppPath(href: string, baseUrl: string): string | null {
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("mailto:") || trimmed.startsWith("tel:") || trimmed.startsWith("javascript:")) {
    return null;
  }
  try {
    const base = new URL(baseUrl);
    const resolved = new URL(trimmed, base);
    if (resolved.origin !== base.origin) return null;
    const p = resolved.pathname;
    if (!p || p === "/" || p.includes("#") || SKIP_ROUTE_RE.test(p)) return null;
    return `${p}${resolved.search}`;
  } catch {
    return null;
  }
}

/**
 * Deterministically discovers up to 5 real, testable functional features directly
 * from a live Playwright page scan — no AI key required and zero hallucinated text.
 */
function discoverFeaturesFromScan(scan: PageScanResult | null, appUrl: string): DiscoveredFeature[] {
  const features: DiscoveredFeature[] = [];
  const heading = scan?.elements?.find((el) => el.kind === "heading")?.label?.trim();
  const titleText = scan?.title?.trim();

  // 1. Primary landing UI & content
  const homeSteps: TestStep[] = [{ action: "navigate", url: "/" }];
  if (heading && heading.length >= 3) {
    homeSteps.push({ action: "assertText", value: heading.slice(0, 60) });
  } else if (titleText && titleText.length >= 2) {
    homeSteps.push({ action: "assertText", value: titleText.slice(0, 60) });
  } else {
    homeSteps.push({ action: "assertUrl", value: "/" });
  }
  homeSteps.push({ action: "screenshot", label: "c1-home" });
  features.push({
    title: "Application loads and renders primary UI",
    description: "Auto-discovered landing page availability check.",
    expectedBehaviour: heading
      ? `Landing page loads (HTTP < 400) and displays "${heading.slice(0, 80)}".`
      : "Deployed URL loads cleanly and renders visible UI content.",
    priority: "high",
    steps: homeSteps,
  });

  if (!scan) return features;

  // 2. Interactive form / search input (if present)
  const inputs = (scan.elements ?? []).filter((el) => el.kind === "input");
  const primaryInput = inputs[0];
  if (primaryInput) {
    const fillStep = {
      action: "fill" as const,
      target: primaryInput.target as TargetLocator,
      value: primaryInput.sampleValue && primaryInput.sampleValue !== "Sample test input"
        ? primaryInput.sampleValue
        : "CS",
    };
    if (TestStepSchema.safeParse(fillStep).success) {
      const steps: TestStep[] = [
        { action: "navigate", url: "/" },
        fillStep,
      ];
      const primaryButton = (scan.elements ?? []).find(
        (el) => el.kind === "button" && el.target.role === "button",
      );
      if (primaryButton) {
        steps.push({
          action: "assertVisible",
          target: { role: "button", name: primaryButton.label },
        });
      } else {
        steps.push({ action: "assertUrl", value: "/" });
      }
      steps.push({ action: "screenshot", label: "c2-input" });
      features.push({
        title: `Interactive input "${primaryInput.label.slice(0, 50)}" works`,
        description: "Auto-discovered form/search input interaction test.",
        expectedBehaviour: `User can type into "${primaryInput.label}" without UI errors or crashes.`,
        priority: "high",
        steps,
      });
    }
  }

  // 3. Discovered modal / in-page interactive flows (including depth-2 SPA flows like "Workspace → Tab")
  for (const ep of (scan.exploredPaths ?? []).slice(0, 2)) {
    const appeared = (ep.appearedTextSnippets ?? []).find((t) => t.trim().length >= 3);
    if (!ep.viaClickText || (!appeared && (!ep.path || ep.path === "/"))) continue;
    const clickChain = ep.viaClickText
      .split(" → ")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 2);
    if (clickChain.length === 0) continue;

    const steps: TestStep[] = [
      { action: "navigate", url: "/" },
      ...clickChain.map((label) => ({
        action: "click" as const,
        target: { text: label },
      })),
    ];
    if (appeared) {
      steps.push({ action: "assertText", value: appeared.slice(0, 60) });
    } else if (ep.path && ep.path !== "/") {
      steps.push({ action: "assertUrl", value: ep.path });
    }
    steps.push({
      action: "screenshot",
      label: `flow-${features.length + 1}`,
    });

    features.push({
      title: `"${ep.viaClickText.slice(0, 48)}" flow works`,
      description: `Auto-discovered interactive ${clickChain.length > 1 ? "multi-step SPA " : ""}workflow.`,
      expectedBehaviour: appeared
        ? `Interacting with "${ep.viaClickText}" reveals "${appeared.slice(0, 60)}".`
        : `Interacting with "${ep.viaClickText}" navigates to ${ep.path}.`,
      priority: "medium",
      steps,
    });
    if (features.length >= 5) break;
  }

  // 4. Same-origin internal routes discovered on the page (up to 3 unique pages)
  const seenPaths = new Set<string>();
  const internalRoutes: Array<{ path: string; text: string }> = [];
  for (const link of scan.links ?? []) {
    const path = isInternalAppPath(link.href, appUrl);
    if (!path || seenPaths.has(path)) continue;
    seenPaths.add(path);
    internalRoutes.push({ path, text: link.text.trim() || path });
    if (internalRoutes.length >= 3) break;
  }

  for (const route of internalRoutes) {
    if (features.length >= 5) break;
    const label = route.text.slice(0, 50);
    // Navigate via "/" + clicking the link so client-side SPAs (without server-side
    // rewrite rules for direct deep links) are tested the exact same way a real user navigates.
    features.push({
      title: `${label} route (${route.path}) loads cleanly`,
      description: `Auto-discovered internal page route ${route.path}.`,
      expectedBehaviour: `Clicking "${label}" navigates to ${route.path} and renders without runtime errors.`,
      priority: "medium",
      steps: [
        { action: "navigate", url: "/" },
        { action: "click", target: { role: "link", name: route.text.slice(0, 80) } },
        { action: "assertUrl", value: route.path.split("?")[0] },
        { action: "screenshot", label: `route-${route.path.replace(/[^a-z0-9]/gi, "").slice(0, 18) || "page"}` },
      ],
    });
  }

  // 5. Fallback primary interactive controls check if fewer than 2 features discovered
  if (features.length < 2) {
    const buttons = (scan.elements ?? [])
      .filter((el) => el.kind === "button" && el.target.role === "button")
      .slice(0, 3);
    if (buttons.length > 0) {
      const steps: TestStep[] = [
        { action: "navigate", url: "/" },
        ...buttons.map((b) => ({
          action: "assertVisible" as const,
          target: { role: "button" as const, name: b.label },
        })),
        { action: "screenshot", label: "controls-evidence" },
      ];
      features.push({
        title: "Primary interactive controls are visible",
        description: "Auto-discovered key action buttons on the page.",
        expectedBehaviour: `Key controls (${buttons.map((b) => b.label).join(", ")}) render visibly on load.`,
        priority: "medium",
        steps,
      });
    }
  }

  return features.slice(0, 5);
}

const SMART_DISCOVERY_SCHEMA = {
  type: "object",
  properties: {
    appSummary: { type: "string" },
    features: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          description: { type: "string" },
          expectedBehaviour: { type: "string" },
          priority: { type: "string", enum: ["high", "medium", "low"] },
          steps: { type: "array", items: { type: "object" } },
        },
        required: ["title", "description", "expectedBehaviour", "priority", "steps"],
      },
    },
  },
  required: ["appSummary", "features"],
};

async function discoverClaimsAndTestsWithGemini(input: {
  applicationUrl: string;
  scan: PageScanResult | null;
}): Promise<DiscoveredFeature[]> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!apiKey || !input.scan) return [];

  const systemInstruction = [
    "You are a senior QA engineer inspecting a live deployed web application WITHOUT prior explanation from the developer.",
    "Step 1: Infer what the app ACTUALLY is from its title, headings, links, buttons, and explored flows (e.g., a showcase frontend for a Telegram bot, a SaaS dashboard, a study resource SPA, an event hub, etc.).",
    "Step 2: Generate 3 to 5 clear, honest, web-verifiable functional claims that reflect what a user can actually do in THIS web app.",
    "CRITICAL RULES:",
    "1. NEVER invent marketing slogans, truncated fragments (like 'Zero' or 'Triple'), or backend/external-bot claims (like Telegram bot commands or UPI settlement) that cannot be tested in the browser.",
    "2. If it is a showcase/landing frontend for an external bot or service, test what the WEB frontend actually provides (hero/value prop, navigation tabs/links, modals like Login/Sign Up, interactive demos/forms).",
    "3. Write concise, human-readable claim titles (4-9 words each).",
    "4. Every feature's `steps` MUST use ONLY these JSON DSL actions:",
    '   - {"action":"navigate","url":"/"} (always start on "/" — for SPAs, click links from "/" instead of hard-loading subpaths so client-side routing works)',
    `   - {"action":"click","target":{"role":"button|link","name":"..."}} OR {"action":"click","target":{"text":"..."}} (allowed roles: ${ALLOWED_ROLES.join(", ")})`,
    '   - {"action":"fill","target":{"label":"..." OR "placeholder":"..."},"value":"..."}',
    '   - {"action":"assertText","value":"exact stable text observed in scan"}',
    '   - {"action":"assertUrl","value":"/path"}',
    '   - {"action":"assertVisible","target":{"role":"button|link|heading","name":"..."}}',
    '   - {"action":"screenshot","label":"evidence"}',
    "5. ONLY reference elements, links, headings, and post-click text that literally appear in the scan data. NEVER invent URLs or text or assert timestamps/clocks.",
    "6. End every test with a screenshot step and include at least one assertion step.",
  ].join("\n");

  const payload = JSON.stringify(
    {
      applicationUrl: input.applicationUrl,
      title: input.scan.title,
      headings: input.scan.elements
        .filter((e) => e.kind === "heading")
        .map((e) => e.label)
        .slice(0, 12),
      inputs: input.scan.elements
        .filter((e) => e.kind === "input")
        .map((e) => ({ label: e.label, target: e.target }))
        .slice(0, 8),
      buttons: input.scan.elements
        .filter((e) => e.kind === "button")
        .map((e) => ({ label: e.label, target: e.target }))
        .slice(0, 15),
      links: input.scan.links.slice(0, 18),
      textSnippets: input.scan.textSnippets.slice(0, 14),
      exploredFlows: (input.scan.exploredPaths ?? []).map((p) => ({
        viaClickText: p.viaClickText,
        path: p.path,
        modalDetected: Boolean(p.modalDetected),
        appearedTextSnippets: (p.appearedTextSnippets ?? []).slice(0, 10),
        newElements: p.elements.slice(0, 15),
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
      input: `Analyze this live web app scan and produce 3-5 realistic, testable web claims with grounded Playwright JSON DSL steps:\n${payload}`,
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: SMART_DISCOVERY_SCHEMA,
      },
    });

    const text = interaction.output_text?.trim();
    if (!text) return [];
    const parsed = JSON.parse(text) as { features?: Array<Record<string, unknown>> };
    const results: DiscoveredFeature[] = [];

    for (const raw of (parsed.features ?? []).slice(0, 5)) {
      const rawSteps = Array.isArray(raw.steps) ? raw.steps : [];
      const validSteps: TestStep[] = [];
      for (const s of rawSteps.slice(0, 15)) {
        const checked = TestStepSchema.safeParse(s);
        if (checked.success) validSteps.push(checked.data);
      }
      if (validSteps.length === 0) continue;
      if (!hasAtLeastOneAssertion(validSteps)) {
        validSteps.push({ action: "assertUrl", value: "/" });
      }

      const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 110) : "";
      if (title.length < 4) continue;

      const prio =
        raw.priority === "high" || raw.priority === "medium" || raw.priority === "low"
          ? raw.priority
          : "medium";

      results.push({
        title,
        description:
          typeof raw.description === "string" && raw.description.trim()
            ? raw.description.trim().slice(0, 350)
            : "Auto-discovered verifiable web feature.",
        expectedBehaviour:
          typeof raw.expectedBehaviour === "string" && raw.expectedBehaviour.trim()
            ? raw.expectedBehaviour.trim().slice(0, 350)
            : "Feature behaves correctly under automated browser verification.",
        priority: prio,
        steps: validSteps,
      });
    }

    return results;
  } catch {
    return [];
  }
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

  const supabase = auth.supabase;
  const userId = auth.user.id;

  async function obtainScanResult(forceFresh: boolean): Promise<PageScanResult | null> {
    const existing = forceFresh ? null : ((latestScan?.result_json as PageScanResult | null) ?? null);
    let result = isBotChallengeScan(existing) ? null : existing;
    if (!result) {
      const { data: activeScan } = await supabase
        .from("page_scans")
        .select("id, status")
        .eq("project_id", projectId)
        .in("status", ["queued", "running"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      let scanIdToWait = activeScan?.id ?? null;
      if (!scanIdToWait) {
        const { data: queued } = await supabase
          .from("page_scans")
          .insert({
            project_id: projectId,
            requested_by: userId,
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
          const { data: polled } = await supabase
            .from("page_scans")
            .select("status, result_json")
            .eq("id", scanIdToWait)
            .maybeSingle();
          if (polled?.status === "completed" && polled.result_json) {
            const polledResult = polled.result_json as PageScanResult;
            if (!isBotChallengeScan(polledResult)) {
              result = polledResult;
            }
            break;
          }
          if (polled?.status === "failed") break;
        }
      }
    }
    if (!result) {
      const quick = await fetchQuickPageContext(appUrl);
      result = isBotChallengeScan(quick) ? null : quick;
    }
    return result;
  }

  let claims = (existingClaims ?? []) as ClaimRow[];
  let cachedScan: PageScanResult | null | undefined;
  let createdTestsCount = 0;

  const onlyStubClaim =
    claims.length === 1 &&
    claims[0].code === "C1" &&
    claims[0].title === "Application loads and renders primary UI";

  if (regenerate) {
    // Always acquire a clean fresh scan BEFORE deleting existing tests/claims
    // so a transient 429 or bot challenge never wipes out previously good tests.
    cachedScan = await obtainScanResult(true);
    if (!cachedScan && (existingTests ?? []).length > 0) {
      return jsonError(
        "Fresh scan was blocked, rate-limited, or timed out on the target host. Your existing claims and tests were kept intact — wait a few seconds and try again.",
        409,
      );
    }
    await auth.supabase.from("test_cases").delete().eq("project_id", projectId);
    if (onlyStubClaim) {
      await auth.supabase.from("claims").delete().eq("project_id", projectId);
      claims = [];
    }
  }

  // URL-only project with no claims yet: use Gemini to understand what the app actually is
  // and generate 3-5 realistic web-verifiable claims + grounded Playwright tests,
  // falling back cleanly to deterministic scan discovery if Gemini is unavailable.
  if (claims.length === 0) {
    if (cachedScan === undefined) {
      cachedScan = await obtainScanResult(false);
    }
    const aiDiscovered = await discoverClaimsAndTestsWithGemini({
      applicationUrl: appUrl,
      scan: cachedScan,
    });
    const discovered =
      aiDiscovered.length >= 2
        ? aiDiscovered
        : discoverFeaturesFromScan(cachedScan, appUrl);

    for (let i = 0; i < discovered.length; i++) {
      const feat = discovered[i];
      const code = `C${i + 1}`;
      let description = feat.description;

      // Probe direct server HTTP status for internal routes (e.g. /stats, /contribute)
      // so SPA deep-link/refresh 404 bugs are surfaced even when in-app link clicks pass.
      const urlStep = feat.steps.find((s) => s.action === "assertUrl");
      const probePath =
        urlStep && urlStep.action === "assertUrl" && urlStep.value.startsWith("/") && urlStep.value !== "/"
          ? urlStep.value
          : null;
      if (probePath) {
        try {
          const probeUrl = new URL(probePath, appUrl).toString();
          const check = validateUrlSyntaxAndHost(probeUrl, {
            allowLocalTargets: process.env.ALLOW_LOCAL_TARGETS === "true",
          });
          if (check.allowed) {
            const probeRes = await fetch(probeUrl, {
              method: "GET",
              redirect: "manual",
              signal: AbortSignal.timeout(2500),
              headers: { "User-Agent": "ProofTrail-Verifier/1.0" },
            });
            if (probeRes.status === 404) {
              description = `${description} Direct load / page refresh on ${probePath} returned HTTP 404 (missing SPA rewrite rule in vercel.json).`.trim();
            }
          }
        } catch {
          // Ignore transient probe errors
        }
      }

      const { data: createdClaim } = await auth.supabase
        .from("claims")
        .insert({
          project_id: projectId,
          code,
          title: feat.title,
          description,
          expected_behaviour: feat.expectedBehaviour,
          priority: feat.priority,
        })
        .select("id, code, title, expected_behaviour")
        .single();

      if (!createdClaim) continue;
      claims.push(createdClaim as ClaimRow);

      const sha = hashStepsCanonical(feat.steps);
      const { data: tc } = await auth.supabase
        .from("test_cases")
        .insert({
          project_id: projectId,
          name: `${code}: ${feat.title.slice(0, 90)}`,
          description: feat.expectedBehaviour.slice(0, 350),
          enabled: true,
          steps_json: feat.steps,
          definition_version: 1,
          definition_sha256: sha,
        })
        .select("id")
        .single();

      if (tc) {
        createdTestsCount += 1;
        await auth.supabase.from("claim_test_links").insert({
          claim_id: createdClaim.id,
          test_case_id: tc.id,
          required_for_verification: true,
        });
      }
    }
  }

  // Find which claims currently have ZERO enabled linked tests
  const claimIds = claims.map((c) => c.id);
  const { data: existingLinks } =
    claimIds.length > 0
      ? await auth.supabase
          .from("claim_test_links")
          .select("claim_id, test_case_id")
          .in("claim_id", claimIds)
      : { data: [] };

  const enabledTestIds = new Set(
    regenerate ? [] : (existingTests ?? []).map((t) => t.id),
  );
  const coveredClaimIds = new Set(
    (existingLinks ?? [])
      .filter((l) => (createdTestsCount > 0 ? true : enabledTestIds.has(l.test_case_id)))
      .map((l) => l.claim_id),
  );
  const uncoveredClaims = claims.filter((c) => !coveredClaimIds.has(c.id));

  if (uncoveredClaims.length > 0) {
    const scanResult = cachedScan !== undefined ? cachedScan : await obtainScanResult(regenerate);

    const aiDrafts = await draftTestsWithGemini({
      applicationUrl: appUrl,
      claims: uncoveredClaims,
      scan: scanResult,
    });

    const aiCoveredIds = new Set(aiDrafts.flatMap((d) => d.claimIds));
    const missingClaims = uncoveredClaims.filter((c) => !aiCoveredIds.has(c.id));

    // Consolidate any remaining uncovered claims into 1 unified functional smoke test
    // rather than spamming N separate browser launches that trigger HTTP 429 rate limits
    const fallbackTests: GeneratedTestDraft[] = [];
    if (missingClaims.length > 0) {
      const baseDraft = buildFallbackTestForClaim(missingClaims[0], scanResult);
      fallbackTests.push({
        ...baseDraft,
        name:
          missingClaims.length === 1
            ? baseDraft.name
            : `End-to-End Core UI & Interaction (${missingClaims.map((c) => c.code).join(", ")})`,
        description: `Verifies core UI, interactive elements, and runtime stability across ${missingClaims.length} claim(s).`,
        claimIds: missingClaims.map((c) => c.id),
      });
    }

    const allNewDrafts = [...aiDrafts, ...fallbackTests];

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
