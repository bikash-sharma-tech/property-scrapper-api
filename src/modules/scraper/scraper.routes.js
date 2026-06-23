import express from "express";
import { requireModuleAction } from "../../middlewares/permissionMiddleware.js";
import {
  getAllowedSources,
  getMasters,
  getSession,
  getSessionProgress,
  restartSession,
  listSessions,
  startSession,
  stopSession
} from "./scraper.controller.js";

const router = express.Router();

router.get("/masters", requireModuleAction("RUN_SCRAPPER", "view"), getMasters);
router.get("/sources", requireModuleAction("RUN_SCRAPPER", "view"), getAllowedSources);

router.post("/start", requireModuleAction("RUN_SCRAPPER", "run"), startSession);
router.get("/sessions/:id/progress", requireModuleAction("SCRAPPER_JOBS", "view"), getSessionProgress);
router.post("/sessions/:id/stop", requireModuleAction("SCRAPPER_JOBS", "edit"), stopSession);
router.post("/sessions/:id/restart", requireModuleAction("SCRAPPER_JOBS", "run"), restartSession);

router.post("/jobs", requireModuleAction("RUN_SCRAPPER", "run"), startSession);
router.get("/jobs", requireModuleAction("SCRAPPER_JOBS", "view"), listSessions);
router.get("/jobs/:id", requireModuleAction("SCRAPPER_JOBS", "view"), getSession);
router.patch("/jobs/:id/stop", requireModuleAction("SCRAPPER_JOBS", "edit"), stopSession);
router.post("/jobs/:id/restart", requireModuleAction("SCRAPPER_JOBS", "run"), restartSession);

export default router;
