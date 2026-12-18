/**
 * Pure nutritional calculation utilities validated for long-term fat loss (-20 kg) and maintenance.
 */

function toFiniteNumber(val, fallback = 0) {
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

/**
 * Normalizes height input to centimeters.
 * If height is entered in meters (e.g. 1.74 or "1,74", i.e. 0 < h <= 3), converts to cm (174).
 */
export function normalizeHeightCm(rawHeight) {
  if (rawHeight === '' || rawHeight === null || rawHeight === undefined) return 0;
  const normalized =
    typeof rawHeight === 'string' ? rawHeight.trim().replace(',', '.') : rawHeight;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (num <= 3) return Math.round(num * 100);
  return num;
}

/**
 * Calculates Basal Metabolic Rate (BMR) using Katch-McArdle (when body fat % is valid)
 * or Mifflin-St Jeor (recommended for overweight/general populations).
 */
export function calculateBMR({ weight, height, age, gender = 'male', bodyFatPercent }) {
  const w = toFiniteNumber(weight, 0);
  const h = normalizeHeightCm(height);
  const a = toFiniteNumber(age, 0);
  const bf = bodyFatPercent === '' || bodyFatPercent === null || bodyFatPercent === undefined
    ? NaN
    : Number(bodyFatPercent);

  if (w <= 0) {
    throw new Error('Peso deve ser maior que zero.');
  }

  if (Number.isFinite(bf) && bf >= 3 && bf <= 60) {
    const leanMass = w * (1 - bf / 100);
    const bmr = Math.round(370 + 21.6 * leanMass);
    return {
      bmr,
      formula: 'katch-mcardle',
      leanMass: Number(leanMass.toFixed(1)),
    };
  }

  if (h <= 0 || a <= 0) {
    throw new Error('Peso, altura e idade devem ser maiores que zero.');
  }

  const base = 10 * w + 6.25 * h - 5 * a;
  const offset = gender === 'female' ? -161 : 5;
  return {
    bmr: Math.round(base + offset),
    formula: 'mifflin-st-jeor',
    leanMass: null,
  };
}

/**
 * Calculates TDEE and final daily calorie target using percentage deficit and clinical safety floors.
 */
export function calculateCalorieTarget({
  bmr,
  activityLevel = 1.2,
  goalType = 'maintain',
  deficitPercent = 20,
  gender = 'male',
  dietBreakActive = false,
}) {
  const cleanBmr = Math.max(0, toFiniteNumber(bmr, 0));
  const activity = Math.max(1.0, toFiniteNumber(activityLevel, 1.2));
  const tdee = Math.round(cleanBmr * activity);
  const minSafeCalories = gender === 'female' ? 1200 : 1500;

  let targetCalories = tdee;
  let clampedToSafetyFloor = false;

  if (dietBreakActive || goalType === 'maintain') {
    targetCalories = tdee;
  } else if (goalType === 'cut') {
    const parsedPct = Number(deficitPercent);
    const pct = Math.min(35, Math.max(5, Number.isFinite(parsedPct) ? parsedPct : 20));
    const rawTarget = Math.round(tdee * (1 - pct / 100));
    clampedToSafetyFloor = rawTarget < minSafeCalories;
    targetCalories = clampedToSafetyFloor ? minSafeCalories : rawTarget;
  } else if (goalType === 'bulk') {
    targetCalories = tdee + 300;
  }

  return {
    bmr: Math.round(cleanBmr),
    tdee,
    targetCalories,
    dailyDelta: targetCalories - tdee,
    minSafeCalories,
    clampedToSafetyFloor,
  };
}

/**
 * Calculates macro, fiber, and water targets.
 * Uses targetWeight / adjusted ideal weight / lean mass when losing substantial weight
 * to prevent inflated protein & fat targets from zeroing out carbohydrates.
 */
export function calculateMacros({
  weight,
  targetWeight,
  height,
  targetCalories,
  proteinMult = 2.0,
  fatPercent = 25,
  gender = 'male',
  bodyFatPercent,
}) {
  const w = Math.max(0, toFiniteNumber(weight, 0));
  const tw = toFiniteNumber(targetWeight, 0);
  const h = normalizeHeightCm(height);
  const cals = Math.max(0, toFiniteNumber(targetCalories, 0));
  const pMult = Math.max(0.8, toFiniteNumber(proteinMult, 2.0));
  const fPct = Math.min(50, Math.max(15, toFiniteNumber(fatPercent, 25)));
  const bf = bodyFatPercent === '' || bodyFatPercent === null || bodyFatPercent === undefined
    ? NaN
    : Number(bodyFatPercent);

  let referenceWeight = w;

  if (Number.isFinite(bf) && bf >= 3 && bf <= 60 && w > 0) {
    const leanMass = w * (1 - bf / 100);
    referenceWeight = Math.min(w, leanMass / 0.85);
  } else if (tw > 0 && tw < w) {
    referenceWeight = Math.max(40, tw);
  } else if (h > 0 && w > 0) {
    const bmi = w / ((h / 100) ** 2);
    if (bmi >= 30) {
      const ideal = Math.max(45, (h - 100) * (gender === 'female' ? 0.9 : 1.0));
      referenceWeight = ideal + 0.25 * (w - ideal);
    }
  }

  const protein = Math.round(referenceWeight * pMult);
  const minFatGrams = Math.max(
    gender === 'female' ? 45 : 50,
    Math.round(referenceWeight * 0.6)
  );
  const fat = Math.max(minFatGrams, Math.round((cals * (fPct / 100)) / 9));
  const remainingCals = Math.max(0, cals - protein * 4 - fat * 9);
  const carbs = Math.round(remainingCals / 4);
  const fiber = Math.max(25, Math.round((cals / 1000) * 14));
  const waterMl = Math.min(5000, Math.max(1800, Math.round(w * 35)));
  const computedCalories = protein * 4 + carbs * 4 + fat * 9;

  return {
    calories: Math.round(cals),
    computedCalories,
    protein,
    carbs,
    fat,
    fiber,
    waterMl,
    referenceWeight: Number(referenceWeight.toFixed(1)),
    usedAdjustedWeight: referenceWeight < w - 0.05,
  };
}

/**
 * Recomputes calories using Atwater factors (4 kcal/g protein & carbs, 9 kcal/g fat).
 */
export function recalculateCaloriesFromMacros({ protein = 0, carbs = 0, fat = 0 } = {}) {
  const p = Math.max(0, toFiniteNumber(protein, 0));
  const c = Math.max(0, toFiniteNumber(carbs, 0));
  const f = Math.max(0, toFiniteNumber(fat, 0));
  return Math.round(p * 4 + c * 4 + f * 9);
}

/**
 * Checks whether stated calories align with 4*P + 4*C + 9*G within 25% tolerance.
 */
export function validateMacroCalorieConsistency(macros = {}) {
  const protein = Math.max(0, toFiniteNumber(macros.protein, 0));
  const carbs = Math.max(0, toFiniteNumber(macros.carbs, 0));
  const fat = Math.max(0, toFiniteNumber(macros.fat, 0));
  const calories = Math.max(0, toFiniteNumber(macros.calories, 0));
  const expectedCalories = recalculateCaloriesFromMacros({ protein, carbs, fat });
  const diff = Math.abs(calories - expectedCalories);
  const base = Math.max(expectedCalories, calories, 1);
  const diffPercent = Math.round((diff / base) * 100);
  const isConsistent = expectedCalories === 0 || diffPercent <= 25;

  return {
    expectedCalories,
    diff,
    diffPercent,
    isConsistent,
  };
}

/**
 * Sanitizes meal nutrition numbers and corrects missing or wildly inconsistent calorie estimates.
 */
export function normalizeMealMacros(macros = {}) {
  const protein = Math.max(0, Math.round(toFiniteNumber(macros.protein, 0)));
  const carbs = Math.max(0, Math.round(toFiniteNumber(macros.carbs, 0)));
  const fat = Math.max(0, Math.round(toFiniteNumber(macros.fat, 0)));
  const fiber = Math.max(0, Math.round(toFiniteNumber(macros.fiber, 0)));
  const rawCalories = Math.max(0, Math.round(toFiniteNumber(macros.calories, 0)));

  const consistency = validateMacroCalorieConsistency({
    calories: rawCalories,
    protein,
    carbs,
    fat,
  });

  const hasMacros = protein + carbs + fat > 0;
  const calories =
    rawCalories === 0 && hasMacros
      ? consistency.expectedCalories
      : !consistency.isConsistent && hasMacros
        ? consistency.expectedCalories
        : rawCalories;

  return {
    calories,
    protein,
    carbs,
    fat,
    fiber,
    calorieWarning: !consistency.isConsistent && rawCalories > 0,
  };
}

/**
 * Deterministically sums calories, protein, carbs, fat, and fiber across meal entries.
 */
export function sumMealTotals(entries = []) {
  const list = Array.isArray(entries) ? entries : [];
  return list.reduce(
    (acc, entry) => {
      const m = entry?.macros || entry || {};
      acc.calories += Math.max(0, Math.round(toFiniteNumber(m.calories, 0)));
      acc.protein += Math.max(0, Math.round(toFiniteNumber(m.protein, 0)));
      acc.carbs += Math.max(0, Math.round(toFiniteNumber(m.carbs, 0)));
      acc.fat += Math.max(0, Math.round(toFiniteNumber(m.fat, 0)));
      acc.fiber += Math.max(0, Math.round(toFiniteNumber(m.fiber, 0)));
      return acc;
    },
    { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
  );
}
