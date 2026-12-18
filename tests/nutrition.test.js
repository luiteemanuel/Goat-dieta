import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBMR,
  calculateCalorieTarget,
  calculateMacros,
  normalizeHeightCm,
  recalculateCaloriesFromMacros,
  validateMacroCalorieConsistency,
  normalizeMealMacros,
  sumMealTotals,
} from '../src/utils/nutrition.js';

describe('calculateBMR', () => {
  it('computes exact Mifflin-St Jeor values for male and female', () => {
    const male = calculateBMR({
      weight: 80,
      height: 180,
      age: 30,
      gender: 'male',
    });
    assert.deepEqual(male, {
      bmr: 1780, // 10*80 + 6.25*180 - 5*30 + 5 = 1780
      formula: 'mifflin-st-jeor',
      leanMass: null,
    });

    const female = calculateBMR({
      weight: 65,
      height: 165,
      age: 28,
      gender: 'female',
    });
    assert.deepEqual(female, {
      bmr: 1380, // round(10*65 + 6.25*165 - 5*28 - 161) = round(1380.25) = 1380
      formula: 'mifflin-st-jeor',
      leanMass: null,
    });
  });

  it('uses Katch-McArdle when valid bodyFatPercent (3..60) is provided', () => {
    const res = calculateBMR({
      weight: 80,
      height: 180,
      age: 30,
      gender: 'male',
      bodyFatPercent: 15,
    });
    assert.deepEqual(res, {
      bmr: 1839, // round(370 + 21.6 * (80 * 0.85)) = round(1838.8) = 1839
      formula: 'katch-mcardle',
      leanMass: 68,
    });
  });

  it('falls back to Mifflin-St Jeor when bodyFatPercent is outside 3..60', () => {
    const res = calculateBMR({
      weight: 80,
      height: 180,
      age: 30,
      gender: 'male',
      bodyFatPercent: 2,
    });
    assert.equal(res.formula, 'mifflin-st-jeor');
    assert.equal(res.bmr, 1780);
    assert.equal(res.leanMass, null);
  });

  it('throws expected errors on invalid or non-positive inputs', () => {
    assert.throws(
      () => calculateBMR({ weight: 0, height: 175, age: 30 }),
      /Peso deve ser maior que zero/
    );
    assert.throws(
      () => calculateBMR({ weight: -10, height: 175, age: 30 }),
      /Peso deve ser maior que zero/
    );
    assert.throws(
      () => calculateBMR({ weight: 'abc', height: 175, age: 30 }),
      /Peso deve ser maior que zero/
    );
    assert.throws(
      () => calculateBMR({ weight: 80, height: 0, age: 30 }),
      /Peso, altura e idade devem ser maiores que zero/
    );
    assert.throws(
      () => calculateBMR({ weight: 80, height: 180, age: -5 }),
      /Peso, altura e idade devem ser maiores que zero/
    );
  });
});

describe('calculateCalorieTarget', () => {
  it('applies percentage deficits (15%, 20%, 25%) without clamping when above floor', () => {
    const d15 = calculateCalorieTarget({
      bmr: 2000,
      activityLevel: 1.25, // TDEE = 2500
      goalType: 'cut',
      deficitPercent: 15,
      gender: 'male',
    });
    assert.equal(d15.tdee, 2500);
    assert.equal(d15.targetCalories, 2125);
    assert.equal(d15.dailyDelta, -375);
    assert.equal(d15.clampedToSafetyFloor, false);

    const d20 = calculateCalorieTarget({
      bmr: 2000,
      activityLevel: 1.25,
      goalType: 'cut',
      deficitPercent: 20,
      gender: 'male',
    });
    assert.equal(d20.targetCalories, 2000);
    assert.equal(d20.clampedToSafetyFloor, false);

    const d25 = calculateCalorieTarget({
      bmr: 2000,
      activityLevel: 1.25,
      goalType: 'cut',
      deficitPercent: 25,
      gender: 'male',
    });
    assert.equal(d25.targetCalories, 1875);
    assert.equal(d25.clampedToSafetyFloor, false);
  });

  it('clamps female and male cuts to clinical safety floors (1200 / 1500 kcal)', () => {
    const femaleClamped = calculateCalorieTarget({
      bmr: 1250,
      activityLevel: 1.2, // TDEE = 1500
      goalType: 'cut',
      deficitPercent: 25, // raw = 1125 -> clamped to 1200
      gender: 'female',
    });
    assert.equal(femaleClamped.tdee, 1500);
    assert.equal(femaleClamped.targetCalories, 1200);
    assert.equal(femaleClamped.minSafeCalories, 1200);
    assert.equal(femaleClamped.clampedToSafetyFloor, true);

    const maleClamped = calculateCalorieTarget({
      bmr: 1500,
      activityLevel: 1.2, // TDEE = 1800
      goalType: 'cut',
      deficitPercent: 25, // raw = 1350 -> clamped to 1500
      gender: 'male',
    });
    assert.equal(maleClamped.tdee, 1800);
    assert.equal(maleClamped.targetCalories, 1500);
    assert.equal(maleClamped.minSafeCalories, 1500);
    assert.equal(maleClamped.clampedToSafetyFloor, true);
  });

  it('overrides cut back to TDEE maintenance when dietBreakActive is true', () => {
    const res = calculateCalorieTarget({
      bmr: 1800,
      activityLevel: 1.4, // TDEE = 2520
      goalType: 'cut',
      deficitPercent: 25,
      gender: 'male',
      dietBreakActive: true,
    });
    assert.equal(res.tdee, 2520);
    assert.equal(res.targetCalories, 2520);
    assert.equal(res.dailyDelta, 0);
    assert.equal(res.clampedToSafetyFloor, false);
  });
});

describe('calculateMacros', () => {
  it('uses target weight in overweight -20 kg cut (110 kg -> 90 kg, 2000 kcal) keeping carbs healthy', () => {
    const macros = calculateMacros({
      weight: 110,
      targetWeight: 90,
      height: 180,
      targetCalories: 2000,
      proteinMult: 2.0,
      fatPercent: 25,
      gender: 'male',
    });

    assert.equal(macros.referenceWeight, 90);
    assert.equal(macros.usedAdjustedWeight, true);
    assert.equal(macros.protein, 180); // 90 * 2.0 (not 220g from 110 kg)
    assert.equal(macros.fat, 56); // max(54, round((2000*0.25)/9)) = 56
    assert.equal(macros.carbs, 194); // round((2000 - 180*4 - 56*9) / 4) = 194
    assert.ok(macros.carbs > 100);
    assert.ok(macros.fiber >= 25);
    assert.equal(macros.fiber, 28);
    assert.equal(macros.waterMl, 3850); // 110 * 35
  });

  it('uses adjusted ideal weight fallback when BMI >= 30 and targetWeight is omitted', () => {
    const macros = calculateMacros({
      weight: 110,
      height: 170, // BMI = 38.06 >= 30; ideal = 70; adjusted = 70 + 0.25*(110-70) = 80
      targetCalories: 2000,
      proteinMult: 2.0,
      fatPercent: 25,
      gender: 'male',
    });

    assert.equal(macros.usedAdjustedWeight, true);
    assert.equal(macros.referenceWeight, 80);
    assert.equal(macros.protein, 160);
    assert.ok(macros.carbs > 100);
  });
});

describe('Macro helpers and meal totals', () => {
  it('recalculateCaloriesFromMacros uses Atwater factors (4/4/9)', () => {
    assert.equal(recalculateCaloriesFromMacros({ protein: 30, carbs: 50, fat: 10 }), 410);
    assert.equal(recalculateCaloriesFromMacros({ protein: 0, carbs: 0, fat: 0 }), 0);
  });

  it('validateMacroCalorieConsistency checks 25% tolerance accurately', () => {
    const ok = validateMacroCalorieConsistency({
      calories: 430,
      protein: 30,
      carbs: 50,
      fat: 10, // expected 410 -> diff 20 / 430 = 5%
    });
    assert.equal(ok.expectedCalories, 410);
    assert.equal(ok.isConsistent, true);

    const bad = validateMacroCalorieConsistency({
      calories: 900,
      protein: 30,
      carbs: 50,
      fat: 10, // expected 410 -> diff 490 / 900 = 54%
    });
    assert.equal(bad.expectedCalories, 410);
    assert.equal(bad.isConsistent, false);
  });

  it('normalizeMealMacros fills missing calories, corrects inconsistent calories, and preserves fiber', () => {
    const filled = normalizeMealMacros({
      calories: 0,
      protein: 30,
      carbs: 40,
      fat: 10,
      fiber: 7.6,
    });
    assert.deepEqual(filled, {
      calories: 370,
      protein: 30,
      carbs: 40,
      fat: 10,
      fiber: 8,
      calorieWarning: false,
    });

    const corrected = normalizeMealMacros({
      calories: 1000,
      protein: 30,
      carbs: 40,
      fat: 10,
      fiber: 5,
    });
    assert.deepEqual(corrected, {
      calories: 370,
      protein: 30,
      carbs: 40,
      fat: 10,
      fiber: 5,
      calorieWarning: true,
    });

    const valid = normalizeMealMacros({
      calories: 380,
      protein: 30,
      carbs: 40,
      fat: 10,
      fiber: 4,
    });
    assert.equal(valid.calories, 380);
    assert.equal(valid.calorieWarning, false);
  });

  it('sumMealTotals deterministically sums calories, protein, carbs, fat, and fiber', () => {
    const totals = sumMealTotals([
      { macros: { calories: 400, protein: 35, carbs: 40, fat: 11, fiber: 6 } },
      { calories: 550, protein: 45, carbs: 55, fat: 16, fiber: 9 },
      { macros: { calories: 250, protein: 20, carbs: 25, fat: 8, fiber: 4 } },
    ]);

    assert.deepEqual(totals, {
      calories: 1200,
      protein: 100,
      carbs: 120,
      fat: 35,
      fiber: 19,
    });

    assert.deepEqual(sumMealTotals([]), {
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      fiber: 0,
    });
  });
});

describe('normalizeHeightCm & meters-input regression', () => {
  it('converts meter values (<= 3) to centimeters and keeps cm values unchanged', () => {
    assert.equal(normalizeHeightCm(1.74), 174);
    assert.equal(normalizeHeightCm('1,74'), 174);
    assert.equal(normalizeHeightCm(174), 174);
    assert.equal(normalizeHeightCm(2.02), 202);
    assert.equal(normalizeHeightCm(''), 0);
    assert.equal(normalizeHeightCm(-1.7), 0);
  });

  it('computes accurate BMR, TDEE, and macros when user enters height 1.74 m (115 kg -> 95 kg, 27 yrs)', () => {
    const bmrRes = calculateBMR({
      weight: 115,
      height: 1.74,
      age: 27,
      gender: 'male',
    });
    assert.equal(bmrRes.bmr, 2108); // 10*115 + 6.25*174 - 5*27 + 5 = 2107.5 -> 2108

    const calRes = calculateCalorieTarget({
      bmr: bmrRes.bmr,
      activityLevel: 1.375,
      goalType: 'cut',
      deficitPercent: 20,
      gender: 'male',
    });
    assert.equal(calRes.tdee, 2899); // round(2108 * 1.375) = 2899
    assert.equal(calRes.targetCalories, 2319); // round(2899 * 0.8) = 2319
    assert.equal(calRes.clampedToSafetyFloor, false);

    const macroRes = calculateMacros({
      weight: 115,
      targetWeight: 95,
      height: 1.74,
      targetCalories: calRes.targetCalories,
      proteinMult: 2.0,
      fatPercent: 25,
      gender: 'male',
    });
    assert.equal(macroRes.protein, 190);
    assert.equal(macroRes.fat, 64);
    assert.equal(macroRes.carbs, 246);
    assert.equal(macroRes.fiber, 32);
    assert.equal(macroRes.waterMl, 4025);
  });
});
