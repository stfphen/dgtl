// One place the page asks about a stored sample, whichever generator made
// it: version 1 recipes (recipe.js, plan.js) and Forge 2's (forge.js,
// plan2.js) keep their own adjust, label and summary functions.

import { RECIPE_V2, ROLE_LABELS, applyAdjust, describeLayer, generatedControls, recipeSummary } from "./recipe.js";
import { TECHNIQUE_LABELS, applyAdjust2, describeLayer2, generatedControls2, recipeSummary2 } from "./forge.js";

export const isForge2 = (recipe) => recipe?.v === RECIPE_V2;
export const adjustRecipe = (recipe, adjust) => (isForge2(recipe) ? applyAdjust2(recipe, adjust) : applyAdjust(recipe, adjust));
export const controlsOf = (recipe) => (isForge2(recipe) ? generatedControls2(recipe) : generatedControls(recipe));
export const summaryOf = (recipe) => (isForge2(recipe) ? recipeSummary2(recipe) : recipeSummary(recipe));
export const layerDetails = (recipe, layer) => (isForge2(recipe) ? describeLayer2(layer) : describeLayer(layer));
export const layerLabel = (layer) => TECHNIQUE_LABELS[layer.technique] || ROLE_LABELS[layer.role] || "Layer";
/** A duration for labels: v1 samples are whole seconds, Forge 2's follow the bars. */
export const durationLabel = (recipe) => (isForge2(recipe) ? `${recipe.duration.toFixed(1)} s` : `${recipe.duration} s`);
