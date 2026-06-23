import OpenAI from "openai";
import { env } from "../config/env.js";

const client = env.openaiApiKey ? new OpenAI({ apiKey: env.openaiApiKey }) : null;

const stripCodeFence = (content = "") => content.replace(/```json|```/gi, "").trim();

const parseJsonBlock = (content = "") => {
  const cleaned = stripCodeFence(content);
  const objectMatch = cleaned.match(/\{[\s\S]*\}/);
  const arrayMatch = cleaned.match(/\[[\s\S]*\]/);
  const payload = objectMatch?.[0] || arrayMatch?.[0];

  if (!payload) {
    return null;
  }

  try {
    return JSON.parse(payload);
  } catch {
    return null;
  }
};

export const enhancePropertyRecord = async (record) => {
  if (!client) {
    return null;
  }

  try {
    const response = await client.responses.create({
      model: env.openaiModel,
      input: [
        {
          role: "system",
          content:
            "You improve scraped Indian property listing data. Return strict JSON with keys summary, tags, confidenceScore."
        },
        {
          role: "user",
          content: JSON.stringify({
            title: record.title,
            description: record.description,
            locality: record.locality,
            address: record.address,
            priceText: record.priceText,
            propertyType: record.normalizedData?.propertyType,
            category: record.normalizedData?.category
          })
        }
      ]
    });

    const text = response.output_text || "";
    const parsed = parseJsonBlock(text);
    if (!parsed) {
      return null;
    }

    return {
      aiSummary: parsed.summary || "",
      aiTags: Array.isArray(parsed.tags) ? parsed.tags.filter(Boolean).slice(0, 8) : [],
      aiScore: Number(parsed.confidenceScore) || record.aiScore || 0
    };
  } catch {
    return null;
  }
};

export const generateScrapeImprovementSuggestions = async (payload) => {
  if (!client) {
    return [];
  }

  try {
    const response = await client.responses.create({
      model: env.openaiModel,
      input: [
        {
          role: "system",
          content:
            "You are a property scraping advisor. Return strict JSON with a suggestions array of short practical improvements for better scraping quality."
        },
        {
          role: "user",
          content: JSON.stringify(payload)
        }
      ]
    });

    const parsed = parseJsonBlock(response.output_text || "");
    return Array.isArray(parsed?.suggestions) ? parsed.suggestions.filter(Boolean).slice(0, 4) : [];
  } catch {
    return [];
  }
};

export const generateSourceSearchUrls = async (payload) => {
  if (!client) {
    return [];
  }

  try {
    const response = await client.responses.create({
      model: env.openaiModel,
      input: [
        {
          role: "system",
          content:
            "You generate likely public property search-result URLs for Indian listing websites. Return strict JSON with a urls array only. Use direct result pages, avoid login pages, avoid placeholders, and prefer city/property filtered listing pages."
        },
        {
          role: "user",
          content: JSON.stringify(payload)
        }
      ]
    });

    const parsed = parseJsonBlock(response.output_text || "");
    return Array.isArray(parsed?.urls)
      ? parsed.urls.filter((entry) => typeof entry === "string" && /^https?:\/\//i.test(entry)).slice(0, 12)
      : [];
  } catch {
    return [];
  }
};

export const generateFetchRecoveryPlan = async (payload) => {
  if (!client) {
    return null;
  }

  try {
    const response = await client.responses.create({
      model: env.openaiModel,
      input: [
        {
          role: "system",
          content:
            "You repair failed Indian property scraping routes. Return strict JSON with keys urls, guidance, suspectedIssue. urls must contain only public search-result or listing collection URLs for the same domain. Avoid homepages, login pages, placeholders, or generic category pages without city context."
        },
        {
          role: "user",
          content: JSON.stringify(payload)
        }
      ]
    });

    const parsed = parseJsonBlock(response.output_text || "");
    if (!parsed || typeof parsed !== "object") {
      return null;
    }

    return {
      suspectedIssue: parsed.suspectedIssue || "",
      guidance: Array.isArray(parsed.guidance) ? parsed.guidance.filter(Boolean).slice(0, 4) : [],
      urls: Array.isArray(parsed.urls)
        ? parsed.urls.filter((entry) => typeof entry === "string" && /^https?:\/\//i.test(entry)).slice(0, 8)
        : []
    };
  } catch {
    return null;
  }
};
