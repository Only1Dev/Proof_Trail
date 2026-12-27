import assert from "node:assert/strict";
import test from "node:test";
import { TestDefinitionSchema, hasAtLeastOneAssertion } from "@prooftrail/shared";
import { DEMO_EVENTHUB_PRESET } from "./demo-presets";
import { hashStepsCanonical } from "./hash";

test("all DEMO_EVENTHUB_PRESET linked tests pass DSL schema and contain assertions", () => {
  assert.equal(DEMO_EVENTHUB_PRESET.length, 6);
  const c6 = DEMO_EVENTHUB_PRESET.find((c) => c.code === "C6");
  assert.equal(c6?.linkedTest, undefined, "C6 should remain unlinked to demonstrate Untested");

  for (const item of DEMO_EVENTHUB_PRESET) {
    if (!item.linkedTest) continue;
    const parsed = TestDefinitionSchema.safeParse({
      name: item.linkedTest.name,
      description: item.linkedTest.description,
      steps: item.linkedTest.steps,
    });
    assert.equal(parsed.success, true, `Preset ${item.code} failed DSL validation`);
    assert.equal(
      hasAtLeastOneAssertion(item.linkedTest.steps),
      true,
      `Preset ${item.code} must contain at least one assertion`,
    );
    assert.equal(hashStepsCanonical(item.linkedTest.steps).length, 64);
  }
});
