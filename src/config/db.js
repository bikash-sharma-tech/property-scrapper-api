import mongoose from "mongoose";
import { env } from "./env.js";
import { Property } from "../models/Property.js";
import { Source } from "../models/Source.js";

export const connectDb = async () => {
  if (!env.mongodbUri) {
    throw new Error("MONGODB_URI is required.");
  }

  await mongoose.connect(env.mongodbUri, {
    autoIndex: true
  });

  try {
    const indexes = await Property.collection.indexes();
    const legacySourceUrlIndex = indexes.find((index) => index.name === "sourceUrl_1");
    if (legacySourceUrlIndex) {
      await Property.collection.dropIndex("sourceUrl_1");
      console.log("Dropped legacy index: properties.sourceUrl_1");
    }
  } catch (error) {
    console.warn("Could not inspect/drop legacy property indexes:", error.message);
  }

  try {
    const indexes = await Source.collection.indexes();
    const legacyOwnerSourceIndex = indexes.find((index) => index.name === "ownerUserId_1_sourceName_1");
    if (legacyOwnerSourceIndex) {
      await Source.collection.dropIndex("ownerUserId_1_sourceName_1");
      console.log("Dropped legacy index: sources.ownerUserId_1_sourceName_1");
    }
  } catch (error) {
    console.warn("Could not inspect/drop legacy source indexes:", error.message);
  }
};
