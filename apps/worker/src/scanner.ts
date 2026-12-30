import type { Page } from "playwright";
import type { PageScanResult, ScannedElement, UrlValidationOptions } from "@prooftrail/shared";
import { launchChromium } from "./executor.js";
import { assertSafeTargetUrl } from "./security.js";

async function extractDomSnapshot(page: Page) {
  return page.evaluate(() => {
    const elements: ScannedElement[] = [];
    const seenKeys = new Set<string>();
    const textSnippets: string[] = [];
    const links: Array<{ text: string; href: string }> = [];

    const pushElement = (el: ScannedElement) => {
      const key = `${el.kind}:${el.suggestedAction}:${JSON.stringify(el.target)}`;
      if (seenKeys.has(key) || elements.length >= 60) return;
      seenKeys.add(key);
      elements.push(el);
    };

    const clean = (s: string | null | undefined) =>
      (s ?? "").replace(/\s+/g, " ").trim().slice(0, 100);

    // Check if an open modal/dialog is obscuring the background
    const activeModal = document.querySelector(
      '[role="dialog"], [aria-modal="true"], dialog[open]',
    ) as HTMLElement | null;
    const modalDetected = Boolean(activeModal && activeModal.offsetParent !== null);
    const scopeRoot: ParentNode = modalDetected && activeModal ? activeModal : document;

    for (const node of scopeRoot.querySelectorAll(
      'button, [role="button"], input[type="submit"], input[type="button"]',
    )) {
      const htmlEl = node as HTMLElement;
      if (htmlEl.offsetParent === null && htmlEl.tagName !== "BODY") continue;
      const name = clean(
        htmlEl.getAttribute("aria-label") ||
          (node as HTMLInputElement).value ||
          htmlEl.innerText,
      );
      if (!name) continue;
      pushElement({
        kind: "button",
        label: name,
        suggestedAction: "click",
        target: { role: "button", name },
      });
    }

    for (const node of scopeRoot.querySelectorAll("a[href]")) {
      const anchor = node as HTMLAnchorElement;
      if (anchor.offsetParent === null) continue;
      const name = clean(anchor.getAttribute("aria-label") || anchor.innerText);
      const href = anchor.getAttribute("href") ?? "";
      if (!name) continue;
      pushElement({
        kind: "link",
        label: name,
        suggestedAction: "click",
        target: { role: "link", name },
      });
      if (href && links.length < 20 && !href.startsWith("javascript:")) {
        links.push({ text: name, href: href.slice(0, 160) });
      }
    }

    // Detect React/Tailwind clickable cards (cursor: pointer) when not inside modal
    if (!modalDetected) {
      for (const node of document.querySelectorAll("div, article, li, section")) {
        const el = node as HTMLElement;
        if (el.offsetParent === null) continue;
        if (el.querySelector("button, a, input, select, textarea")) continue;
        const style = window.getComputedStyle(el);
        if (style.cursor !== "pointer") continue;
        const txt = clean(el.innerText);
        if (txt.length < 3 || txt.length > 60) continue;
        pushElement({
          kind: "button",
          label: txt,
          suggestedAction: "click",
          target: { text: txt },
        });
      }
    }

    for (const node of scopeRoot.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]), textarea',
    )) {
      const inputEl = node as HTMLInputElement | HTMLTextAreaElement;
      if (inputEl.offsetParent === null) continue;

      let labelText = clean(inputEl.getAttribute("aria-label"));
      if (!labelText && inputEl.id) {
        const explicitLabel = document.querySelector(`label[for="${CSS.escape(inputEl.id)}"]`);
        labelText = clean(explicitLabel?.textContent);
      }
      if (!labelText) {
        labelText = clean(inputEl.closest("label")?.textContent);
      }
      const placeholder = clean(inputEl.getAttribute("placeholder"));
      const displayLabel = labelText || placeholder || clean(inputEl.name);
      if (!displayLabel) continue;

      const sample =
        inputEl.type === "email"
          ? "test@example.com"
          : inputEl.type === "number"
            ? "1"
            : "Sample test input";

      pushElement({
        kind: "input",
        label: displayLabel,
        suggestedAction: "fill",
        target: labelText
          ? { label: labelText }
          : placeholder
            ? { placeholder }
            : { role: "textbox", name: displayLabel },
        sampleValue: sample,
      });
    }

    for (const node of scopeRoot.querySelectorAll("select")) {
      const sel = node as HTMLSelectElement;
      if (sel.offsetParent === null) continue;
      let labelText = clean(sel.getAttribute("aria-label"));
      if (!labelText && sel.id) {
        const explicitLabel = document.querySelector(`label[for="${CSS.escape(sel.id)}"]`);
        labelText = clean(explicitLabel?.textContent);
      }
      if (!labelText) {
        labelText = clean(sel.closest("label")?.textContent) || clean(sel.name);
      }
      if (!labelText) continue;
      const firstOpt = sel.options[0]?.value || sel.options[0]?.text || "";
      pushElement({
        kind: "select",
        label: labelText,
        suggestedAction: "select",
        target: { label: labelText },
        sampleValue: clean(firstOpt),
      });
    }

    for (const node of scopeRoot.querySelectorAll('h1, h2, h3, [role="status"], [role="alert"]')) {
      const el = node as HTMLElement;
      const txt = clean(el.innerText);
      if (!txt || /\b\d{1,2}:\d{2}(:\d{2})?\b/.test(txt)) continue;
      const isStatus = el.getAttribute("role") === "status" || el.getAttribute("role") === "alert";
      pushElement({
        kind: isStatus ? "status" : "heading",
        label: txt,
        suggestedAction: "assertText",
        target: isStatus
          ? { role: el.getAttribute("role") ?? "status", name: txt }
          : { role: "heading", name: txt },
      });
      if (textSnippets.length < 20) textSnippets.push(txt);
    }

    for (const node of scopeRoot.querySelectorAll("[data-testid]")) {
      const el = node as HTMLElement;
      const tid = clean(el.getAttribute("data-testid"));
      if (!tid) continue;
      pushElement({
        kind: "testId",
        label: tid,
        suggestedAction: "assertVisible",
        target: { testId: tid },
      });
    }

    for (const node of scopeRoot.querySelectorAll("p, li")) {
      if (textSnippets.length >= 20) break;
      const txt = clean((node as HTMLElement).innerText);
      if (
        txt.length >= 8 &&
        !/\b\d{1,2}:\d{2}(:\d{2})?\b/.test(txt) &&
        !/^\d+$/.test(txt) &&
        !textSnippets.includes(txt)
      ) {
        textSnippets.push(txt);
      }
    }

    return { elements, textSnippets, links, modalDetected };
  });
}

export async function scanLivePageElements(input: {
  targetUrl: string;
  securityOptions: UrlValidationOptions;
  timeoutMs?: number;
}): Promise<PageScanResult> {
  const timeoutMs = input.timeoutMs ?? 15000;
  const parsedUrl = await assertSafeTargetUrl(input.targetUrl, input.securityOptions);

  const { browser } = await launchChromium();

  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: "block",
  });

  try {
    const page = await context.newPage();

    await page.route("**/*", async (route) => {
      const req = route.request();
      const resourceType = req.resourceType();
      if (resourceType === "image" || resourceType === "media" || resourceType === "font") {
        await route.abort();
        return;
      }
      if (req.isNavigationRequest()) {
        try {
          await assertSafeTargetUrl(req.url(), input.securityOptions);
        } catch {
          await route.abort("blockedbyclient");
          return;
        }
      }
      await route.continue();
    });

    let navRes = await page.goto(parsedUrl.toString(), {
      waitUntil: "domcontentloaded",
      timeout: timeoutMs,
    });
    if (navRes?.status() === 429) {
      await page.waitForTimeout(3000);
      navRes = await page.goto(parsedUrl.toString(), {
        waitUntil: "domcontentloaded",
        timeout: timeoutMs,
      });
    }
    await page.waitForLoadState("networkidle", { timeout: 2500 }).catch(() => {});

    const finalUrl = page.url();
    await assertSafeTargetUrl(finalUrl, input.securityOptions);
    const title = await page.title();
    const rootSnap = await extractDomSnapshot(page);

    // Reject Cloudflare / anti-bot interstitial pages so we never generate fake tests
    // from "Just a moment..." or the hostname heading on a security challenge screen.
    const interstitialText = `${title} ${rootSnap.textSnippets.slice(0, 6).join(" ")}`;
    if (
      /\b(just a moment|performing security verification|verify you are human|attention required! \| cloudflare|checking your browser)\b/i.test(
        interstitialText,
      )
    ) {
      throw new Error(
        `Target returned a bot-protection interstitial ("${title || "Security verification"}") instead of the real application UI. PROOFTRAIL does not bypass anti-bot challenges; retry later or verify a staging URL without bot protection.`,
      );
    }

    const rootSnippetSet = new Set(rootSnap.textSnippets);

    // Filter out noisy theme/utility/social toggles and prioritize real app navigation
    const SKIP_CLICK_RE = /\b(snow|dark theme|light theme|theme|toggle|mute|sound|cookie|dismiss|close|github|twitter|linkedin|discord|instagram|youtube|facebook|mailto|tel)\b/i;
    const isGoodCandidate = (el: ScannedElement) => {
      if (el.kind !== "button" && el.kind !== "link") return false;
      if (el.label.length < 2 || el.label.length > 60) return false;
      if (SKIP_CLICK_RE.test(el.label)) return false;
      return true;
    };

    // Explore up to 4 real buttons/links/cards in the same tab (no extra browser launches)
    const exploredPaths: NonNullable<PageScanResult["exploredPaths"]> = [];
    const discoveredLinks = [...rootSnap.links];
    const seenLinkHrefs = new Set(discoveredLinks.map((l) => l.href));
    const origin = new URL(finalUrl).origin;

    const addUniqueLinks = (linksToAdd: Array<{ text: string; href: string }>) => {
      for (const l of linksToAdd) {
        if (!l.href || seenLinkHrefs.has(l.href) || discoveredLinks.length >= 35) continue;
        seenLinkHrefs.add(l.href);
        discoveredLinks.push(l);
      }
    };

    const candidateClicks: ScannedElement[] = [];
    const seenLabels = new Set<string>();
    const pushCandidate = (el: ScannedElement) => {
      const k = el.label.toLowerCase();
      if (seenLabels.has(k) || candidateClicks.length >= 4) return;
      seenLabels.add(k);
      candidateClicks.push(el);
    };

    // Prioritize clickable cards/buttons (workspace entry / primary CTA) and internal links
    for (const el of rootSnap.elements.filter((e) => e.kind === "button" && isGoodCandidate(e))) {
      pushCandidate(el);
      if (candidateClicks.length >= 2) break;
    }
    for (const el of rootSnap.elements.filter((e) => e.kind === "link" && isGoodCandidate(e))) {
      pushCandidate(el);
      if (candidateClicks.length >= 4) break;
    }
    for (const el of rootSnap.elements.filter(isGoodCandidate)) {
      pushCandidate(el);
    }

    for (const candidate of candidateClicks) {
      try {
        const beforeUrl = page.url();
        if (candidate.target.text) {
          await page.getByText(candidate.target.text).first().click({ timeout: 2500 });
        } else {
          const role = candidate.kind === "link" ? "link" : "button";
          await page.getByRole(role, { name: candidate.label }).first().click({ timeout: 2500 });
        }
        await page.waitForLoadState("networkidle", { timeout: 2500 }).catch(() => {});
        await page.waitForTimeout(350);

        const afterUrl = page.url();
        if (!afterUrl.startsWith(origin)) {
          await page.goto(beforeUrl, { waitUntil: "domcontentloaded", timeout: 5000 }).catch(() => {});
          continue;
        }

        const subSnap = await extractDomSnapshot(page);
        const subTitle = await page.title();
        const subPath = new URL(afterUrl).pathname;
        addUniqueLinks(subSnap.links);

        const appearedTextSnippets = subSnap.modalDetected
          ? subSnap.textSnippets.slice(0, 12)
          : subSnap.textSnippets.filter((t) => !rootSnippetSet.has(t)).slice(0, 12);

        exploredPaths.push({
          path: subPath,
          title: subTitle,
          viaClickText: candidate.label,
          modalDetected: subSnap.modalDetected,
          appearedTextSnippets,
          textSnippets: subSnap.textSnippets.slice(0, 15),
          elements: subSnap.elements.slice(0, 30),
        });

        // Depth-2 SPA exploration: if clicking entered a new screen/workspace
        // (e.g. clicking an org card in BrandOS), inspect up to 2 newly revealed controls
        const enteredNewScreen =
          !subSnap.modalDetected && (afterUrl !== beforeUrl || appearedTextSnippets.length >= 2);
        if (enteredNewScreen && exploredPaths.length < 6) {
          const subSnippetSet = new Set([...rootSnippetSet, ...subSnap.textSnippets]);
          const rootLabels = new Set(rootSnap.elements.map((e) => e.label.toLowerCase()));
          const innerCandidates = subSnap.elements
            .filter(
              (el) =>
                isGoodCandidate(el) &&
                !rootLabels.has(el.label.toLowerCase()),
            )
            .slice(0, 2);

          for (const inner of innerCandidates) {
            try {
              const innerBeforeUrl = page.url();
              if (inner.target.text) {
                await page.getByText(inner.target.text).first().click({ timeout: 2200 });
              } else {
                const role = inner.kind === "link" ? "link" : "button";
                await page.getByRole(role, { name: inner.label }).first().click({ timeout: 2200 });
              }
              await page.waitForLoadState("networkidle", { timeout: 2000 }).catch(() => {});
              await page.waitForTimeout(250);

              const innerAfterUrl = page.url();
              if (!innerAfterUrl.startsWith(origin)) {
                await page.goto(innerBeforeUrl, { waitUntil: "domcontentloaded", timeout: 4000 }).catch(() => {});
                continue;
              }
              const innerSnap = await extractDomSnapshot(page);
              addUniqueLinks(innerSnap.links);
              const innerAppeared = innerSnap.modalDetected
                ? innerSnap.textSnippets.slice(0, 10)
                : innerSnap.textSnippets.filter((t) => !subSnippetSet.has(t)).slice(0, 10);

              if (innerAfterUrl !== innerBeforeUrl || innerAppeared.length > 0) {
                exploredPaths.push({
                  path: new URL(innerAfterUrl).pathname,
                  title: await page.title(),
                  viaClickText: `${candidate.label} → ${inner.label}`,
                  modalDetected: innerSnap.modalDetected,
                  appearedTextSnippets: innerAppeared,
                  textSnippets: innerSnap.textSnippets.slice(0, 12),
                  elements: innerSnap.elements.slice(0, 25),
                });
              }

              if (innerSnap.modalDetected) {
                await page.keyboard.press("Escape").catch(() => {});
              } else if (innerAfterUrl !== innerBeforeUrl) {
                await page.goBack({ waitUntil: "domcontentloaded", timeout: 3500 }).catch(() => {});
              }
            } catch {
              // Skip unresponsive inner control
            }
          }
        }

        // Reset back cleanly: use Escape / history.back() first to avoid extra HTTP hits
        if (subSnap.modalDetected) {
          await page.keyboard.press("Escape").catch(() => {});
          await page.waitForTimeout(150);
        } else if (afterUrl !== beforeUrl) {
          await page.goBack({ waitUntil: "domcontentloaded", timeout: 4000 }).catch(async () => {
            await page.goto(beforeUrl, { waitUntil: "domcontentloaded", timeout: 4000 }).catch(() => {});
          });
          await page.waitForLoadState("networkidle", { timeout: 1500 }).catch(() => {});
        } else {
          await page.keyboard.press("Escape").catch(() => {});
        }
      } catch {
        // Ignore non-navigating or transient click targets during exploration
      }
    }

    return {
      url: parsedUrl.toString(),
      finalUrl,
      title,
      scannedAt: new Date().toISOString(),
      elements: rootSnap.elements,
      textSnippets: rootSnap.textSnippets,
      links: discoveredLinks,
      exploredPaths,
    };
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}
