import { City } from "../models/City.js";
import { Feature } from "../models/Feature.js";
import { Module } from "../models/Module.js";
import { PropertyCategory } from "../models/PropertyCategory.js";
import { PropertyType } from "../models/PropertyType.js";
import { State } from "../models/State.js";

const sortByName = (key) => (a, b) => `${a[key]}`.localeCompare(`${b[key]}`);

export const getMastersPayload = async ({ organizationId = null } = {}) => {
  const [states, cities, propertyTypes, propertyCategories, modules, features] = await Promise.all([
    State.find({ status: "active" }).sort({ stateName: 1 }).lean(),
    City.find({ status: "active" }).sort({ cityName: 1 }).lean(),
    PropertyType.find({
      status: "active",
      $or: [{ isDefault: true }, { organizationId }]
    }).lean(),
    PropertyCategory.find({
      status: "active",
      $or: [{ isDefault: true }, { organizationId }]
    }).lean(),
    Module.find({ status: "active" }).sort({ moduleName: 1 }).lean(),
    Feature.find({ status: "active" }).sort({ featureName: 1 }).lean()
  ]);

  return {
    states,
    cities,
    propertyTypes: propertyTypes.sort(sortByName("propertyTypeName")),
    propertyCategories: propertyCategories.sort(sortByName("categoryName")),
    modules,
    features
  };
};
