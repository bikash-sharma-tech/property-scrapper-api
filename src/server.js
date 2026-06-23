import app from "./app.js";
import { connectDb } from "./config/db.js";
import { env } from "./config/env.js";
import { seedDatabase } from "./data/seed.js";

const start = async () => {
  await connectDb();
  await seedDatabase();
  app.listen(env.port, () => {
    console.log(`Backend listening on http://localhost:${env.port}`);
  });
};

start().catch((error) => {
  console.error("Failed to start backend:", error.message);
  process.exit(1);
});
