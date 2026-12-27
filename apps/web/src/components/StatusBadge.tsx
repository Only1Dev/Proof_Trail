import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  Clock,
  HelpCircle,
  Loader2,
  XCircle,
} from "lucide-react";
import type { ClaimStatus, ErrorCategory, RunStatus } from "@prooftrail/shared";

const CLAIM_BADGE_MAP: Record<
  ClaimStatus,
  { label: string; classes: string; Icon: typeof CheckCircle2 }
> = {
  verified: {
    label: "Verified",
    classes: "bg-emerald-50 text-emerald-800 border-emerald-200",
    Icon: CheckCircle2,
  },
  failed: {
    label: "Failed",
    classes: "bg-rose-50 text-rose-800 border-rose-200",
    Icon: XCircle,
  },
  partially_verified: {
    label: "Partially Verified",
    classes: "bg-amber-50 text-amber-800 border-amber-200",
    Icon: AlertTriangle,
  },
  untested: {
    label: "Untested",
    classes: "bg-slate-100 text-slate-700 border-slate-300",
    Icon: CircleDashed,
  },
  inconclusive: {
    label: "Inconclusive",
    classes: "bg-violet-50 text-violet-800 border-violet-200",
    Icon: HelpCircle,
  },
};

export function ClaimStatusBadge({ status }: { status: ClaimStatus }) {
  const cfg = CLAIM_BADGE_MAP[status];
  const Icon = cfg.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cfg.classes}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      {cfg.label}
    </span>
  );
}

const RUN_BADGE_MAP: Record<
  RunStatus,
  { label: string; classes: string; Icon: typeof CheckCircle2; spin?: boolean }
> = {
  queued: {
    label: "Queued",
    classes: "bg-slate-100 text-slate-700 border-slate-300",
    Icon: Clock,
  },
  running: {
    label: "Running",
    classes: "bg-sky-50 text-sky-800 border-sky-200",
    Icon: Loader2,
    spin: true,
  },
  passed: {
    label: "Passed",
    classes: "bg-emerald-50 text-emerald-800 border-emerald-200",
    Icon: CheckCircle2,
  },
  failed: {
    label: "Failed",
    classes: "bg-rose-50 text-rose-800 border-rose-200",
    Icon: XCircle,
  },
  inconclusive: {
    label: "Inconclusive",
    classes: "bg-violet-50 text-violet-800 border-violet-200",
    Icon: HelpCircle,
  },
};

export function RunStatusBadge({ status }: { status: RunStatus }) {
  const cfg = RUN_BADGE_MAP[status];
  const Icon = cfg.Icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${cfg.classes}`}
    >
      <Icon className={`h-3.5 w-3.5 shrink-0 ${cfg.spin ? "animate-spin" : ""}`} />
      {cfg.label}
    </span>
  );
}

const ERROR_CATEGORY_LABELS: Record<ErrorCategory, string> = {
  none: "None",
  assertion_failed: "Assertion Failure (Product)",
  element_not_found: "Element Not Found (Product)",
  navigation_error: "Navigation Failure (Product)",
  timeout: "Execution Timeout (Inconclusive)",
  browser_crash: "Browser Crash (Inconclusive)",
  infrastructure_error: "Infrastructure Error (Inconclusive)",
  invalid_definition: "Invalid Test / Blocked Target",
};

export function ErrorCategoryPill({ category }: { category: ErrorCategory }) {
  if (category === "none") return null;
  const isProduct =
    category === "assertion_failed" ||
    category === "element_not_found" ||
    category === "navigation_error";
  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium ${
        isProduct
          ? "border-rose-200 bg-rose-50 text-rose-800"
          : "border-violet-200 bg-violet-50 text-violet-800"
      }`}
    >
      {ERROR_CATEGORY_LABELS[category]}
    </span>
  );
}
