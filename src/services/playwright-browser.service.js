import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { env } from "../config/env.js";

const CHROME_CANDIDATES = [
  env.playwrightExecutablePath,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
].filter(Boolean);

class PlaywrightBrowserService {
  constructor() {
    this.runtimes = new Map();
    this.stopRequests = new Set();
  }

  resolveExecutablePath() {
    return CHROME_CANDIDATES.find((candidate) => existsSync(candidate)) || null;
  }

  async launch(sessionId) {
    const executablePath = this.resolveExecutablePath();
    const browser = await chromium.launch({
      executablePath: executablePath || undefined,
      headless: env.playwrightHeadless,
      slowMo: env.playwrightSlowMo,
      args: ["--disable-blink-features=AutomationControlled"]
    });
    const context = await browser.newContext({
      viewport: { width: 1100, height: 750 }
    });
    const page = await context.newPage();

    const runtime = {
      sessionId,
      browser,
      context,
      page,
      stopRequested: this.stopRequests.has(sessionId)
    };

    this.runtimes.set(sessionId, runtime);
    return runtime;
  }

  get(sessionId) {
    return this.runtimes.get(sessionId) || null;
  }

  assertActive(sessionId) {
    const runtime = this.get(sessionId);
    if (runtime?.stopRequested || this.stopRequests.has(sessionId)) {
      const error = new Error("Scraper session stopped by user.");
      error.code = "SESSION_STOPPED";
      throw error;
    }
  }

  async stop(sessionId) {
    const runtime = this.get(sessionId);
    this.stopRequests.add(sessionId);
    if (!runtime) {
      return;
    }

    runtime.stopRequested = true;
    await this.cleanup(sessionId);
  }

  async cleanup(sessionId) {
    const runtime = this.get(sessionId);
    if (!runtime) {
      this.stopRequests.delete(sessionId);
      return;
    }

    this.runtimes.delete(sessionId);
    this.stopRequests.delete(sessionId);

    await Promise.allSettled([
      runtime.page?.close(),
      runtime.context?.close(),
      runtime.browser?.close()
    ]);
  }
}

export const playwrightBrowserService = new PlaywrightBrowserService();
