import test from "node:test";
import assert from "node:assert/strict";
import {
  extractSuggestedClaimsFromReadme,
  parseGitHubRepoUrl,
} from "./github";

test("parseGitHubRepoUrl extracts owner and repo and strips .git suffix", () => {
  assert.deepEqual(parseGitHubRepoUrl("https://github.com/Only1Dev/Proof_Trail.git"), {
    owner: "Only1Dev",
    repo: "Proof_Trail",
    canonicalUrl: "https://github.com/Only1Dev/Proof_Trail",
  });
  assert.equal(parseGitHubRepoUrl("https://gitlab.com/org/repo"), null);
  assert.equal(parseGitHubRepoUrl("http://github.com/org/repo"), null);
});

test("extractSuggestedClaimsFromReadme parses feature bullets deterministically", () => {
  const md = `
# Sample App

## Installation
- Run npm install
- Copy env file

## Features
- **User Signup**: New users can register with email and password.
- [Event Creation](/docs) - Organizers publish campus events with seat caps.
- Participant CSV Export: Organizers download participant lists.
`;
  const claims = extractSuggestedClaimsFromReadme(md);
  assert.equal(claims.length, 3);
  assert.equal(claims[0].title, "User Signup");
  assert.match(claims[0].expectedBehaviour, /register with email/);
  assert.equal(claims[1].title, "Event Creation");
  assert.equal(claims[2].title, "Participant CSV Export");
});

test("extractSuggestedClaimsFromReadme preserves hyphenated words and skips intro bullets", () => {
  const md = `
## Key Features
- **Triple-Panel Hackathon Simulator:** Live requester, worker, and dispatch views.
- **Zero-Install Web Portal:** Opens directly in any modern browser.
- **Simulates UPI QR Codes and 1-tap pre-auth:** Holds escrow funds until approved.
- Works 100% Free Out of the Box:
`;
  const claims = extractSuggestedClaimsFromReadme(md);
  assert.equal(claims.length, 3);
  assert.equal(claims[0].title, "Triple-Panel Hackathon Simulator");
  assert.equal(claims[1].title, "Zero-Install Web Portal");
  assert.equal(claims[2].title, "Simulates UPI QR Codes and 1-tap pre-auth");
});
