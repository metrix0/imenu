// Server-only capacity budgets; free Assistant allowances are defined in access.ts.
export const DEEP_ANALYSIS_MODEL =
  process.env.IA_VENDAS_ANALYSIS_MODEL?.trim() || "gpt-6.2-sol";

export const MODELS = {
  chat: process.env.IA_VENDAS_CHAT_MODEL || "gpt-6-luna",
  analysis: DEEP_ANALYSIS_MODEL,
  image: process.env.IA_VENDAS_IMAGE_MODEL?.trim() || "gpt-image-2.6-sunburst",
};
export const ANALYSIS_REQUEST_CARD = JSON.stringify([{ type: "analysis_request" }]);
export const CART_ADDON_ADOPTION = { low: 0.1, high: 0.2 };
export const LIMITS = {
  input: 1_850_000,
  output: 156_000,
  images: 75,
  imageBatch: 8,
  runInput: 100_000,
  assistantRetryInput: 20_000,
  monthlyChatInput: 2_000_000,
  monthlyChatOutput: 120_000,
  analysisInput: 200_000,
  analysisSnapshotChars: 48_000,
  analysisReadTokens: 12_000,
  analysisRequestOverhead: 8_000,
  analysisRounds: 3,
  analysisPhotos: 10,
  analysisProductReviews: 10,
  chatOutput: 6_000,
  analysisOutput: 16_000,
  analysisVerificationOutput: 3_000,
  analysisSynthesisOutput: 10_000,
  attachments: 3,
  fileBytes: 8_388_608,
  monthlyFileBytes: 104_857_600,
  operations: 20,
  actions: 15,
  cooldownDays: 14,
};
export const PRIVATE_BUCKET = "ia-vendas-private";

