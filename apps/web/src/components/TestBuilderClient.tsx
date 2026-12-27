"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Save, Trash2 } from "lucide-react";
import {
  ALLOWED_ROLES,
  UpsertTestCaseSchema,
  type TargetLocator,
  type TestStep,
} from "@prooftrail/shared";

interface ClaimOption {
  id: string;
  code: string;
  title: string;
}

interface LinkedClaimSelection {
  claimId: string;
  requiredForVerification: boolean;
}

type LocatorMode = "role" | "label" | "placeholder" | "text" | "testId" | "none";

function getLocatorMode(target?: TargetLocator): LocatorMode {
  if (!target) return "none";
  if (target.role) return "role";
  if (target.label) return "label";
  if (target.placeholder) return "placeholder";
  if (target.text) return "text";
  if (target.testId) return "testId";
  return "none";
}

function defaultStep(action: TestStep["action"]): TestStep {
  switch (action) {
    case "navigate":
      return { action: "navigate", url: "/events" };
    case "click":
      return { action: "click", target: { role: "button", name: "Register" } };
    case "fill":
      return { action: "fill", target: { label: "Email" }, value: "student@jiit.ac.in" };
    case "select":
      return { action: "select", target: { label: "Role" }, value: "student" };
    case "waitFor":
      return { action: "waitFor", target: { role: "status" }, timeoutMs: 4000 };
    case "assertText":
      return { action: "assertText", value: "Registration successful" };
    case "assertUrl":
      return { action: "assertUrl", value: "/events" };
    case "assertVisible":
      return { action: "assertVisible", target: { role: "status" } };
    case "screenshot":
      return { action: "screenshot", label: "evidence-capture" };
  }
}

export function TestBuilderClient({
  projectId,
  projectName,
  claims,
  existingTest,
}: {
  projectId: string;
  projectName: string;
  claims: ClaimOption[];
  existingTest?: {
    id: string;
    name: string;
    description: string;
    enabled: boolean;
    steps: TestStep[];
    linkedClaims: LinkedClaimSelection[];
  };
}) {
  const router = useRouter();
  const [name, setName] = useState(existingTest?.name ?? "");
  const [description, setDescription] = useState(existingTest?.description ?? "");
  const [enabled, setEnabled] = useState(existingTest?.enabled ?? true);
  const [steps, setSteps] = useState<TestStep[]>(
    existingTest?.steps ?? [
      { action: "navigate", url: "/events" },
      { action: "click", target: { role: "button", name: "Register for Event" } },
      { action: "assertText", value: "Registration" },
    ],
  );
  const [linkedMap, setLinkedMap] = useState<Record<string, boolean>>(() => {
    const map: Record<string, boolean> = {};
    for (const l of existingTest?.linkedClaims ?? []) {
      map[l.claimId] = l.requiredForVerification;
    }
    return map;
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function updateStep(index: number, next: TestStep) {
    setSteps((prev) => prev.map((item, idx) => (idx === index ? next : item)));
  }

  function moveStep(index: number, delta: -1 | 1) {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= steps.length) return;
    setSteps((prev) => {
      const copy = [...prev];
      const [removed] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, removed);
      return copy;
    });
  }

  function removeStep(index: number) {
    setSteps((prev) => prev.filter((_, idx) => idx !== index));
  }

  function toggleClaimLink(claimId: string) {
    setLinkedMap((prev) => {
      const copy = { ...prev };
      if (claimId in copy) {
        delete copy[claimId];
      } else {
        copy[claimId] = true;
      }
      return copy;
    });
  }

  function renderTargetEditor(
    index: number,
    target: TargetLocator | undefined,
    allowEmpty: boolean,
    onChange: (nextTarget: TargetLocator | undefined) => void,
  ) {
    const mode = getLocatorMode(target);

    const setMode = (nextMode: LocatorMode) => {
      if (nextMode === "none") {
        onChange(undefined);
        return;
      }
      if (nextMode === "role") onChange({ role: "button", name: "" });
      if (nextMode === "label") onChange({ label: "" });
      if (nextMode === "placeholder") onChange({ placeholder: "" });
      if (nextMode === "text") onChange({ text: "" });
      if (nextMode === "testId") onChange({ testId: "" });
    };

    return (
      <div className="grid gap-2 sm:grid-cols-3">
        <div>
          <label className="block text-[11px] font-medium text-slate-600">
            Locator Strategy
          </label>
          <select
            aria-label={`Step ${index + 1} locator strategy`}
            value={mode}
            onChange={(e) => setMode(e.target.value as LocatorMode)}
            className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
          >
            {allowEmpty && <option value="none">Whole page body</option>}
            <option value="role">ARIA Role + Name</option>
            <option value="label">Form Label</option>
            <option value="placeholder">Input Placeholder</option>
            <option value="text">Visible Text</option>
            <option value="testId">data-testid</option>
          </select>
        </div>

        {mode === "role" && (
          <>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">ARIA Role</label>
              <select
                value={target?.role ?? "button"}
                onChange={(e) =>
                  onChange({ role: e.target.value as TargetLocator["role"], name: target?.name })
                }
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                {ALLOWED_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600">
                Accessible Name (optional)
              </label>
              <input
                type="text"
                value={target?.name ?? ""}
                onChange={(e) =>
                  onChange({
                    role: target?.role ?? "button",
                    name: e.target.value || undefined,
                  })
                }
                placeholder="Submit"
                className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
              />
            </div>
          </>
        )}

        {mode === "label" && (
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-slate-600">Label Text</label>
            <input
              type="text"
              value={target?.label ?? ""}
              onChange={(e) => onChange({ label: e.target.value })}
              placeholder="Email"
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
        )}

        {mode === "placeholder" && (
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-slate-600">Placeholder</label>
            <input
              type="text"
              value={target?.placeholder ?? ""}
              onChange={(e) => onChange({ placeholder: e.target.value })}
              placeholder="student@jiit.ac.in"
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
        )}

        {mode === "text" && (
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-slate-600">Element Text</label>
            <input
              type="text"
              value={target?.text ?? ""}
              onChange={(e) => onChange({ text: e.target.value })}
              placeholder="Registration successful"
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
        )}

        {mode === "testId" && (
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-slate-600">data-testid</label>
            <input
              type="text"
              value={target?.testId ?? ""}
              onChange={(e) => onChange({ testId: e.target.value })}
              placeholder="submit-btn"
              className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
          </div>
        )}
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const payload = {
      name,
      description,
      enabled,
      steps,
      linkedClaims: Object.entries(linkedMap).map(([claimId, requiredForVerification]) => ({
        claimId,
        requiredForVerification,
      })),
    };

    const validation = UpsertTestCaseSchema.safeParse(payload);
    if (!validation.success) {
      const firstIssue = validation.error.issues[0];
      setError(
        `${firstIssue?.path.join(".") || "Test"}: ${firstIssue?.message ?? "Invalid test definition"}`,
      );
      return;
    }

    setSaving(true);
    try {
      const url = existingTest
        ? `/api/projects/${projectId}/tests/${existingTest.id}`
        : `/api/projects/${projectId}/tests`;
      const method = existingTest ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed saving test case.");
        return;
      }
      router.push(`/projects/${projectId}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed saving test case.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div>
        <Link
          href={`/projects/${projectId}`}
          className="text-xs font-semibold text-blue-600 hover:underline"
        >
          &larr; Back to {projectName}
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          {existingTest ? "Edit Structured Test" : "Visual Test Builder"}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Compose Playwright browser workflows using accessible locators. Every test requires at
          least one assertion step.
        </p>
      </div>

      {/* Test Metadata */}
      <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-semibold text-slate-700">Test Name</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Student event registration"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-700">Description</label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Verifies students can register on /events"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          Test enabled for project verification runs
        </label>
      </div>

      {/* Claim Mapping */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-bold text-slate-900">Map to Feature Claims</h2>
        {claims.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">
            No claims in this project yet. You can still save the test and link claims later.
          </p>
        ) : (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {claims.map((c) => {
              const linked = c.id in linkedMap;
              return (
                <div
                  key={c.id}
                  className={`flex items-center justify-between rounded-lg border p-3 text-xs ${
                    linked ? "border-blue-300 bg-blue-50/50" : "border-slate-200"
                  }`}
                >
                  <label className="flex items-center gap-2 font-medium text-slate-800">
                    <input
                      type="checkbox"
                      checked={linked}
                      onChange={() => toggleClaimLink(c.id)}
                    />
                    <span className="font-mono font-bold">{c.code}</span>
                    <span>{c.title}</span>
                  </label>
                  {linked && (
                    <label className="flex items-center gap-1 text-[11px] text-slate-600">
                      <input
                        type="checkbox"
                        checked={linkedMap[c.id]}
                        onChange={(e) =>
                          setLinkedMap((prev) => ({ ...prev, [c.id]: e.target.checked }))
                        }
                      />
                      Required
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Step Builder */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">Test Steps ({steps.length}/30)</h2>
          <button
            type="button"
            disabled={steps.length >= 30}
            onClick={() => setSteps((prev) => [...prev, defaultStep("click")])}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Step
          </button>
        </div>

        <div className="space-y-3">
          {steps.map((step, idx) => (
            <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-200 px-2 py-0.5 font-mono text-xs font-bold">
                    #{idx + 1}
                  </span>
                  <select
                    value={step.action}
                    onChange={(e) => updateStep(idx, defaultStep(e.target.value as TestStep["action"]))}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold"
                  >
                    <option value="navigate">navigate</option>
                    <option value="click">click</option>
                    <option value="fill">fill</option>
                    <option value="select">select</option>
                    <option value="waitFor">waitFor</option>
                    <option value="assertText">assertText</option>
                    <option value="assertUrl">assertUrl</option>
                    <option value="assertVisible">assertVisible</option>
                    <option value="screenshot">screenshot</option>
                  </select>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => moveStep(idx, -1)}
                    disabled={idx === 0}
                    className="rounded border border-slate-300 bg-white p-1 text-slate-600 disabled:opacity-40"
                    title="Move up"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveStep(idx, 1)}
                    disabled={idx === steps.length - 1}
                    className="rounded border border-slate-300 bg-white p-1 text-slate-600 disabled:opacity-40"
                    title="Move down"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeStep(idx)}
                    disabled={steps.length <= 1}
                    className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-700 disabled:opacity-40"
                    title="Delete step"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="mt-3 space-y-2">
                {step.action === "navigate" && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      Relative Path or URL
                    </label>
                    <input
                      type="text"
                      value={step.url}
                      onChange={(e) => updateStep(idx, { action: "navigate", url: e.target.value })}
                      placeholder="/events"
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                )}

                {step.action === "click" &&
                  renderTargetEditor(idx, step.target, false, (t) => {
                    if (t) updateStep(idx, { action: "click", target: t });
                  })}

                {step.action === "fill" && (
                  <>
                    {renderTargetEditor(idx, step.target, false, (t) => {
                      if (t) updateStep(idx, { ...step, target: t });
                    })}
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        Input Value
                      </label>
                      <input
                        type="text"
                        value={step.value}
                        onChange={(e) => updateStep(idx, { ...step, value: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </>
                )}

                {step.action === "select" && (
                  <>
                    {renderTargetEditor(idx, step.target, false, (t) => {
                      if (t) updateStep(idx, { ...step, target: t });
                    })}
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        Option Value
                      </label>
                      <input
                        type="text"
                        value={step.value}
                        onChange={(e) => updateStep(idx, { ...step, value: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </>
                )}

                {step.action === "waitFor" && (
                  <>
                    {renderTargetEditor(idx, step.target, false, (t) => {
                      if (t) updateStep(idx, { ...step, target: t });
                    })}
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        Timeout (ms, 200-15000)
                      </label>
                      <input
                        type="number"
                        min={200}
                        max={15000}
                        value={step.timeoutMs ?? 4000}
                        onChange={(e) =>
                          updateStep(idx, { ...step, timeoutMs: Number(e.target.value) || 4000 })
                        }
                        className="mt-1 w-40 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </>
                )}

                {step.action === "assertText" && (
                  <>
                    {renderTargetEditor(idx, step.target, true, (t) =>
                      updateStep(idx, { ...step, target: t }),
                    )}
                    <div>
                      <label className="block text-[11px] font-medium text-slate-600">
                        Expected Substring
                      </label>
                      <input
                        type="text"
                        value={step.value}
                        onChange={(e) => updateStep(idx, { ...step, value: e.target.value })}
                        className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </>
                )}

                {step.action === "assertUrl" && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      Expected URL Substring
                    </label>
                    <input
                      type="text"
                      value={step.value}
                      onChange={(e) => updateStep(idx, { action: "assertUrl", value: e.target.value })}
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                )}

                {step.action === "assertVisible" &&
                  renderTargetEditor(idx, step.target, false, (t) => {
                    if (t) updateStep(idx, { action: "assertVisible", target: t });
                  })}

                {step.action === "screenshot" && (
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600">
                      Label (alphanumeric, &apos;-&apos; or &apos;_&apos;)
                    </label>
                    <input
                      type="text"
                      value={step.label ?? ""}
                      onChange={(e) =>
                        updateStep(idx, {
                          action: "screenshot",
                          label: e.target.value || undefined,
                        })
                      }
                      className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono"
                    />
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Live Validated JSON Preview */}
      <details className="rounded-xl border border-slate-200 bg-white p-4">
        <summary className="cursor-pointer text-xs font-semibold text-slate-700">
          Inspect Generated JSON DSL
        </summary>
        <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-900 p-4 text-xs text-slate-100">
          {JSON.stringify({ name, steps }, null, 2)}
        </pre>
      </details>

      {error && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {error}
        </div>
      )}

      <div className="flex gap-3">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          {saving ? "Saving..." : existingTest ? "Save Test Changes" : "Create Structured Test"}
        </button>
        <Link
          href={`/projects/${projectId}`}
          className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
