import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env.js";
import adminRoutes from "./modules/admin/admin.routes.js";
import authRoutes from "./modules/auth/auth.routes.js";
import propertiesRoutes from "./modules/properties/properties.routes.js";
import reportsRoutes from "./modules/reports/reports.routes.js";
import scraperRoutes from "./modules/scraper/scraper.routes.js";
import sourcesRoutes from "./modules/sources/sources.routes.js";
import workspaceRoutes from "./modules/workspace/workspace.routes.js";
import { requireAuth } from "./middlewares/authMiddleware.js";
import { errorMiddleware } from "./middlewares/errorMiddleware.js";

const app = express();

app.use(
  cors({
    origin: env.frontendUrl,
    credentials: true
  })
);
app.use(helmet());
app.use(express.json());
app.use(morgan("dev"));

app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    service: env.appName,
    timestamp: new Date().toISOString()
  });
});

app.use("/api/auth", authRoutes);
app.use("/api/admin", requireAuth, adminRoutes);
app.use("/api/workspace", requireAuth, workspaceRoutes);
app.use("/api/scraper", requireAuth, scraperRoutes);
app.use("/api/sources", requireAuth, sourcesRoutes);
app.use("/api/properties", requireAuth, propertiesRoutes);
app.use("/api/reports", requireAuth, reportsRoutes);

app.use(errorMiddleware);

export default app;
