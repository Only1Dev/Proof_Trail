import { z } from "zod";

export const ALLOWED_ROLES = [
  "button",
  "link",
  "textbox",
  "combobox",
  "checkbox",
  "radio",
  "heading",
  "alert",
  "status",
  "region",
  "listitem",
  "menuitem",
  "tab",
  "tabpanel",
  "table",
  "row",
  "cell",
  "navigation",
  "main",
  "form",
  "dialog",
] as const;

export const TargetSchema = z
  .object({
    role: z.enum(ALLOWED_ROLES).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    label: z.string().trim().min(1).max(120).optional(),
    placeholder: z.string().trim().min(1).max(120).optional(),
    text: z.string().trim().min(1).max(120).optional(),
    testId: z.string().trim().min(1).max(120).optional(),
    exact: z.boolean().optional(),
  })
  .refine(
    (t) => Boolean(t.role || t.label || t.placeholder || t.text || t.testId),
    {
      message:
        "Target must specify at least one accessible locator (role, label, placeholder, text, or testId).",
    },
  );

export const SafeStepUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(
    (val) => {
      if (val.startsWith("/")) {
        return !val.startsWith("//");
      }
      try {
        const parsed = new URL(val);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    },
    {
      message: "Step URL must be a relative path starting with '/' or an http/https URL.",
    },
  );

export const SafeApplicationUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine(
    (val) => {
      try {
        const parsed = new URL(val);
        return (
          (parsed.protocol === "http:" || parsed.protocol === "https:") &&
          Boolean(parsed.hostname)
        );
      } catch {
        return false;
      }
    },
    { message: "Application URL must be a valid http:// or https:// URL." },
  );

export const TestStepSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("navigate"),
    url: SafeStepUrlSchema,
  }),
  z.object({
    action: z.literal("click"),
    target: TargetSchema,
  }),
  z.object({
    action: z.literal("fill"),
    target: TargetSchema,
    value: z.string().max(1000),
  }),
  z.object({
    action: z.literal("select"),
    target: TargetSchema,
    value: z.string().min(1).max(200),
  }),
  z.object({
    action: z.literal("waitFor"),
    target: TargetSchema,
    timeoutMs: z.number().int().min(200).max(15000).optional(),
  }),
  z.object({
    action: z.literal("assertText"),
    target: TargetSchema.optional(),
    value: z.string().min(1).max(500),
  }),
  z.object({
    action: z.literal("assertUrl"),
    value: z.string().min(1).max(500),
  }),
  z.object({
    action: z.literal("assertVisible"),
    target: TargetSchema,
  }),
  z.object({
    action: z.literal("screenshot"),
    label: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-zA-Z0-9_-]+$/, "Screenshot label must be alphanumeric, '_' or '-'")
      .optional(),
  }),
]);

export const TestDefinitionSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).optional(),
  steps: z.array(TestStepSchema).min(1).max(30),
});

export type TargetLocator = z.infer<typeof TargetSchema>;
export type TestStep = z.infer<typeof TestStepSchema>;
export type TestDefinition = z.infer<typeof TestDefinitionSchema>;

const ASSERTION_ACTIONS = new Set<TestStep["action"]>([
  "assertText",
  "assertUrl",
  "assertVisible",
]);

export function hasAtLeastOneAssertion(steps: ReadonlyArray<TestStep>): boolean {
  return steps.some((step) => ASSERTION_ACTIONS.has(step.action));
}

/** Deterministic canonical JSON string for cross-runtime SHA-256 hashing */
export function canonicalizeSteps(steps: ReadonlyArray<TestStep>): string {
  const sortValue = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sortValue);
    if (value !== null && typeof value === "object") {
      const entries = Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b));
      return Object.fromEntries(entries.map(([k, v]) => [k, sortValue(v)]));
    }
    return value;
  };
  return JSON.stringify(sortValue(steps));
}
