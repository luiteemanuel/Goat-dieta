import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  NUTRITION_KNOWLEDGE_BASE,
  AGENT_TOOL_DECLARATIONS,
  buildAgentContextSummary,
  buildAgentSystemInstruction,
  sanitizeAgentAction,
} from '../src/utils/nutritionKnowledge.js';
import { parseSimpleMarkdown } from '../src/utils/markdown.js';
import {
  DEFAULT_GEMINI_MODELS,
  getGeminiModelCandidates,
  normalizeGeminiHistory,
  isModelFallbackError,
  isToolUnsupportedError,
  formatGeminiError,
} from '../src/utils/aiHelpers.js';

describe('AGENT_TOOL_DECLARATIONS & NUTRITION_KNOWLEDGE_BASE', () => {
  it('defines all 6 agent tools with expected names and required parameters', () => {
    const expectedRequired = {
      log_meal: ['name', 'calories', 'protein', 'carbs', 'fat'],
      log_water: ['deltaMl'],
      log_weight: ['weight'],
      plan_event: ['name', 'dateKey', 'extraCalories'],
      toggle_diet_break: ['active'],
      save_diet_preferences: ['preferencesText'],
    };

    assert.equal(AGENT_TOOL_DECLARATIONS.length, 6);
    const byName = Object.fromEntries(AGENT_TOOL_DECLARATIONS.map((t) => [t.name, t]));
    assert.deepEqual(Object.keys(byName).sort(), Object.keys(expectedRequired).sort());

    for (const [name, required] of Object.entries(expectedRequired)) {
      const tool = byName[name];
      assert.ok(tool, `Expected tool ${name} to exist`);
      assert.equal(typeof tool.description, 'string');
      assert.ok(tool.description.trim().length > 10);
      assert.equal(tool.parameters?.type, 'OBJECT');
      assert.ok(tool.parameters?.properties && typeof tool.parameters.properties === 'object');
      assert.deepEqual(tool.parameters.required, required);
      for (const reqField of required) {
        assert.ok(
          tool.parameters.properties[reqField],
          `Expected required field "${reqField}" in ${name}.parameters.properties`
        );
      }
    }
  });

  it('includes TACO/TBCA, cru vs cozido, safety floors, and anti-binge/plateau protocols in NUTRITION_KNOWLEDGE_BASE', () => {
    assert.equal(typeof NUTRITION_KNOWLEDGE_BASE, 'string');
    assert.match(NUTRITION_KNOWLEDGE_BASE, /TACO\/TBCA/);
    assert.match(NUTRITION_KNOWLEDGE_BASE, /CRU de COZIDO/i);
    assert.match(NUTRITION_KNOWLEDGE_BASE, /1200 kcal/);
    assert.match(NUTRITION_KNOWLEDGE_BASE, /1500 kcal/);
    assert.match(NUTRITION_KNOWLEDGE_BASE, /Pós-exagero/i);
    assert.match(NUTRITION_KNOWLEDGE_BASE, /ZERO culpa/i);
    assert.match(NUTRITION_KNOWLEDGE_BASE, /Platô real/i);
    assert.match(NUTRITION_KNOWLEDGE_BASE, /14 dias/);
    assert.match(NUTRITION_KNOWLEDGE_BASE, /Diet Break/i);
  });
});

describe('buildAgentContextSummary', () => {
  it('returns safe fallback defaults for brand-new/empty user input', () => {
    const summary = buildAgentContextSummary();

    assert.match(summary.todayKey, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(summary.goals, {
      calories: 2000,
      protein: 150,
      carbs: 200,
      fat: 60,
      fiber: 28,
      waterMl: 2500,
    });
    assert.deepEqual(summary.consumed, {
      calories: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      fiber: 0,
      waterMl: 0,
      steps: 0,
    });
    assert.deepEqual(summary.remaining, {
      calories: 2000,
      protein: 150,
      carbs: 200,
      fat: 60,
      fiber: 28,
      waterMl: 2500,
    });
    assert.deepEqual(summary.entries, []);
    assert.equal(summary.plannedEvent, null);
    assert.equal(summary.weightStats.currentWeight, null);
    assert.equal(summary.weightStats.startWeight, null);
    assert.equal(summary.weightStats.targetWeight, null);
    assert.equal(summary.weightStats.avg7d, null);
    assert.equal(summary.weightStats.entriesCount, 0);
    assert.equal(summary.weightStats.milestones, null);
    assert.deepEqual(summary.weightStats.recalibration, { needed: false, deltaKg: 0 });
    assert.equal(summary.recentCheckIn, null);
    assert.deepEqual(summary.savedMealPlanSummary, []);
    assert.equal(summary.agentMemory, '');
  });

  it('computes accurate 360-degree telemetry for full user state with -20 kg target, plateau, event, check-ins, meal plan, and memory', () => {
    const todayKey = '2026-12-18';
    const weekDateKeys = [
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ];

    // 16 days of flat weight at 98.0 kg -> plateau === true (with >= 75% adherence)
    const weights = [
      { date: '2026-12-03', weight: 98.0 },
      { date: '2026-12-08', weight: 98.1 },
      { date: '2026-12-12', weight: 97.9 },
      { date: '2026-12-18', weight: 98.0 },
    ];

    const summary = buildAgentContextSummary({
      todayKey,
      profile: {
        name: 'Carlos',
        gender: 'male',
        age: 34,
        height: 178,
        basal: 1920,
        weight: 98,
        startWeight: 105,
        targetWeight: 85,
        lastCalibratedWeight: 105,
        dietStartDate: '2026-10-01', // 78 days -> >= 56 days => dietBreakRecommended: true
        goalType: 'cut',
        deficitPercent: 20,
        dietBreakActive: false,
      },
      goals: {
        calories: 2100,
        protein: 170,
        carbs: 210,
        fat: 60,
        fiber: 30,
        waterMl: 3500,
      },
      todayLog: {
        entries: [
          {
            time: '08:00',
            name: 'Ovos mexidos com pão',
            amount: '3 ovos + 1 pão francês',
            macros: { calories: 420, protein: 25, carbs: 32, fat: 20, fiber: 2 },
          },
          {
            time: '12:30',
            name: 'Almoço caseiro',
            amount: '150g frango + 120g arroz + 100g feijão',
            macros: { calories: 580, protein: 55, carbs: 68, fat: 10, fiber: 11 },
          },
        ],
        totals: { calories: 1000, protein: 80, carbs: 100, fat: 30, fiber: 13 },
        waterMl: 1750,
        steps: 8400,
      },
      weekDateKeys,
      weekLogs: {
        '2026-12-14': { totals: { calories: 2000 } },
        '2026-12-15': { totals: { calories: 2050 } },
        '2026-12-16': { totals: { calories: 1950 } },
        '2026-12-17': { totals: { calories: 2000 } },
        '2026-12-18': { totals: { calories: 1000 } },
      },
      plannedEvent: {
        name: 'Churrasco em família',
        dateKey: '2026-12-20',
        extraCalories: 600,
      },
      weights,
      checkIns: [
        { date: '2026-12-10', hunger: 3, energy: 4, adherence: 85, notes: 'Semana tranquila' },
        { date: '2026-12-17', hunger: 4, energy: 3, adherence: 90, notes: 'Fome à noite' },
      ],
      savedMealPlan: {
        meals: [
          {
            meal: 'Café da Manhã',
            time: '07:30',
            macros: { calories: 410 },
            foods: [
              { name: 'Ovo cozido', amount: '3 un' },
              { name: 'Banana prata', amount: '1 un' },
            ],
          },
          {
            meal: 'Jantar',
            time: '20:00',
            macros: { calories: 520 },
            foods: [{ name: 'Patinho moído', amount: '140g' }],
          },
        ],
      },
      agentMemory: '  Intolerância à lactose; treina às 07h.  ',
    });

    assert.deepEqual(summary.remaining, {
      calories: 1100,
      protein: 90,
      carbs: 110,
      fat: 30,
      fiber: 17,
      waterMl: 1750,
    });
    assert.equal(summary.consumed.steps, 8400);
    assert.equal(summary.entries.length, 2);

    // Weekly bank: 2100 * 7 = 14700; consumed = 9000; remaining = 5700 over 3 days (18, 19, 20)
    assert.equal(summary.weeklyBank.weeklyBudget, 14700);
    assert.equal(summary.weeklyBank.weeklyConsumed, 9000);
    assert.equal(summary.weeklyBank.weeklyRemaining, 5700);
    assert.equal(summary.weeklyBank.remainingDaysCount, 3);
    assert.equal(summary.weeklyBank.avgRemainingPerDay, 1900);
    assert.equal(summary.weeklyBank.dailyReduction, 100);
    assert.equal(summary.weeklyBank.adjustedRegularDayGoal, 2000);
    assert.equal(summary.weeklyBank.eventDayGoal, 2700);

    // Weight stats & milestones (105 -> 85 = 20 kg total; at 98 = 7 kg lost, 13 kg left, 35%)
    assert.equal(summary.weightStats.currentWeight, 98);
    assert.equal(summary.weightStats.startWeight, 105);
    assert.equal(summary.weightStats.targetWeight, 85);
    assert.equal(summary.weightStats.entriesCount, 4);
    assert.equal(summary.weightStats.avg7d, 98);
    assert.equal(summary.weightStats.milestones.totalToLose, 20);
    assert.equal(summary.weightStats.milestones.lostKg, 7);
    assert.equal(summary.weightStats.milestones.remainingKg, 13);
    assert.equal(summary.weightStats.milestones.progressPercent, 35);
    assert.equal(summary.weightStats.milestones.nextMilestoneKg, 97);

    // Recalibration (105 - 98 = 7 >= 5)
    assert.deepEqual(summary.weightStats.recalibration, { needed: true, deltaKg: 7 });

    // Plateau & diet break
    assert.equal(summary.weightStats.plateauStatus.plateau, true);
    assert.equal(summary.weightStats.plateauStatus.dietBreakRecommended, true);
    assert.equal(summary.weightStats.plateauStatus.weeksInDeficit, 11);
    assert.equal(summary.weightStats.plateauStatus.weightDelta14d, 0);

    // Recent check-in sorted descending by date
    assert.equal(summary.recentCheckIn.date, '2026-12-17');
    assert.equal(summary.recentCheckIn.adherence, 90);
    assert.equal(summary.recentCheckIn.notes, 'Fome à noite');

    // Saved meal plan summary
    assert.deepEqual(summary.savedMealPlanSummary, [
      {
        meal: 'Café da Manhã',
        time: '07:30',
        calories: 410,
        foods: ['Ovo cozido (3 un)', 'Banana prata (1 un)'],
      },
      {
        meal: 'Jantar',
        time: '20:00',
        calories: 520,
        foods: ['Patinho moído (140g)'],
      },
    ]);

    // Trimmed agent memory
    assert.equal(summary.agentMemory, 'Intolerância à lactose; treina às 07h.');
  });
});

describe('buildAgentSystemInstruction', () => {
  it('embeds live telemetry, alerts, meal plan, check-in, memory, and tool rules in the prompt', () => {
    const context = buildAgentContextSummary({
      todayKey: '2026-12-18',
      profile: {
        name: 'Marina',
        gender: 'female',
        age: 29,
        height: 165,
        basal: 1450,
        weight: 82,
        startWeight: 90,
        targetWeight: 70,
        lastCalibratedWeight: 90,
        dietStartDate: '2026-10-10',
        goalType: 'cut',
        deficitPercent: 18,
      },
      goals: {
        calories: 1600,
        protein: 130,
        carbs: 150,
        fat: 53,
        fiber: 26,
        waterMl: 2800,
      },
      todayLog: {
        entries: [
          {
            time: '08:15',
            name: 'Iogurte com aveia',
            amount: '170g + 30g',
            macros: { calories: 250, protein: 16, carbs: 32, fat: 5, fiber: 4 },
          },
        ],
        totals: { calories: 250, protein: 16, carbs: 32, fat: 5, fiber: 4 },
        waterMl: 900,
        steps: 5200,
      },
      weekDateKeys: [
        '2026-12-14',
        '2026-12-15',
        '2026-12-16',
        '2026-12-17',
        '2026-12-18',
        '2026-12-19',
        '2026-12-20',
      ],
      weekLogs: {
        '2026-12-18': { totals: { calories: 250 } },
      },
      plannedEvent: {
        name: 'Jantar de Natal',
        dateKey: '2026-12-19',
        extraCalories: 480,
      },
      weights: [
        { date: '2026-12-01', weight: 82.0 },
        { date: '2026-12-18', weight: 82.0 },
      ],
      checkIns: [
        { date: '2026-12-16', hunger: 2, energy: 5, adherence: 92, notes: 'Dormindo bem' },
      ],
      savedMealPlan: {
        meals: [
          {
            meal: 'Lanche da Tarde',
            time: '16:00',
            macros: { calories: 220 },
            foods: [{ name: 'Maçã', amount: '130g' }],
          },
        ],
      },
      agentMemory: 'Prefere jantar leve sem carne vermelha.',
    });

    const prompt = buildAgentSystemInstruction(context);

    // Identity and knowledge base
    assert.match(prompt, /Goat Coach/);
    assert.match(prompt, /TACO\/TBCA/);

    // Profile & memory
    assert.match(prompt, /Marina \| Sexo: Feminino \| Idade: 29 anos \| Altura: 165 cm/);
    assert.match(prompt, /Emagrecimento \(déficit de 18%\)/);
    assert.match(prompt, /Prefere jantar leve sem carne vermelha\./);

    // Live remaining & consumed telemetry
    assert.match(prompt, /Calorias: 250 \/ 1600 kcal \(Restam: 1350 kcal\)/);
    assert.match(prompt, /Proteína: 16 \/ 130 g \(Restam: 114 g\)/);
    assert.match(prompt, /Fibras: 4 \/ 26 g \(Restam: 22 g\)/);
    assert.match(prompt, /Água hoje: 900 \/ 2800 ml \(Restam: 1900 ml\) \| Passos \(NEAT\) hoje: 5200/);

    // Meal entry, planned event, saved meal plan, check-in
    assert.match(prompt, /08:15 \| Iogurte com aveia \(170g \+ 30g\): 250 kcal/);
    assert.match(prompt, /Evento planejado: "Jantar de Natal" em 2026-12-19 \(\+480 kcal/);
    assert.match(prompt, /Lanche da Tarde \(16:00, 220 kcal\): Maçã \(130g\)/);
    assert.match(prompt, /Último check-in \(2026-12-16\): fome 2\/5, energia 5\/5, aderência 92%\. Nota: "Dormindo bem"/);

    // Weight & alerts
    assert.match(prompt, /Peso atual: 82 kg \| Peso alvo: 70 kg/);
    assert.match(prompt, /Progresso da jornada: 8 kg perdidos \(40% da meta\), faltam 12 kg\./);
    assert.match(prompt, /ALERTA DE RECALIBRAÇÃO: usuário perdeu 8 kg/);
    assert.match(prompt, /ALERTA DE PLATÔ:/);
    assert.match(prompt, /ALERTA DE DIET BREAK: 9 semanas em déficit contínuo/);

    // Tool instructions
    for (const toolName of [
      'log_meal',
      'log_water',
      'log_weight',
      'plan_event',
      'toggle_diet_break',
      'save_diet_preferences',
    ]) {
      assert.ok(prompt.includes(`\`${toolName}\``), `Prompt should reference tool \`${toolName}\``);
    }
  });

  it('handles raw/empty context input with clean fallback labels', () => {
    const prompt = buildAgentSystemInstruction({});
    assert.match(prompt, /Nome: Usuário/);
    assert.match(prompt, /Nenhuma preferência salva ainda\./);
    assert.match(prompt, /Nenhuma refeição registrada hoje ainda\./);
    assert.match(prompt, /Nenhum evento planejado esta semana\./);
    assert.match(prompt, /Nenhum check-in semanal registrado ainda\./);
    assert.match(prompt, /Nenhum cardápio salvo atualmente\./);
  });
});

describe('sanitizeAgentAction', () => {
  it('validates and normalizes log_meal including filling missing calories via 4/4/9', () => {
    const action = sanitizeAgentAction({
      name: 'log_meal',
      args: {
        name: '  Frango com arroz  ',
        amount: '150g frango + 100g arroz',
        time: '13:05',
        protein: 40,
        carbs: 30,
        fat: 5,
        fiber: 3,
      },
    });

    assert.equal(action.type, 'log_meal');
    assert.equal(action.status, 'pending');
    assert.equal(action.title, 'Registrar refeição: Frango com arroz');
    assert.deepEqual(action.payload, {
      name: 'Frango com arroz',
      amount: '150g frango + 100g arroz',
      time: '13:05',
      macros: {
        calories: 325, // 40*4 + 30*4 + 5*9 = 160 + 120 + 45
        protein: 40,
        carbs: 30,
        fat: 5,
        fiber: 3,
      },
    });

    const fallbackTime = sanitizeAgentAction({
      name: 'log_meal',
      args: { name: 'Banana', calories: 64, protein: 1, carbs: 16, fat: 0, time: 'agora' },
    });
    assert.equal(fallbackTime.payload.time, '12:00');
    assert.equal(fallbackTime.payload.amount, '1 porção');

    assert.equal(sanitizeAgentAction({ name: 'log_meal', args: { name: '   ', calories: 100 } }), null);
  });

  it('validates log_water clamping between 50..3000 ml and rejects <= 0 or NaN', () => {
    assert.equal(
      sanitizeAgentAction({ name: 'log_water', args: { deltaMl: 350 } }).payload.deltaMl,
      350
    );
    assert.equal(
      sanitizeAgentAction({ name: 'log_water', args: { deltaMl: 10 } }).payload.deltaMl,
      50
    );
    assert.equal(
      sanitizeAgentAction({ name: 'log_water', args: { deltaMl: 5000 } }).payload.deltaMl,
      3000
    );

    assert.equal(sanitizeAgentAction({ name: 'log_water', args: { deltaMl: 0 } }), null);
    assert.equal(sanitizeAgentAction({ name: 'log_water', args: { deltaMl: -250 } }), null);
    assert.equal(sanitizeAgentAction({ name: 'log_water', args: { deltaMl: 'abc' } }), null);
  });

  it('validates log_weight bounds 30..350 kg and optional waistCm bounds 40..220 cm', () => {
    const valid = sanitizeAgentAction(
      {
        name: 'log_weight',
        args: { weight: 97.44, waistCm: 92.36, note: '  Em jejum  ' },
      },
      '2026-12-18'
    );
    assert.equal(valid.type, 'log_weight');
    assert.deepEqual(valid.payload, {
      date: '2026-12-18',
      weight: 97.4,
      waistCm: 92.4,
      note: 'Em jejum',
    });
    assert.match(valid.summary, /cintura 92\.4 cm em 2026-12-18/);

    const outOfRangeWaist = sanitizeAgentAction(
      {
        name: 'log_weight',
        args: { weight: 80, waistCm: 20 },
      },
      '2026-12-18'
    );
    assert.equal(outOfRangeWaist.payload.waistCm, null);

    assert.equal(sanitizeAgentAction({ name: 'log_weight', args: { weight: 29.9 } }), null);
    assert.equal(sanitizeAgentAction({ name: 'log_weight', args: { weight: 350.1 } }), null);
    assert.equal(sanitizeAgentAction({ name: 'log_weight', args: { weight: 'peso' } }), null);
  });

  it('validates plan_event bounds (100..3000 kcal) and YYYY-MM-DD dateKey fallback', () => {
    const valid = sanitizeAgentAction(
      {
        name: 'plan_event',
        args: { name: '  Churrasco sábado  ', dateKey: '2026-12-19', extraCalories: 750 },
      },
      '2026-12-18'
    );
    assert.equal(valid.type, 'plan_event');
    assert.deepEqual(valid.payload, {
      name: 'Churrasco sábado',
      dateKey: '2026-12-19',
      extraCalories: 750,
    });

    const clamped = sanitizeAgentAction(
      {
        name: 'plan_event',
        args: { name: 'Rodízio', dateKey: 'amanha', extraCalories: 5000 },
      },
      '2026-12-18'
    );
    assert.equal(clamped.payload.dateKey, '2026-12-18');
    assert.equal(clamped.payload.extraCalories, 3000);

    assert.equal(
      sanitizeAgentAction({ name: 'plan_event', args: { name: 'Café', dateKey: '2026-12-19', extraCalories: 99 } }),
      null
    );
    assert.equal(
      sanitizeAgentAction({ name: 'plan_event', args: { name: '  ', dateKey: '2026-12-19', extraCalories: 500 } }),
      null
    );
  });

  it('validates toggle_diet_break boolean active flag and clamps days to 3..14 (default 7)', () => {
    const defaultDays = sanitizeAgentAction({
      name: 'toggle_diet_break',
      args: { active: true },
    });
    assert.equal(defaultDays.type, 'toggle_diet_break');
    assert.deepEqual(defaultDays.payload, { active: true, days: 7 });
    assert.equal(defaultDays.title, 'Ativar Diet Break (7 dias)');

    assert.equal(
      sanitizeAgentAction({ name: 'toggle_diet_break', args: { active: true, days: 1 } }).payload.days,
      3
    );
    assert.equal(
      sanitizeAgentAction({ name: 'toggle_diet_break', args: { active: true, days: 30 } }).payload.days,
      14
    );

    const disable = sanitizeAgentAction({
      name: 'toggle_diet_break',
      args: { active: false, days: 7 },
    });
    assert.equal(disable.title, 'Desativar Diet Break');
    assert.deepEqual(disable.payload, { active: false, days: 7 });

    assert.equal(sanitizeAgentAction({ name: 'toggle_diet_break', args: { active: 'true' } }), null);
    assert.equal(sanitizeAgentAction({ name: 'toggle_diet_break', args: {} }), null);
  });

  it('validates save_diet_preferences trimming/truncating and rejecting empty strings', () => {
    const saved = sanitizeAgentAction({
      name: 'save_diet_preferences',
      args: { preferencesText: '   Sem frutos do mar e prefere arroz com feijão.   ' },
    });
    assert.equal(saved.type, 'save_diet_preferences');
    assert.equal(saved.payload.preferencesText, 'Sem frutos do mar e prefere arroz com feijão.');

    const longText = 'a'.repeat(600);
    const truncated = sanitizeAgentAction({
      name: 'save_diet_preferences',
      args: { preferencesText: longText },
    });
    assert.equal(truncated.payload.preferencesText.length, 500);

    assert.equal(
      sanitizeAgentAction({ name: 'save_diet_preferences', args: { preferencesText: '   ' } }),
      null
    );
  });

  it('rejects unknown tool names and invalid functionCall objects', () => {
    assert.equal(sanitizeAgentAction({ name: 'delete_all_data', args: {} }), null);
    assert.equal(sanitizeAgentAction(null), null);
    assert.equal(sanitizeAgentAction(undefined), null);
    assert.equal(sanitizeAgentAction({}), null);
  });
});

describe('parseSimpleMarkdown', () => {
  it('returns an empty array for empty, whitespace, or nullish inputs', () => {
    assert.deepEqual(parseSimpleMarkdown(''), []);
    assert.deepEqual(parseSimpleMarkdown('   \n\t  '), []);
    assert.deepEqual(parseSimpleMarkdown(null), []);
    assert.deepEqual(parseSimpleMarkdown(undefined), []);
  });

  it('parses headings (#, ##, ###), unordered lists (-, *, •), ordered lists (1., 2)), paragraphs, and inline bold/code', () => {
    const md = [
      '# Plano **Hoje**',
      '## Meta `1600 kcal`',
      '### Ajustes rápidos',
      '',
      'Primeira linha do parágrafo',
      'continua na segunda linha com **proteína** e `whey`.',
      '',
      '- Item **um**',
      '* Item `dois`',
      '• Item três',
      '',
      '1. Passo **primeiro**',
      '2) Passo `segundo`',
    ].join('\r\n');

    const blocks = parseSimpleMarkdown(md);

    assert.deepEqual(blocks, [
      {
        type: 'heading',
        level: 1,
        segments: [
          { type: 'text', content: 'Plano ' },
          { type: 'bold', content: 'Hoje' },
        ],
      },
      {
        type: 'heading',
        level: 2,
        segments: [
          { type: 'text', content: 'Meta ' },
          { type: 'code', content: '1600 kcal' },
        ],
      },
      {
        type: 'heading',
        level: 3,
        segments: [{ type: 'text', content: 'Ajustes rápidos' }],
      },
      {
        type: 'paragraph',
        segments: [
          { type: 'text', content: 'Primeira linha do parágrafo continua na segunda linha com ' },
          { type: 'bold', content: 'proteína' },
          { type: 'text', content: ' e ' },
          { type: 'code', content: 'whey' },
          { type: 'text', content: '.' },
        ],
      },
      {
        type: 'ul',
        items: [
          [
            { type: 'text', content: 'Item ' },
            { type: 'bold', content: 'um' },
          ],
          [
            { type: 'text', content: 'Item ' },
            { type: 'code', content: 'dois' },
          ],
          [{ type: 'text', content: 'Item três' }],
        ],
      },
      {
        type: 'ol',
        items: [
          [
            { type: 'text', content: 'Passo ' },
            { type: 'bold', content: 'primeiro' },
          ],
          [
            { type: 'text', content: 'Passo ' },
            { type: 'code', content: 'segundo' },
          ],
        ],
      },
    ]);
  });
});

describe('buildAgentContextSummary idempotency', () => {
  it('returns an already-built agentContext intact without wiping telemetry', () => {
    const built = buildAgentContextSummary({
      todayKey: '2026-12-18',
      profile: { name: 'Luite', weight: 98, startWeight: 105, targetWeight: 85, goalType: 'cut' },
      goals: { calories: 2000, protein: 170, carbs: 190, fat: 60, fiber: 28, waterMl: 3400 },
      todayLog: {
        totals: { calories: 950, protein: 80, carbs: 90, fat: 25, fiber: 12 },
        entries: [{ id: '1', name: 'Almoço', time: '12:30', macros: { calories: 950 } }],
        waterMl: 1500,
        steps: 6200,
      },
      weights: [{ date: '2026-12-18', weight: 98 }],
      checkIns: [{ date: '2026-12-17', hunger: 3, energy: 4, adherence: 90 }],
      savedMealPlan: {
        meals: [{ meal: 'Café', time: '07:00', macros: { calories: 400 }, foods: [{ name: 'Ovo', amount: '2 un' }] }],
      },
      agentMemory: 'Treino às 18h',
    });

    const rewrapped = buildAgentContextSummary(built);
    assert.deepEqual(rewrapped, built);
    assert.equal(rewrapped.consumed.calories, 950);
    assert.equal(rewrapped.remaining.calories, 1050);
    assert.equal(rewrapped.entries.length, 1);
    assert.equal(rewrapped.weightStats.currentWeight, 98);
    assert.equal(rewrapped.recentCheckIn.adherence, 90);
    assert.equal(rewrapped.savedMealPlanSummary.length, 1);
    assert.equal(rewrapped.agentMemory, 'Treino às 18h');
  });
});

describe('aiHelpers', () => {
  it('getGeminiModelCandidates puts configured model first and deduplicates defaults', () => {
    assert.deepEqual(getGeminiModelCandidates(''), DEFAULT_GEMINI_MODELS);
    assert.deepEqual(getGeminiModelCandidates('gemini-2.5-pro'), [
      'gemini-2.5-pro',
      ...DEFAULT_GEMINI_MODELS,
    ]);
    assert.deepEqual(getGeminiModelCandidates('gemini-2.0-flash'), [
      'gemini-2.0-flash',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
    ]);
  });

  it('normalizeGeminiHistory strips leading model, collapses consecutive roles, and drops trailing user turn', () => {
    const history = [
      { role: 'model', parts: [{ text: 'Olá inicial' }] },
      { role: 'user', parts: [{ text: 'Oi' }] },
      { role: 'user', parts: [{ text: 'Tudo bem?' }] },
      { role: 'model', parts: [{ text: 'Tudo ótimo!' }] },
      { role: 'user', parts: [{ text: 'Última sem resposta' }] },
    ];

    assert.deepEqual(normalizeGeminiHistory(history), [
      { role: 'user', parts: [{ text: 'Oi' }, { text: 'Tudo bem?' }] },
      { role: 'model', parts: [{ text: 'Tudo ótimo!' }] },
    ]);

    assert.deepEqual(
      normalizeGeminiHistory([{ role: 'user', parts: [{ text: 'Só usuário' }] }]),
      []
    );
  });

  it('detects model fallback and tool schema errors without falling back on invalid keys', () => {
    assert.equal(isModelFallbackError(new Error('404 models/gemini-2.0-flash is not found')), true);
    assert.equal(isModelFallbackError(new Error('429 RESOURCE_EXHAUSTED quota exceeded')), true);
    assert.equal(isModelFallbackError(new Error('API_KEY_INVALID: API key not valid')), false);
    assert.equal(isToolUnsupportedError(new Error('400 Invalid function declaration schema')), true);
    assert.equal(isToolUnsupportedError(new Error('API key not valid')), false);
  });

  it('formatGeminiError returns actionable Portuguese messages by error cause', () => {
    assert.match(formatGeminiError(null, false), /VITE_GEMINI_API_KEY não configurada/);
    assert.match(formatGeminiError(new Error('API_KEY_INVALID'), true), /inválida ou sem permissão/);
    assert.match(formatGeminiError(new Error('429 quota exceeded'), true), /Limite de requisições/);
    assert.match(formatGeminiError(new Error('404 model not found'), true), /Nenhum modelo Gemini/);
  });
});
