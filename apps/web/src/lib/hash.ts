import crypto from "node:crypto";
import { canonicalizeSteps, type TestStep } from "@prooftrail/shared";

export function hashStepsCanonical(steps: ReadonlyArray<TestStep>): string {
  return crypto.createHash("sha256").update(canonicalizeSteps(steps)).digest("hex");
}
