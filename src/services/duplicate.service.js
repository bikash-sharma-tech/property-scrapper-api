import { Property } from "../modules/properties/property.model.js";

class DuplicateService {
  async resolve({ organizationId, sourceUrl, propertyHash }) {
    const existingBySource = await Property.findOne({ organizationId, sourceUrl });
    if (existingBySource) {
      return {
        mode: "update_existing",
        record: existingBySource
      };
    }

    const existingByHash = await Property.findOne({ organizationId, propertyHash }).select("_id").lean();
    if (existingByHash) {
      return {
        mode: "insert_duplicate",
        record: existingByHash
      };
    }

    return {
      mode: "insert_new",
      record: null
    };
  }
}

export const duplicateService = new DuplicateService();
