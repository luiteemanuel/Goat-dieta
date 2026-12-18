import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMovingAverage,
  buildMilestones,
  estimateGoalDate,
  shouldSuggestRecalibration,
  detectPlateauAndDietBreak,
  calculateWeeklyCalorieBank,
} from '../src/utils/weightLoss.js';
import { shiftDateKey } from '../src/utils/date.js';

describe('calculateMovingAverage', () => {
  it('sorts unsorted dates and smooths ±1.5 kg water retention noise into a steady downward avg7d trend', () => {
    // 14 days losing ~0.15 kg/day baseline with alternating ±1.5 kg water swings
    const ordered = Array.from({ length: 14 }, (_, i) => {
      const baseline = 105 - i * 0.15;
      const noise = i % 2 === 0 ? 1.5 : -1.5;
      return {
        date: shiftDateKey('2026-12-01', i),
        weight: Number((baseline + noise).toFixed(2)),
      };
    });

    // Scramble input order
    const unsorted = [
      ordered[10],
      ordered[2],
      ordered[13],
      ordered[0],
      ordered[7],
      ordered[5],
      ordered[12],
      ordered[1],
      ordered[9],
      ordered[4],
      ordered[11],
      ordered[3],
      ordered[8],
      ordered[6],
    ];

    const result = calculateMovingAverage(unsorted, 7);
    assert.equal(result.length, 14);
    assert.equal(result[0].date, '2026-12-01');
    assert.equal(result[13].date, '2026-12-14');

    // Verify 7-day moving average smooths daily 3.0 kg swings into small day-to-day deltas
    const avg7dWindow = result.slice(6); // full 7-day windows
    for (let i = 1; i < avg7dWindow.length; i += 1) {
      const stepDelta = Math.abs(avg7dWindow[i].avg7d - avg7dWindow[i - 1].avg7d);
      assert.ok(stepDelta < 0.7, `expected smoothed step delta < 0.7, got ${stepDelta}`);
    }

    // Overall trend from day 7 to day 14 is steadily downward
    assert.ok(result[13].avg7d < result[6].avg7d);
  });
});

describe('buildMilestones', () => {
  it('builds 10 milestones of 2 kg steps from 105 kg -> 85 kg and tracks progress accurately', () => {
    const summary = buildMilestones({
      startWeight: 105,
      currentWeight: 98,
      targetWeight: 85,
      stepKg: 2,
    });

    assert.equal(summary.milestones.length, 10);
    assert.deepEqual(
      summary.milestones.map((m) => m.targetKg),
      [103, 101, 99, 97, 95, 93, 91, 89, 87, 85]
    );
    assert.equal(summary.totalToLose, 20);
    assert.equal(summary.lostKg, 7);
    assert.equal(summary.remainingKg, 13);
    assert.equal(summary.progressPercent, 35);
    assert.equal(summary.nextMilestoneKg, 97);
    assert.equal(summary.milestones.filter((m) => m.achieved).length, 3);
    assert.equal(summary.milestones[9].label, '85 kg (Meta)');
  });

  it('handles achieved target weight', () => {
    const summary = buildMilestones({
      startWeight: 105,
      currentWeight: 84,
      targetWeight: 85,
    });
    assert.equal(summary.progressPercent, 100);
    assert.equal(summary.remainingKg, 0);
    assert.equal(summary.nextMilestoneKg, null);
    assert.ok(summary.milestones.every((m) => m.achieved));
  });
});

describe('estimateGoalDate', () => {
  it('estimates from real 14+ day moving average trend', () => {
    // 22 days losing 0.1 kg/day -> 0.7 kg/week
    const entries = Array.from({ length: 22 }, (_, i) => ({
      date: shiftDateKey('2026-11-20', i),
      weight: Number((100 - i * 0.1).toFixed(2)),
    }));

    const est = estimateGoalDate({
      weightEntries: entries,
      currentWeight: 97.9,
      targetWeight: 85,
      dailyDeficitKcal: 500,
      referenceDateKey: '2026-12-11',
    });

    assert.equal(est.source, 'trend');
    assert.ok(est.weeklyRateKg >= 0.4 && est.weeklyRateKg <= 0.8);
    assert.ok(est.estimatedWeeks > 0);
    assert.equal(est.estimatedDateKey, shiftDateKey('2026-12-11', est.estimatedWeeks * 7));
  });

  it('falls back to daily deficit (7700 kcal/kg) when trend span < 14 days', () => {
    const est = estimateGoalDate({
      weightEntries: [
        { date: '2026-12-10', weight: 95 },
        { date: '2026-12-17', weight: 94.5 },
      ],
      currentWeight: 95,
      targetWeight: 85,
      dailyDeficitKcal: 550, // 550 * 7 / 7700 = 0.50 kg/week
      referenceDateKey: '2026-12-17',
    });

    assert.equal(est.source, 'deficit');
    assert.equal(est.weeklyRateKg, 0.5);
    assert.equal(est.estimatedWeeks, 20); // 10 kg / 0.5 kg/wk
    assert.equal(est.estimatedDateKey, shiftDateKey('2026-12-17', 20 * 7));
  });

  it('returns achieved state when currentWeight <= targetWeight', () => {
    const est = estimateGoalDate({
      weightEntries: [],
      currentWeight: 85,
      targetWeight: 85,
      referenceDateKey: '2026-12-17',
    });

    assert.deepEqual(est, {
      weeklyRateKg: 0,
      estimatedWeeks: 0,
      estimatedDateKey: '2026-12-17',
      source: 'achieved',
    });
  });
});

describe('shouldSuggestRecalibration', () => {
  it('returns true when weight delta >= 5.0 kg and false when < 5.0 kg', () => {
    assert.deepEqual(
      shouldSuggestRecalibration({ lastCalibratedWeight: 105, currentWeight: 100 }),
      { needed: true, deltaKg: 5 }
    );
    assert.deepEqual(
      shouldSuggestRecalibration({ lastCalibratedWeight: 105, currentWeight: 99.4 }),
      { needed: true, deltaKg: 5.6 }
    );
    assert.deepEqual(
      shouldSuggestRecalibration({ lastCalibratedWeight: 105, currentWeight: 100.1 }),
      { needed: false, deltaKg: 4.9 }
    );
  });
});

describe('detectPlateauAndDietBreak', () => {
  const flatEntries = Array.from({ length: 18 }, (_, i) => ({
    date: shiftDateKey('2026-12-01', i),
    weight: 95.0,
  }));

  it('detects plateau when 14+ days moving average is flat and adherence >= 75%', () => {
    const res = detectPlateauAndDietBreak({
      weightEntries: flatEntries,
      checkIns: [
        { date: '2026-12-10', adherence: 85 },
        { date: '2026-12-16', adherence: 80 },
      ],
      dietStartDate: '2026-12-01',
      dietBreakActive: false,
      todayKey: '2026-12-18',
    });

    assert.equal(res.plateau, true);
    assert.equal(res.dietBreakRecommended, false);
    assert.equal(res.weightDelta14d, 0);
    assert.ok(typeof res.suggestion === 'string' && res.suggestion.length > 0);
  });

  it('does not flag plateau when adherence < 75%', () => {
    const res = detectPlateauAndDietBreak({
      weightEntries: flatEntries,
      checkIns: [
        { date: '2026-12-10', adherence: 60 },
        { date: '2026-12-16', adherence: 70 },
      ],
      dietStartDate: '2026-12-01',
      dietBreakActive: false,
      todayKey: '2026-12-18',
    });

    assert.equal(res.plateau, false);
  });

  it('recommends diet break after >= 56 days in deficit unless already active', () => {
    const res = detectPlateauAndDietBreak({
      weightEntries: [],
      checkIns: [],
      dietStartDate: '2026-10-20', // 59 days before 2026-12-18
      dietBreakActive: false,
      todayKey: '2026-12-18',
    });

    assert.equal(res.weeksInDeficit, 8);
    assert.equal(res.dietBreakRecommended, true);
    assert.ok(res.suggestion.includes('Diet Break'));

    const alreadyActive = detectPlateauAndDietBreak({
      weightEntries: [],
      checkIns: [],
      dietStartDate: '2026-10-20',
      dietBreakActive: true,
      todayKey: '2026-12-18',
    });

    assert.equal(alreadyActive.dietBreakRecommended, false);
  });
});

describe('calculateWeeklyCalorieBank', () => {
  it('redistributes a +750 kcal Saturday event by -125 kcal/day across the other 6 days and computes remaining average', () => {
    const weekDateKeys = [
      '2026-12-14', // Mon
      '2026-12-15', // Tue
      '2026-12-16', // Wed
      '2026-12-17', // Thu (today)
      '2026-12-18', // Fri
      '2026-12-19', // Sat (event)
      '2026-12-20', // Sun
    ];

    const bank = calculateWeeklyCalorieBank({
      dailyGoal: 2000,
      weekLogs: {
        '2026-12-14': { totals: { calories: 1875 } },
        '2026-12-15': { totals: { calories: 1875 } },
        '2026-12-16': { totals: { calories: 1875 } },
      },
      weekDateKeys,
      plannedEvent: {
        dateKey: '2026-12-19',
        extraCalories: 750,
      },
      todayKey: '2026-12-17',
    });

    assert.equal(bank.weeklyBudget, 14000);
    assert.equal(bank.dailyReduction, 125);
    assert.equal(bank.adjustedRegularDayGoal, 1875);
    assert.equal(bank.eventDayGoal, 2750);
    assert.equal(bank.adjustedRegularDayGoal * 6 + bank.eventDayGoal, bank.weeklyBudget);
    assert.equal(bank.weeklyConsumed, 5625);
    assert.equal(bank.weeklyRemaining, 8375);
    assert.equal(bank.remainingDaysCount, 4);
    assert.equal(bank.avgRemainingPerDay, 2094);
  });
});
