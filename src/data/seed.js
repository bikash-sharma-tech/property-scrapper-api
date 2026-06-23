import bcrypt from "bcryptjs";
import { City as CountryCity, State as CountryState } from "country-state-city";
import dayjs from "dayjs";
import { env } from "../config/env.js";
import { City } from "../models/City.js";
import { Feature } from "../models/Feature.js";
import { Module } from "../models/Module.js";
import { Plan } from "../models/Plan.js";
import { PropertyCategory } from "../models/PropertyCategory.js";
import { PropertyType } from "../models/PropertyType.js";
import { State } from "../models/State.js";
import { User } from "../models/User.js";

const defaultPropertyTypes = [
  "Flat / Apartment",
  "Independent House",
  "Villa",
  "Plot / Land",
  "Commercial Office",
  "Commercial Shop",
  "Warehouse",
  "PG / Hostel",
  "Farm House",
  "Agricultural Land",
  "Industrial Property"
];

const defaultPropertyCategories = [
  "Residential",
  "Commercial",
  "Industrial",
  "Agricultural",
  "Rental",
  "Sale",
  "Lease",
  "PG / Hostel"
];

const defaultModules = [
  { moduleName: "Dashboard", moduleCode: "DASHBOARD" },
  { moduleName: "Master Settings", moduleCode: "MASTER_SETTINGS" },
  { moduleName: "Source Management", moduleCode: "SOURCE_MANAGEMENT" },
  { moduleName: "Run Scrapper", moduleCode: "RUN_SCRAPPER" },
  { moduleName: "Scrapper Jobs", moduleCode: "SCRAPPER_JOBS" },
  { moduleName: "Property Reports", moduleCode: "PROPERTY_REPORTS" },
  { moduleName: "Export", moduleCode: "EXPORT" },
  { moduleName: "User Management", moduleCode: "USER_MANAGEMENT" }
];

const defaultFeatures = [
  { featureName: "View", featureCode: "VIEW" },
  { featureName: "Create", featureCode: "CREATE" },
  { featureName: "Edit", featureCode: "EDIT" },
  { featureName: "Delete", featureCode: "DELETE" },
  { featureName: "Export", featureCode: "EXPORT" },
  { featureName: "Run", featureCode: "RUN" },
  { featureName: "Approve", featureCode: "APPROVE" }
];

const defaultPlans = [
  {
    planName: "Starter",
    planCode: "STARTER",
    price: 4999,
    validityDays: 30,
    maxSubUsers: 3,
    dailyJobLimit: 5,
    monthlyJobLimit: 80,
    monthlyRecordLimit: 5000,
    csvExportAllowed: true,
    aiNormalizationAllowed: false,
    maxSourceWebsites: 5,
    status: "active"
  },
  {
    planName: "Business",
    planCode: "BUSINESS",
    price: 14999,
    validityDays: 30,
    maxSubUsers: 10,
    dailyJobLimit: 20,
    monthlyJobLimit: 300,
    monthlyRecordLimit: 25000,
    csvExportAllowed: true,
    aiNormalizationAllowed: true,
    maxSourceWebsites: 15,
    status: "active"
  },
  {
    planName: "Enterprise",
    planCode: "ENTERPRISE",
    price: 39999,
    validityDays: 30,
    maxSubUsers: 50,
    dailyJobLimit: 100,
    monthlyJobLimit: 2000,
    monthlyRecordLimit: 150000,
    csvExportAllowed: true,
    aiNormalizationAllowed: true,
    maxSourceWebsites: 100,
    status: "active"
  }
];

export const seedDatabase = async () => {
  const existingSuperAdmin = await User.findOne({ role: "super_admin" });
  const now = dayjs();

  if (!existingSuperAdmin) {
    await User.create({
      name: env.superAdminName,
      email: env.superAdminEmail,
      mobile: env.superAdminMobile,
      passwordHash: await bcrypt.hash(env.superAdminPassword, 10),
      role: "super_admin",
      status: "active",
      createdBy: null
    });
  }

  for (const plan of defaultPlans) {
    await Plan.updateOne({ planCode: plan.planCode }, { $set: plan }, { upsert: true });
  }

  for (const entry of defaultModules) {
    await Module.updateOne({ moduleCode: entry.moduleCode }, { $set: entry }, { upsert: true });
  }

  for (const entry of defaultFeatures) {
    await Feature.updateOne({ featureCode: entry.featureCode }, { $set: entry }, { upsert: true });
  }

  for (const entry of defaultPropertyTypes) {
    await PropertyType.updateOne(
      { organizationId: null, propertyTypeName: entry },
      {
        $set: {
          organizationId: null,
          propertyTypeName: entry,
          isDefault: true,
          status: "active"
        }
      },
      { upsert: true }
    );
  }

  for (const entry of defaultPropertyCategories) {
    await PropertyCategory.updateOne(
      { organizationId: null, categoryName: entry },
      {
        $set: {
          organizationId: null,
          categoryName: entry,
          isDefault: true,
          status: "active"
        }
      },
      { upsert: true }
    );
  }

  const existingStates = await State.countDocuments();
  if (!existingStates) {
    const indiaStates = CountryState.getStatesOfCountry("IN");
    const insertedStates = await State.insertMany(
      indiaStates.map((entry) => ({
        stateName: entry.name,
        stateCode: entry.isoCode,
        country: "India",
        status: "active"
      }))
    );

    const stateMap = new Map(insertedStates.map((entry) => [entry.stateCode, entry._id]));
    const cityDocs = [];

    for (const state of indiaStates) {
      const cities = CountryCity.getCitiesOfState("IN", state.isoCode);
      cities.forEach((city, index) => {
        cityDocs.push({
          stateId: stateMap.get(state.isoCode),
          cityName: city.name,
          cityCode: `${state.isoCode}-${index + 1}`,
          status: "active"
        });
      });
    }

    if (cityDocs.length) {
      await City.insertMany(cityDocs);
    }
  }
};
