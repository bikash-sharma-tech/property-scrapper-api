import mongoose from "mongoose";
import { connectDb } from "../config/db.js";
import { Property } from "../models/Property.js";

const run = async () => {
  await connectDb();

  const result = await Property.deleteMany({
    $or: [
      { description: /Synthetic normalized listing/i },
      { "rawData.source": { $exists: true }, "rawData.extractedAt": { $exists: false } },
      { sourceUrl: /\/listing\/[a-f0-9]{24}\//i },
      { title: /contact support|help center/i },
      { sourceUrl: /support|help|faq|freshdesk|urldefense/i },
      { rawText: /skip to main content|knowledge base|submit a ticket|reference id/i }
    ]
  });

  console.log(`Removed ${result.deletedCount} synthetic property records.`);
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error("Failed to purge synthetic properties:", error.message);
  await mongoose.disconnect();
  process.exit(1);
});
