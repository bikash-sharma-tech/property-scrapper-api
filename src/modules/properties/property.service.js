import { duplicateService } from "../../services/duplicate.service.js";
import { Property } from "./property.model.js";

class PropertyService {
  async saveScrapedProperty(payload) {
    const duplicateCheck = await duplicateService.resolve({
      organizationId: payload.organizationId,
      sourceUrl: payload.sourceUrl,
      propertyHash: payload.propertyHash
    });

    if (duplicateCheck.mode === "update_existing") {
      duplicateCheck.record.set({
        ...payload,
        sessionId: payload.sessionId,
        jobId: payload.sessionId,
        updatedAt: new Date()
      });
      await duplicateCheck.record.save();

      return {
        action: "updated",
        property: duplicateCheck.record.toObject()
      };
    }

    const property = await Property.create({
      ...payload,
      sessionId: payload.sessionId,
      jobId: payload.sessionId,
      isDuplicate: duplicateCheck.mode === "insert_duplicate",
      duplicateStatus: duplicateCheck.mode === "insert_duplicate" ? "DUPLICATE" : "UNIQUE"
    });

    return {
      action: duplicateCheck.mode === "insert_duplicate" ? "duplicate" : "inserted",
      property: property.toObject()
    };
  }
}

export const propertyService = new PropertyService();
