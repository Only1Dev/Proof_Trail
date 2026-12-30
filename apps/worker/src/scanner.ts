import type { PageScanResult, ScannedElement, UrlValidationOptions } from "@prooftrail/shared";
import { launchChromium } from "./executor.js";
import { assertSafeTargetUrl } from "./security.js";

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

    // Prevent SSRF on HTTP/meta navigation redirects and block heavy assets for fast scans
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

    await page.goto(parsedUrl.toString(), {
      waitUntil: "domcontentloaded",
      timeout: timeoutMs,
    });
    await page.waitForLoadState("networkidle", { timeout: 2500 }).catch(() => {});

    const finalUrl = page.url();
    await assertSafeTargetUrl(finalUrl, input.securityOptions);
    const title = await page.title();

    const extracted = await page.evaluate(() => {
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

      // 1. Buttons
      for (const node of document.querySelectorAll(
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

      // 2. Links
      for (const node of document.querySelectorAll("a[href]")) {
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

      // 3. Form Inputs & Textareas
      for (const node of document.querySelectorAll(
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
          const wrappingLabel = inputEl.closest("label");
          labelText = clean(wrappingLabel?.textContent);
        }
        const placeholder = clean(inputEl.getAttribute("placeholder"));
        const displayLabel = labelText || placeholder || clean(inputEl.name);
        if (!displayLabel) continue;

        const sample =
          inputEl.type === "email"
            ? "test@example.com"
            : inputEl.type === "number"
              ? "1"
              : "Sample input";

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

      // 4. Selects
      for (const node of document.querySelectorAll("select")) {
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

      // 5. Headings & status banners
      for (const node of document.querySelectorAll('h1, h2, h3, [role="status"], [role="alert"]')) {
        const el = node as HTMLElement;
        const txt = clean(el.innerText);
        if (!txt) continue;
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

      // 6. data-testid markers
      for (const node of document.querySelectorAll("[data-testid]")) {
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

      // 7. Extra short text snippets for assertion suggestions
      for (const node of document.querySelectorAll("p, li, td")) {
        if (textSnippets.length >= 20) break;
        const txt = clean((node as HTMLElement).innerText);
        if (txt.length >= 6 && !textSnippets.includes(txt)) {
          textSnippets.push(txt);
        }
      }

      return { elements, textSnippets, links };
    });

    return {
      url: parsedUrl.toString(),
      finalUrl,
      title,
      scannedAt: new Date().toISOString(),
      elements: extracted.elements,
      textSnippets: extracted.textSnippets,
      links: extracted.links,
    };
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}
