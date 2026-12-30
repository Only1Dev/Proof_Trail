import { z } from "zod";
import {
  hasAtLeastOneAssertion,
  SafeApplicationUrlSchema,
  TestStepSchema,
} from "./dsl.js";

export const CreateProjectSchema = z
  .object({
    name: z.string().trim().max(100).optional().default(""),
    description: z.string().trim().max(1000).default(""),
    applicationUrl: SafeApplicationUrlSchema.optional().or(z.literal("")),
    githubUrl: z
      .string()
      .trim()
      .url({ message: "GitHub Repository URL must be a valid URL." })
      .refine((u) => /^https:\/\/github\.com\/[^/\s]+\/[^/\s]+/i.test(u), {
        message: "GitHub URL must be a repository link like https://github.com/owner/repo",
      })
      .optional()
      .or(z.literal("")),
  })
  .refine((data) => Boolean(data.applicationUrl || data.githubUrl), {
    message:
      "Provide at least a Deployed Application URL or a GitHub Repository URL (or both).",
    path: ["applicationUrl"],
  });

export const ClaimPrioritySchema = z.enum(["critical", "high", "medium", "low"]);

export const CreateClaimSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .max(20)
    .regex(/^[A-Za-z0-9_-]+$/, "Claim code must be alphanumeric, '_' or '-'"),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).default(""),
  expectedBehaviour: z.string().trim().min(2).max(1000),
  priority: ClaimPrioritySchema.default("high"),
});

export const UpdateClaimSchema = CreateClaimSchema.partial();

export const UpsertTestCaseSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    description: z.string().trim().max(1000).default(""),
    enabled: z.boolean().default(true),
    steps: z.array(TestStepSchema).min(1).max(30),
    linkedClaims: z
      .array(
        z.object({
          claimId: z.string().uuid(),
          requiredForVerification: z.boolean().default(true),
        }),
      )
      .default([]),
  })
  .refine((data) => hasAtLeastOneAssertion(data.steps), {
    message:
      "Every test case must include at least one assertion step (assertText, assertUrl, or assertVisible).",
  });

export const TriggerRunsSchema = z.object({
  testCaseIds: z.array(z.string().uuid()).min(1).max(20).optional(),
});

export const ShareSettingsSchema = z.object({
  isPublicReport: z.boolean(),
  rotateSlug: z.boolean().optional(),
});

export const CreateCiTokenSchema = z.object({
  name: z.string().trim().min(1).max(80).default("GitHub Actions CI"),
});

export const CiTriggerSchema = z.object({
  targetUrl: SafeApplicationUrlSchema.optional(),
  testCaseIds: z.array(z.string().uuid()).min(1).max(20).optional(),
  gitSha: z
    .string()
    .trim()
    .regex(/^[a-fA-F0-9]{7,64}$/, "gitSha must be a 7-64 char hex SHA")
    .optional(),
  gitRef: z.string().trim().min(1).max(200).optional(),
});

export const RequestPageScanSchema = z.object({
  pathOrUrl: z.string().trim().max(500).optional(),
});

export const DraftTestWithAiSchema = z.object({
  claimId: z.string().uuid().optional(),
  claimTitle: z.string().trim().min(3).max(160),
  expectedBehaviour: z.string().trim().min(3).max(500),
  pagePath: z.string().trim().max(300).optional(),
  scannedElements: z
    .array(
      z.object({
        kind: z.string(),
        label: z.string(),
        suggestedAction: z.string(),
        target: z.record(z.unknown()),
      }),
    )
    .max(80)
    .optional(),
});
