import { getLocalDateKey, parseDateKey, shiftDateKey } from './date.js';

/**
 * Computes a trailing moving average over weight entries sorted ascending by date (YYYY-MM-DD).
 */
export function calculateMovingAverage(weightEntries = [], windowSize = 7) {
  const valid = (Array.isArray(weightEntries) ? weightEntries : [])
    .filter((e) => e && typeof e.date === 'string' && Number.isFinite(Number(e.weight)))
    .map((e) => ({ ...e, weight: Number(e.weight) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const win = Math.max(1, Math.floor(Number(windowSize) || 7));

  return valid.map((entry, idx) => {
    const start = Math.max(0, idx - win + 1);
    const slice = valid.slice(start, idx + 1);
    const sum = slice.reduce((acc, item) => acc + item.weight, 0);
    const avg = sum / slice.length;
    return {
      ...entry,
      avg7d: Number(avg.toFixed(2)),
    };
  });
}

/**
 * Builds intermediate 2 kg milestones and progress summary for a weight-loss journey.
 */
export function buildMilestones({ startWeight, currentWeight, targetWeight, stepKg = 2 }) {
  const start = Number(startWeight);
  const current = Number(currentWeight);
  const target = Number(targetWeight);
  const step = Math.max(0.5, Number(stepKg) || 2);

  if (!Number.isFinite(start) || !Number.isFinite(current) || !Number.isFinite(target) || start <= target) {
    return {
      milestones: [],
      totalToLose: 0,
      lostKg: 0,
      remainingKg: 0,
      progressPercent: 0,
      nextMilestoneKg: null,
    };
  }

  const totalToLose = Number((start - target).toFixed(1));
  const lostKg = Number(Math.max(0, start - current).toFixed(1));
  const remainingKg = Number(Math.max(0, current - target).toFixed(1));
  const progressPercent = Math.min(100, Math.max(0, Math.round((lostKg / totalToLose) * 100)));

  const milestones = [];
  let cursor = Number((start - step).toFixed(1));
  while (cursor > target + 0.05) {
    milestones.push({
      targetKg: cursor,
      achieved: current <= cursor,
      label: `${cursor.toFixed(1).replace(/\.0$/, '')} kg`,
    });
    cursor = Number((cursor - step).toFixed(1));
  }

  milestones.push({
    targetKg: Number(target.toFixed(1)),
    achieved: current <= target,
    label: `${Number(target.toFixed(1))} kg (Meta)`,
  });

  const nextMilestone = milestones.find((m) => !m.achieved) || null;

  return {
    milestones,
    totalToLose,
    lostKg,
    remainingKg,
    progressPercent,
    nextMilestoneKg: nextMilestone ? nextMilestone.targetKg : null,
  };
}

/**
 * Estimates realistic goal completion date from 7-day moving average trend (if >= 14 days span)
 * or falls back to theoretical daily caloric deficit (7700 kcal ≈ 1 kg).
 */
export function estimateGoalDate({
  weightEntries = [],
  currentWeight,
  targetWeight,
  dailyDeficitKcal = 500,
  referenceDateKey = getLocalDateKey(),
}) {
  const current = Number(currentWeight);
  const target = Number(targetWeight);

  if (!Number.isFinite(current) || !Number.isFinite(target) || current <= target) {
    return {
      weeklyRateKg: 0,
      estimatedWeeks: 0,
      estimatedDateKey: referenceDateKey,
      source: 'achieved',
    };
  }

  const remainingKg = current - target;
  const averaged = calculateMovingAverage(weightEntries, 7);

  if (averaged.length >= 2) {
    const first = averaged[0];
    const last = averaged[averaged.length - 1];
    const spanDays = Math.round(
      (parseDateKey(last.date).getTime() - parseDateKey(first.date).getTime()) / 86400000
    );

    if (spanDays >= 14) {
      const lossOverSpan = first.avg7d - last.avg7d;
      if (lossOverSpan > 0.1) {
        const rawWeeklyRate = (lossOverSpan / spanDays) * 7;
        const weeklyRateKg = Number(Math.min(1.5, Math.max(0.15, rawWeeklyRate)).toFixed(2));
        const estimatedWeeks = Math.ceil(remainingKg / weeklyRateKg);
        const estimatedDateKey = shiftDateKey(referenceDateKey, estimatedWeeks * 7);
        return {
          weeklyRateKg,
          estimatedWeeks,
          estimatedDateKey,
          source: 'trend',
        };
      }
    }
  }

  const deficit = Math.max(100, Math.abs(Number(dailyDeficitKcal) || 500));
  const weeklyRateKg = Number(((deficit * 7) / 7700).toFixed(2));
  const estimatedWeeks = Math.ceil(remainingKg / weeklyRateKg);
  const estimatedDateKey = shiftDateKey(referenceDateKey, estimatedWeeks * 7);

  return {
    weeklyRateKg,
    estimatedWeeks,
    estimatedDateKey,
    source: 'deficit',
  };
}

/**
 * Triggers recalibration alert whenever the user has lost >= thresholdKg since last calibration.
 */
export function shouldSuggestRecalibration({
  lastCalibratedWeight,
  currentWeight,
  thresholdKg = 5,
}) {
  const lastW = Number(lastCalibratedWeight);
  const currW = Number(currentWeight);
  if (!Number.isFinite(lastW) || !Number.isFinite(currW) || lastW <= 0 || currW <= 0) {
    return { needed: false, deltaKg: 0 };
  }
  const deltaKg = Number((lastW - currW).toFixed(1));
  return {
    needed: deltaKg >= Number(thresholdKg || 5),
    deltaKg,
  };
}

/**
 * Detects weight-loss plateau (>= 14 days flat moving average with good adherence)
 * and recommends a Diet Break after >= 8 weeks (56 days) in continuous deficit.
 */
export function detectPlateauAndDietBreak({
  weightEntries = [],
  checkIns = [],
  dietStartDate,
  dietBreakActive = false,
  todayKey = getLocalDateKey(),
}) {
  const averaged = calculateMovingAverage(weightEntries, 7);
  let plateau = false;
  let weightDelta14d = null;

  if (averaged.length >= 2) {
    const latest = averaged[averaged.length - 1];
    const latestTime = parseDateKey(latest.date).getTime();
    const firstTime = parseDateKey(averaged[0].date).getTime();
    const totalSpanDays = Math.round((latestTime - firstTime) / 86400000);

    if (totalSpanDays >= 14) {
      const targetPriorTime = latestTime - 14 * 86400000;
      let comparisonEntry = averaged[0];
      let smallestDiff = Infinity;

      for (const item of averaged) {
        const t = parseDateKey(item.date).getTime();
        if (t <= latestTime - 10 * 86400000) {
          const diff = Math.abs(t - targetPriorTime);
          if (diff < smallestDiff) {
            smallestDiff = diff;
            comparisonEntry = item;
          }
        }
      }

      weightDelta14d = Number((latest.avg7d - comparisonEntry.avg7d).toFixed(2));
      const loss14d = comparisonEntry.avg7d - latest.avg7d;

      const cutoff14d = shiftDateKey(todayKey, -14);
      const recentCheckIns = (Array.isArray(checkIns) ? checkIns : []).filter(
        (c) => c && typeof c.date === 'string' && c.date >= cutoff14d && Number.isFinite(Number(c.adherence))
      );

      const adherenceOk =
        recentCheckIns.length === 0 ||
        recentCheckIns.reduce((acc, c) => acc + Number(c.adherence), 0) / recentCheckIns.length >= 75;

      plateau = loss14d < 0.2 && adherenceOk;
    }
  }

  let weeksInDeficit = 0;
  let dietBreakRecommended = false;

  if (typeof dietStartDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dietStartDate)) {
    const daysInDeficit = Math.max(
      0,
      Math.round((parseDateKey(todayKey).getTime() - parseDateKey(dietStartDate).getTime()) / 86400000)
    );
    weeksInDeficit = Math.floor(daysInDeficit / 7);
    dietBreakRecommended = !dietBreakActive && daysInDeficit >= 56;
  }

  let suggestion = null;
  if (dietBreakRecommended) {
    suggestion =
      'Você está há 8+ semanas em déficit. Considere ativar um Diet Break de 7 dias em manutenção para reduzir fadiga e melhorar aderência.';
  } else if (plateau) {
    suggestion =
      'Média móvel estável nas últimas 2 semanas com boa aderência. Sugestão: reduza ~100 kcal/dia ou adicione +2.000 passos diários.';
  }

  return {
    plateau,
    dietBreakRecommended,
    weeksInDeficit,
    weightDelta14d,
    suggestion,
  };
}

/**
 * Calculates weekly caloric budget, consumed total, and calorie redistribution for a planned event.
 */
export function calculateWeeklyCalorieBank({
  dailyGoal = 2000,
  weekLogs = {},
  weekDateKeys = [],
  plannedEvent = null,
  todayKey = getLocalDateKey(),
}) {
  const goal = Math.max(0, Math.round(Number(dailyGoal) || 2000));
  const keys = Array.isArray(weekDateKeys) ? weekDateKeys : [];
  const daysCount = keys.length || 7;
  const weeklyBudget = goal * daysCount;

  const weeklyConsumed = keys.reduce((sum, key) => {
    const day = weekLogs?.[key];
    const cals = Number(day?.totals?.calories ?? day?.calories ?? 0);
    return sum + (Number.isFinite(cals) ? Math.max(0, Math.round(cals)) : 0);
  }, 0);

  const weeklyRemaining = weeklyBudget - weeklyConsumed;
  const remainingDays = keys.filter((k) => k >= todayKey);
  const remainingDaysCount = Math.max(1, remainingDays.length || 1);
  const avgRemainingPerDay = Math.round(weeklyRemaining / remainingDaysCount);

  let dailyReduction = 0;
  let adjustedRegularDayGoal = goal;
  let eventDayGoal = goal;

  if (
    plannedEvent &&
    typeof plannedEvent.dateKey === 'string' &&
    keys.includes(plannedEvent.dateKey) &&
    Number(plannedEvent.extraCalories) > 0
  ) {
    const extra = Math.round(Number(plannedEvent.extraCalories));
    const otherDays = keys.filter((k) => k !== plannedEvent.dateKey);
    if (otherDays.length > 0) {
      dailyReduction = Math.round(extra / otherDays.length);
      adjustedRegularDayGoal = Math.max(1200, goal - dailyReduction);
      eventDayGoal = goal + extra;
    }
  }

  return {
    weeklyBudget,
    weeklyConsumed,
    weeklyRemaining,
    remainingDaysCount,
    avgRemainingPerDay,
    adjustedRegularDayGoal,
    eventDayGoal,
    dailyReduction,
  };
}
