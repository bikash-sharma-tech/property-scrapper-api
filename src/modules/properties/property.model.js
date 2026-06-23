import mongoose from "mongoose";

const propertySchema = new mongoose.Schema(
  {
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
    sessionId: { type: mongoose.Schema.Types.ObjectId, ref: "ScraperJob", required: true },
    jobId: { type: mongoose.Schema.Types.ObjectId, ref: "ScraperJob", default: null },
    sourceId: { type: mongoose.Schema.Types.ObjectId, ref: "Source", required: true },
    stateId: { type: mongoose.Schema.Types.ObjectId, ref: "State", required: true },
    cityId: { type: mongoose.Schema.Types.ObjectId, ref: "City", required: true },
    propertyTypeId: { type: mongoose.Schema.Types.ObjectId, ref: "PropertyType", required: true },
    propertyCategoryId: { type: mongoose.Schema.Types.ObjectId, ref: "PropertyCategory", required: true },
    title: { type: String, required: true, trim: true },
    price: { type: Number, default: 0 },
    priceText: { type: String, default: "" },
    location: { type: String, default: "" },
    locality: { type: String, default: "" },
    address: { type: String, default: "" },
    area: { type: String, default: "" },
    areaValue: { type: Number, default: 0 },
    areaUnit: { type: String, default: "" },
    bedrooms: { type: Number, default: 0 },
    bathrooms: { type: Number, default: 0 },
    balconies: { type: Number, default: 0 },
    furnishing: { type: String, default: "" },
    ownership: { type: String, default: "" },
    facing: { type: String, default: "" },
    floor: { type: String, default: "" },
    sellerName: { type: String, default: "" },
    sellerType: { type: String, default: "" },
    listingType: { type: String, default: "" },
    shortDescription: { type: String, default: "" },
    description: { type: String, default: "" },
    amenities: [{ type: String }],
    images: [{ type: String }],
    sourceName: { type: String, required: true },
    sourceRootUrl: { type: String, required: true },
    sourceUrl: { type: String, required: true },
    rawText: { type: String, default: "" },
    rawData: { type: Object, default: {} },
    normalizedData: { type: Object, default: {} },
    aiSummary: { type: String, default: "" },
    aiTags: [{ type: String }],
    aiScore: { type: Number, default: 0 },
    propertyHash: { type: String, required: true },
    scrapedAt: { type: Date, default: Date.now },
    isDuplicate: { type: Boolean, default: false },
    duplicateStatus: { type: String, default: "UNIQUE" }
  },
  { collection: "properties", timestamps: true }
);

propertySchema.index({ organizationId: 1, cityId: 1 });
propertySchema.index({ organizationId: 1, propertyTypeId: 1 });
propertySchema.index({ organizationId: 1, propertyCategoryId: 1 });
propertySchema.index({ organizationId: 1, sourceId: 1 });
propertySchema.index({ organizationId: 1, sourceUrl: 1 });
propertySchema.index({ organizationId: 1, propertyHash: 1 });
propertySchema.index({ organizationId: 1, scrapedAt: -1 });
propertySchema.index({ title: "text", description: "text", locality: "text", location: "text" });

export const Property = mongoose.models.Property || mongoose.model("Property", propertySchema);
