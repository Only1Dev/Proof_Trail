import type { SupabaseClient } from "@supabase/supabase-js";
import type { GeneratedArtifact } from "./executor.js";

export interface UploadedArtifact {
  evidenceType: GeneratedArtifact["evidenceType"];
  fileName: string;
  storagePath: string;
  sizeBytes: number;
  sha256: string;
  capturedAt: string;
  metadata: Record<string, unknown>;
}

export async function uploadEvidenceArtifacts(params: {
  supabase: SupabaseClient;
  projectId: string;
  testRunId: string;
  artifacts: ReadonlyArray<GeneratedArtifact>;
}): Promise<UploadedArtifact[]> {
  const uploaded: UploadedArtifact[] = [];

  for (const item of params.artifacts) {
    const storagePath = `${params.projectId}/${params.testRunId}/${item.fileName}`;
    const contentType = item.evidenceType === "screenshot" ? "image/png" : "application/zip";

    const { error } = await params.supabase.storage
      .from("evidence")
      .upload(storagePath, item.buffer, {
        contentType,
        upsert: true,
      });

    if (error) {
      throw new Error(`Storage upload failed for ${item.fileName}: ${error.message}`);
    }

    uploaded.push({
      evidenceType: item.evidenceType,
      fileName: item.fileName,
      storagePath,
      sizeBytes: item.sizeBytes,
      sha256: item.sha256,
      capturedAt: item.capturedAt,
      metadata: item.metadata,
    });
  }

  return uploaded;
}
