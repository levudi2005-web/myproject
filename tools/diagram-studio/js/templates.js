import { blankTemplate, pick } from "./templates-core.js";
import { partOne } from "./templates-part1.js";
import { partTwo } from "./templates-part2.js";
import { partThree } from "./templates-part3.js";
import { partFour } from "./templates-part4.js";

export function getTemplates(lang = "vi") {
  return [blankTemplate(), ...partOne(lang), ...partTwo(lang), ...partThree(lang), ...partFour(lang)];
}

export function findTemplate(id, lang = "vi") {
  return getTemplates(lang).find((template) => template.id === id) || null;
}

export function buildTemplate(id, lang = "vi") {
  const template = findTemplate(id, lang);
  if (!template) return null;
  const model = template.build();
  model.meta = {
    ...model.meta,
    name: pick(template.name, lang),
    category: template.category || model.meta.category || "general"
  };
  return model;
}

export const TEMPLATE_IDS = [
  "blank",
  "flowchart",
  "decisionTree",
  "mindmap",
  "orgchart",
  "network",
  "usecase",
  "classDiagram",
  "bpmn",
  "cloud",
  "roadmap",
  "swot",
  "sequence",
  "fishbone",
  "journey",
  "pyramid"
];
