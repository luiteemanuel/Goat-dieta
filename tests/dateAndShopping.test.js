import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getLocalDateKey,
  shiftDateKey,
  getWeekDateKeys,
  formatDatePtBr,
} from '../src/utils/date.js';
import { buildShoppingListFromMealPlan } from '../src/utils/shoppingList.js';

describe('Local date utilities', () => {
  it('getLocalDateKey returns local calendar date even late at night (23:30)', () => {
    const lateNight = new Date(2026, 11, 17, 23, 30, 0); // Dec 17, 2026 23:30 local
    assert.equal(getLocalDateKey(lateNight), '2026-12-17');
  });

  it('shiftDateKey crosses month and year boundaries safely', () => {
    assert.equal(shiftDateKey('2026-12-31', 1), '2027-01-01');
    assert.equal(shiftDateKey('2027-01-01', -1), '2026-12-31');
    assert.equal(shiftDateKey('2026-03-01', -1), '2026-02-28');
  });

  it('getWeekDateKeys returns 7 consecutive days starting Monday for any day in that week', () => {
    const expectedWeek = [
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ];
    assert.deepEqual(getWeekDateKeys('2026-12-17'), expectedWeek); // Thursday
    assert.deepEqual(getWeekDateKeys('2026-12-14'), expectedWeek); // Monday
    assert.deepEqual(getWeekDateKeys('2026-12-20'), expectedWeek); // Sunday
  });

  it('formatDatePtBr formats Hoje, Ontem, and weekday labels', () => {
    assert.equal(formatDatePtBr('2026-12-17', '2026-12-17'), 'Hoje, 17/12');
    assert.equal(formatDatePtBr('2026-12-16', '2026-12-17'), 'Ontem, 16/12');
    const older = formatDatePtBr('2026-12-14', '2026-12-17');
    assert.match(older, /^.+,\s14\/12$/);
    assert.ok(!older.startsWith('Hoje') && !older.startsWith('Ontem'));
  });
});

describe('buildShoppingListFromMealPlan', () => {
  it('aggregates duplicate ingredients, scales for 7 days (converting g >= 1000 to kg), and categorizes items', () => {
    const mealPlan = {
      meals: [
        {
          name: 'Café da Manhã',
          foods: [
            { name: 'Ovo', amount: '2 unidades' },
            { name: 'Aveia em flocos', amount: '40 g' },
            { name: 'Banana', amount: '100 g' },
          ],
        },
        {
          name: 'Almoço',
          foods: [
            { name: 'Peito de frango grelhado', amount: '150 g' },
            { name: 'Arroz integral', amount: '150 g' },
          ],
        },
        {
          name: 'Lanche',
          foods: [
            { name: 'Ovo', amount: '1 unidade' },
            { name: 'Azeite de oliva', amount: '10 ml' },
          ],
        },
      ],
    };

    const list = buildShoppingListFromMealPlan(mealPlan, 7);
    assert.equal(list.days, 7);
    assert.ok(typeof list.generatedAt === 'string');

    const byName = Object.fromEntries(list.items.map((item) => [item.name, item]));

    // Duplicate ingredient 'Ovo' aggregated across breakfast (2 unidades) and snack (1 unidade) * 7 days
    assert.equal(byName['Ovo'].occurrences, 2);
    assert.equal(byName['Ovo'].category, 'Laticínios e Ovos');
    assert.equal(byName['Ovo'].amount, '14 unidades + 7 unidade');

    // Peito de frango: 150 g * 7 = 1050 g -> 1.05 kg
    assert.equal(byName['Peito de frango grelhado'].category, 'Proteínas');
    assert.equal(byName['Peito de frango grelhado'].amount, '1.05 kg');

    // Arroz integral: 150 g * 7 = 1050 g -> 1.05 kg
    assert.equal(byName['Arroz integral'].category, 'Grãos e Carboidratos');
    assert.equal(byName['Arroz integral'].amount, '1.05 kg');

    // Aveia: 40 g * 7 = 280 g (< 1000g stays in g)
    assert.equal(byName['Aveia em flocos'].category, 'Grãos e Carboidratos');
    assert.equal(byName['Aveia em flocos'].amount, '280 g');

    // Banana: Hortifruti
    assert.equal(byName['Banana'].category, 'Hortifruti');
    assert.equal(byName['Banana'].amount, '700 g');

    // Azeite: Outros
    assert.equal(byName['Azeite de oliva'].category, 'Outros');
    assert.equal(byName['Azeite de oliva'].amount, '70 ml');
  });

  it('merges identical units (e.g. g + g) across meals and converts >= 1000 g to kg', () => {
    const list = buildShoppingListFromMealPlan(
      {
        meals: [
          { foods: [{ name: 'Frango', amount: '100 g' }] },
          { foods: [{ name: 'Frango', amount: '100 g' }] },
        ],
      },
      7
    );

    assert.equal(list.items.length, 1);
    assert.equal(list.items[0].occurrences, 2);
    assert.equal(list.items[0].amount, '1.4 kg'); // (100 + 100) * 7 = 1400 g -> 1.4 kg
    assert.equal(list.items[0].category, 'Proteínas');
  });
});
