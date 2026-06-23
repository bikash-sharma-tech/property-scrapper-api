import mongoose from "mongoose";

const sourceResultSchema = new mongoose.Schema(
  {
    sourceId: { type: mongoose.Schema.Types.ObjectId, ref: "Source", default: null },
    sourceName: { type: String, default: "" },
    status: {
      type: String,
      enum: ["PENDING", "RUNNING", "COMPLETED", "FAILED", "BLOCKED", "STOPPED"],
      default: "PENDING"
    },
    currentUrl: { type: String, default: "" },
    visitedPages: { type: Number, default: 0 },
    processedKeywords: { type: Number, default: 0 },
    totalKeywords: { type: Number, default: 0 },
    recordsFound: { type: Number, default: 0 },
    insertedCount: { type: Number, default: 0 },
    updatedCount: { type: Number, default: 0 },
    duplicateCount: { type: Number, default: 0 },
    failedCount: { type: Number, default: 0 },
    failedPages: { type: Number, default: 0 },
    blockedReason: { type: String, default: "" },
    lastError: { type: String, default: "" }
  },
  { _id: false }
);

const progressEventSchema = new mongoose.Schema(
  {
    stage: { type: String, default: "" },
    message: { type: String, default: "" },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const scraperSessionSchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    startedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    stateId: { type: mongoose.Schema.Types.ObjectId, ref: "State", required: true },
    cityIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "City", required: true }],
    propertyTypeIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "PropertyType", required: true }],
    propertyCategoryIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "PropertyCategory", required: true }],
    sourceIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Source", required: true }],
    status: {
      type: String,
      enum: ["PENDING", "RUNNING", "COMPLETED", "FAILED", "STOPPED"],
      default: "PENDING"
    },
    stopRequested: { type: Boolean, default: false },
    totalSources: { type: Number, default: 0 },
    totalCities: { type: Number, default: 0 },
    totalFound: { type: Number, default: 0 },
    totalPropertiesFound: { type: Number, default: 0 },
    totalInserted: { type: Number, default: 0 },
    totalDuplicate: { type: Number, default: 0 },
    totalFailed: { type: Number, default: 0 },
    retryCount: { type: Number, default: 0 },
    progressPercentage: { type: Number, default: 0 },
    currentSource: { type: String, default: "" },
    currentUrl: { type: String, default: "" },
    currentStage: { type: String, default: "QUEUED" },
    stageMessage: { type: String, default: "" },
    sourceResults: { type: [sourceResultSchema], default: [] },
    progressEvents: { type: [progressEventSchema], default: [] },
    improvementSuggestions: [{ type: String }],
    startedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    errorMessage: { type: String, default: "" }
  },
  {
    collection: "scraperjobs",
    timestamps: { createdAt: "createdAt", updatedAt: true }
  }
);

scraperSessionSchema.index({ organizationId: 1, status: 1 });
scraperSessionSchema.index({ organizationId: 1, createdAt: -1 });

export const ScraperSession =
  mongoose.models.ScraperJob || mongoose.model("ScraperJob", scraperSessionSchema);
export const ScraperJob = ScraperSession;
