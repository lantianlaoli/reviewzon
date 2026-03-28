import { z } from "zod";

export const importedReviewRowSchema = z.object({
  id: z.string().min(1),
  asin: z.string().trim().min(1),
  content: z.string().trim().min(1),
  sellingPoints: z.array(z.string().trim().min(1)).default([]),
});

export const reviewFeedbackPointSchema = z.object({
  text: z.string().trim().min(1),
  theme: z.string().trim().min(1),
});

export const reviewExtractedRowSchema = importedReviewRowSchema.extend({
  pros: z.array(reviewFeedbackPointSchema).default([]),
  cons: z.array(reviewFeedbackPointSchema).default([]),
});

export const reviewThemeSummarySchema = z.object({
  topPros: z.array(z.string().trim().min(1)).max(5).default([]),
  topCons: z.array(z.string().trim().min(1)).max(5).default([]),
});

export const reviewMappedRowSchema = importedReviewRowSchema.extend({
  positiveSlots: z.array(z.string()).length(5).default(["", "", "", "", ""]),
  negativeSlots: z.array(z.string()).length(5).default(["", "", "", "", ""]),
});

export const reviewBatchRequestSchema = z.object({
  rows: z.array(importedReviewRowSchema).min(1).max(100),
});

export const analyzeProgressEventSchema = z.object({
  type: z.literal("progress"),
  total: z.number().int().min(0),
  completed: z.number().int().min(0),
});

export const analyzeSummaryEventSchema = reviewThemeSummarySchema.extend({
  type: z.literal("summary"),
});

export const analyzeChunkEventSchema = z.object({
  type: z.literal("chunk"),
  rows: z.array(reviewMappedRowSchema),
});

export const analyzeDoneEventSchema = z.object({
  type: z.literal("done"),
  total: z.number().int().min(0),
  completed: z.number().int().min(0),
});

export const analyzeErrorEventSchema = z.object({
  type: z.literal("error"),
  message: z.string().min(1),
});

export const analyzeStreamEventSchema = z.discriminatedUnion("type", [
  analyzeProgressEventSchema,
  analyzeSummaryEventSchema,
  analyzeChunkEventSchema,
  analyzeDoneEventSchema,
  analyzeErrorEventSchema,
]);

export type ImportedReviewRow = z.infer<typeof importedReviewRowSchema>;
export type ReviewFeedbackPoint = z.infer<typeof reviewFeedbackPointSchema>;
export type ReviewExtractedRow = z.infer<typeof reviewExtractedRowSchema>;
export type ReviewThemeSummary = z.infer<typeof reviewThemeSummarySchema>;
export type ReviewMappedRow = z.infer<typeof reviewMappedRowSchema>;
export type AnalyzeStreamEvent = z.infer<typeof analyzeStreamEventSchema>;

export function normalizeTokenList(input: string): string[] {
  return input
    .split(/[\n;,，；]+/g)
    .map((value) => value.trim())
    .filter(Boolean);
}

export function dedupeStrings(values: string[]): string[] {
  const seen = new Set<string>();

  return values.filter((value) => {
    const key = value.trim().toLowerCase();
    if (!key || seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export function dedupeFeedbackPoints(values: ReviewFeedbackPoint[]): ReviewFeedbackPoint[] {
  const seen = new Set<string>();

  return values.filter((value) => {
    const key = `${normalizeCanonicalKey(value.theme)}::${normalizeCanonicalKey(value.text)}`;

    if (!value.text.trim() || !value.theme.trim() || seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

export function normalizeCanonicalKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s\n\r\t]+/g, "")
    .replace(/[()（）[\]【】'",.:;!?，。；：、/\\-]/g, "");
}
