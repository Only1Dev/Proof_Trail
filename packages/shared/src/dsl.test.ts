import assert from "node:assert/strict";
import test from "node:test";
import {
  CiTriggerSchema,
  CreateProjectSchema,
  UpsertTestCaseSchema,
} from "./api-contracts.js";
import { canonicalizeSteps, TestDefinitionSchema } from "./dsl.js";

test("DSL accepts valid accessible steps and rejects non-assertion tests at contract level", () => {
  const valid = TestDefinitionSchema.safeParse({
    name: "User login",
    steps: [
      { action: "navigate", url: "/login" },
      { action: "fill", target: { label: "Email" }, value: "student@jiit.ac.in" },
      { action: "click", target: { role: "button", name: "Sign in" } },
      { action: "assertUrl", value: "/events" },
    ],
  });
  assert.equal(valid.success, true);

  const noAssertion = UpsertTestCaseSchema.safeParse({
    name: "Click only",
    steps: [{ action: "click", target: { role: "button", name: "Submit" } }],
    linkedClaims: [],
  });
  assert.equal(noAssertion.success, false);
});

test("DSL rejects javascript URLs and disallowed ARIA roles", () => {
  const badUrl = TestDefinitionSchema.safeParse({
    name: "XSS",
    steps: [{ action: "navigate", url: "javascript:alert(1)" }],
  });
  assert.equal(badUrl.success, false);

  const badRole = TestDefinitionSchema.safeParse({
    name: "Bad role",
    steps: [{ action: "click", target: { role: "script" as never, name: "x" } }],
  });
  assert.equal(badRole.success, false);
});

test("canonicalizeSteps produces stable JSON independent of key ordering", () => {
  const a = canonicalizeSteps([{ action: "click", target: { name: "Go", role: "button" } }]);
  const b = canonicalizeSteps([{ target: { role: "button", name: "Go" }, action: "click" }]);
  assert.equal(a, b);
});

test("CiTriggerSchema validates optional preview targetUrl, gitSha, and gitRef", () => {
  const valid = CiTriggerSchema.safeParse({
    targetUrl: "https://preview-123.vercel.app",
    gitSha: "d7ce510",
    gitRef: "refs/pull/4/merge",
  });
  assert.equal(valid.success, true);

  const badSha = CiTriggerSchema.safeParse({ gitSha: "not-hex!" });
  assert.equal(badSha.success, false);
});

test("CreateProjectSchema accepts Deployed URL only, GitHub URL only, or both, and rejects neither", () => {
  assert.equal(
    CreateProjectSchema.safeParse({
      name: "App URL Only",
      applicationUrl: "https://example.com",
      githubUrl: "",
    }).success,
    true,
  );
  assert.equal(
    CreateProjectSchema.safeParse({
      name: "GitHub Only",
      applicationUrl: "",
      githubUrl: "https://github.com/Only1Dev/Proof_Trail",
    }).success,
    true,
  );
  assert.equal(
    CreateProjectSchema.safeParse({
      name: "Both URLs",
      applicationUrl: "https://example.com",
      githubUrl: "https://github.com/Only1Dev/Proof_Trail",
    }).success,
    true,
  );
  assert.equal(
    CreateProjectSchema.safeParse({
      name: "Neither URL",
      applicationUrl: "",
      githubUrl: "",
    }).success,
    false,
  );
});
