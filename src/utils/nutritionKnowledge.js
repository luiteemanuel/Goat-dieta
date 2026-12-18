import { getLocalDateKey } from './date.js';
import { normalizeMealMacros } from './nutrition.js';
import {
  calculateMovingAverage,
  buildMilestones,
  shouldSuggestRecalibration,
  detectPlateauAndDietBreak,
  calculateWeeklyCalorieBank,
} from './weightLoss.js';

export const NUTRITION_KNOWLEDGE_BASE = `
BASE DE CONHECIMENTO CLÍNICO-PRÁTICO (BRASIL / TACO-TBCA):
1. Referência Nutricional e Medidas Caseiras (cru vs. cozido):
   - Sempre diferencie alimento CRU de COZIDO/PRONTO. Se o usuário não especificar "cru", assuma pronto para consumo.
   - Referências TACO/TBCA aproximadas (por 100g):
     * Arroz branco cozido: ~128 kcal (28g C, 2.5g P) | Arroz cru: ~358 kcal
     * Feijão carioca cozido (só grãos/caldo padrão): ~76 kcal (14g C, 4.8g P, 8.5g Fib)
     * Peito de frango grelhado: ~159 kcal (32g P, 2.5g G) | Cru: ~119 kcal (22g P)
     * Patinho moído cozido/grelhado: ~219 kcal (35g P, 7g G)
     * Ovo inteiro cozido (1 un ~50g): ~72 kcal (6.3g P, 5g G) | Clara (1 un ~33g): ~17 kcal (3.6g P)
     * Pão francês (1 un ~50g): ~150 kcal (29g C, 4g P) | Tapioca (40g goma): ~96 kcal (24g C)
     * Aveia em flocos (30g / 2 col. sopa): ~118 kcal (20g C, 4.2g P, 3g Fib)
     * Banana prata (1 un ~65g): ~64 kcal (16g C, 1.3g Fib) | Maçã (130g): ~72 kcal (2.6g Fib)
     * Azeite / óleo (1 colher de sopa ~12ml): ~108 kcal (12g G) — principal fonte de "calorias ocultas" em saladas/refogados!

2. Hierarquia da Perda de Gordura Sustentável (-20 kg):
   - 1º Déficit calórico semanal consistente (vale mais a média da semana do que perfeição em um único dia).
   - 2º Proteína adequada (preserva massa magra e aumenta saciedade; calculada sobre peso-alvo/ajustado no sobrepeso).
   - 3º Fibras (25-35g/dia) e baixa densidade calórica (frutas, legumes, sopas, folhas, iogurte desnatado, ovos) para controlar a fome.
   - 4º Hidratação (35ml/kg), sono (7-8h) e NEAT (passos diários — 7.000 a 10.000 passos ajudam muito sem gerar fadiga de treino).
   - 5º Horário das refeições e suplementos (apenas ajuste fino).

3. Protocolos Práticos de Conduta:
   - Pós-exagero ("chutei o balde"): ZERO culpa e NUNCA prescreva jejum punitivo ou cardio extremo. Um dia isolado não estraga a semana; volte normalmente na próxima refeição ou sugira diluir suavemente 100-150 kcal/dia nos próximos dias se fizer sentido.
   - Fome noturna / beliscos: sugira opções de alto volume e baixa caloria que caibam EXATAMENTE nas calorias/macros restantes (ex.: iogurte natural desnatado + morango + chia; omelete de claras com legumes; gelatina zero + whey; pipoca sem óleo + maçã).
   - Platô real (peso estagnado >= 14 dias na média móvel): antes de cortar calorias, audite calorias ocultas (azeite, manteiga, café com açúcar, bebidas alcoólicas, porções no "olhômetro") e aderência dos check-ins. Se tudo estiver certo há 8+ semanas em déficit, considere um Diet Break de 7 dias em manutenção.
   - Equivalências proteicas práticas (~25-30g de proteína): ~100g frango grelhado ≈ ~90g patinho cozido ≈ ~125g tilápia ≈ 4 ovos inteiros (mais gordura) ≈ 2 ovos + 4 claras ≈ 1 scoop whey (30g) + 200ml iogurte desnatado ≈ 55g PTS hidratada.

4. Guardrails de Segurança Clínica:
   - Respeite o piso mínimo de 1200 kcal (mulheres) e 1500 kcal (homens). Nunca incentive dietas extremas, vômitos, laxantes ou restrições severas.
   - Para patologias (diabetes, doença renal, hipertensão, gestação, lactação, transtornos alimentares), oriente acompanhamento presencial com médico e nutricionista.
`.trim();

export const AGENT_TOOL_DECLARATIONS = [
  {
    name: 'log_meal',
    description:
      'Propõe registrar uma refeição no diário alimentar de hoje do usuário quando ele relatar o que comeu ou pedir para lançar uma refeição.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Nome curto da refeição/alimento.' },
        amount: { type: 'STRING', description: 'Porção estimada (ex: "2 ovos + 1 pão francês").' },
        time: { type: 'STRING', description: 'Horário no formato HH:MM.' },
        calories: { type: 'NUMBER', description: 'Calorias totais estimadas (kcal).' },
        protein: { type: 'NUMBER', description: 'Proteínas estimadas em gramas.' },
        carbs: { type: 'NUMBER', description: 'Carboidratos estimados em gramas.' },
        fat: { type: 'NUMBER', description: 'Gorduras estimadas em gramas.' },
        fiber: { type: 'NUMBER', description: 'Fibras estimadas em gramas.' },
      },
      required: ['name', 'calories', 'protein', 'carbs', 'fat'],
    },
  },
  {
    name: 'log_water',
    description:
      'Propõe adicionar consumo de água (em ml) ao registro de hidratação de hoje quando o usuário mencionar ter bebido água.',
    parameters: {
      type: 'OBJECT',
      properties: {
        deltaMl: { type: 'NUMBER', description: 'Quantidade de água em ml para adicionar (ex: 250, 500).' },
      },
      required: ['deltaMl'],
    },
  },
  {
    name: 'log_weight',
    description:
      'Propõe registrar uma nova pesagem (e medida opcional de cintura) quando o usuário informar seu peso atual.',
    parameters: {
      type: 'OBJECT',
      properties: {
        weight: { type: 'NUMBER', description: 'Peso em kg (ex: 97.4).' },
        waistCm: { type: 'NUMBER', description: 'Circunferência abdominal opcional em cm.' },
        note: { type: 'STRING', description: 'Observação opcional sobre a pesagem.' },
      },
      required: ['weight'],
    },
  },
  {
    name: 'plan_event',
    description:
      'Propõe configurar um evento/churrasco no Banco Semanal de Calorias para redistribuir calorias nos demais dias da semana.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Nome do evento (ex: "Churrasco sábado").' },
        dateKey: { type: 'STRING', description: 'Data do evento no formato YYYY-MM-DD dentro da semana atual.' },
        extraCalories: { type: 'NUMBER', description: 'Calorias extras estimadas para o evento (ex: 750).' },
      },
      required: ['name', 'dateKey', 'extraCalories'],
    },
  },
  {
    name: 'toggle_diet_break',
    description:
      'Propõe ativar ou desativar o modo Diet Break (pausa em calorias de manutenção) por alguns dias, útil após 8+ semanas em déficit ou fadiga.',
    parameters: {
      type: 'OBJECT',
      properties: {
        active: { type: 'BOOLEAN', description: 'true para ativar Diet Break, false para desativar.' },
        days: { type: 'NUMBER', description: 'Duração sugerida em dias (padrão 7).' },
      },
      required: ['active'],
    },
  },
  {
    name: 'save_diet_preferences',
    description:
      'Propõe salvar preferências alimentares, restrições, alergias, horários de treino ou orçamento na memória persistente do agente.',
    parameters: {
      type: 'OBJECT',
      properties: {
        preferencesText: {
          type: 'STRING',
          description: 'Resumo claro e conciso das preferências/restrições do usuário para lembrar sempre.',
        },
      },
      required: ['preferencesText'],
    },
  },
];

function toNum(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Builds a complete, null-safe 360-degree summary of the user's diet state.
 * Idempotent: if called with an already-built summary object, returns it intact.
 */
export function buildAgentContextSummary(input = {}) {
  if (
    input &&
    typeof input === 'object' &&
    input.goals &&
    input.consumed &&
    input.remaining &&
    input.weightStats &&
    input.weeklyBank
  ) {
    return input;
  }

  const {
    profile = {},
    goals = {},
    todayLog = {},
    weekLogs = {},
    weekDateKeys = [],
    weights = [],
    checkIns = [],
    plannedEvent = null,
    savedMealPlan = null,
    agentMemory = '',
    todayKey = getLocalDateKey(),
  } = input || {};
  const safeProfile = profile && typeof profile === 'object' ? profile : {};
  const safeGoals = goals && typeof goals === 'object' ? goals : {};
  const safeLog = todayLog && typeof todayLog === 'object' ? todayLog : {};
  const totals = safeLog.totals && typeof safeLog.totals === 'object' ? safeLog.totals : {};
  const entries = Array.isArray(safeLog.entries) ? safeLog.entries : [];

  const goalCalories =
    toNum(safeGoals.calories, 0) ||
    toNum(safeProfile.targetCalories, 0) ||
    toNum(safeProfile.tmb, 0) ||
    2000;
  const goalProtein = toNum(safeGoals.protein, 0) || 150;
  const goalCarbs = toNum(safeGoals.carbs, 0) || 200;
  const goalFat = toNum(safeGoals.fat, 0) || 60;
  const goalFiber = toNum(safeGoals.fiber, 0) || 28;
  const goalWaterMl = toNum(safeGoals.waterMl, 0) || 2500;

  const consumed = {
    calories: Math.max(0, Math.round(toNum(totals.calories, 0))),
    protein: Math.max(0, Math.round(toNum(totals.protein, 0))),
    carbs: Math.max(0, Math.round(toNum(totals.carbs, 0))),
    fat: Math.max(0, Math.round(toNum(totals.fat, 0))),
    fiber: Math.max(0, Math.round(toNum(totals.fiber, 0))),
    waterMl: Math.max(0, Math.round(toNum(safeLog.waterMl, 0))),
    steps: Math.max(0, Math.round(toNum(safeLog.steps, 0))),
  };

  const remaining = {
    calories: Math.max(0, goalCalories - consumed.calories),
    protein: Math.max(0, goalProtein - consumed.protein),
    carbs: Math.max(0, goalCarbs - consumed.carbs),
    fat: Math.max(0, goalFat - consumed.fat),
    fiber: Math.max(0, goalFiber - consumed.fiber),
    waterMl: Math.max(0, goalWaterMl - consumed.waterMl),
  };

  const normalizedGoals = {
    calories: goalCalories,
    protein: goalProtein,
    carbs: goalCarbs,
    fat: goalFat,
    fiber: goalFiber,
    waterMl: goalWaterMl,
  };

  const weeklyBank = calculateWeeklyCalorieBank({
    dailyGoal: goalCalories,
    weekLogs: weekLogs && typeof weekLogs === 'object' ? weekLogs : {},
    weekDateKeys: Array.isArray(weekDateKeys) ? weekDateKeys : [],
    plannedEvent,
    todayKey,
  });

  const averagedWeights = calculateMovingAverage(weights, 7);
  const latestWeightEntry = averagedWeights.length > 0 ? averagedWeights[averagedWeights.length - 1] : null;
  const currentWeight =
    latestWeightEntry?.weight ||
    (toNum(safeProfile.weight, 0) > 0 ? toNum(safeProfile.weight, 0) : null);
  const startWeight =
    toNum(safeProfile.startWeight, 0) > 0
      ? toNum(safeProfile.startWeight, 0)
      : averagedWeights[0]?.weight || currentWeight;
  const targetWeight =
    toNum(safeProfile.targetWeight, 0) > 0 ? toNum(safeProfile.targetWeight, 0) : null;
  const lastCalibratedWeight =
    toNum(safeProfile.lastCalibratedWeight, 0) > 0
      ? toNum(safeProfile.lastCalibratedWeight, 0)
      : startWeight;

  const milestones =
    startWeight && currentWeight && targetWeight && startWeight > targetWeight
      ? buildMilestones({ startWeight, currentWeight, targetWeight, stepKg: 2 })
      : null;

  const recalibration =
    lastCalibratedWeight && currentWeight
      ? shouldSuggestRecalibration({ lastCalibratedWeight, currentWeight, thresholdKg: 5 })
      : { needed: false, deltaKg: 0 };

  const plateauStatus = detectPlateauAndDietBreak({
    weightEntries: weights,
    checkIns,
    dietStartDate: safeProfile.dietStartDate,
    dietBreakActive: Boolean(safeProfile.dietBreakActive),
    todayKey,
  });

  const sortedCheckIns = (Array.isArray(checkIns) ? checkIns : [])
    .filter((c) => c && typeof c.date === 'string')
    .sort((a, b) => b.date.localeCompare(a.date));
  const recentCheckIn = sortedCheckIns[0] || null;

  const savedMealPlanSummary =
    savedMealPlan && Array.isArray(savedMealPlan.meals) && savedMealPlan.meals.length > 0
      ? savedMealPlan.meals.map((m) => ({
          meal: m.meal,
          time: m.time || '',
          calories: m.macros?.calories || 0,
          foods: Array.isArray(m.foods) ? m.foods.map((f) => `${f.name} (${f.amount})`) : [],
        }))
      : [];

  return {
    todayKey,
    profile: safeProfile,
    goals: normalizedGoals,
    consumed,
    remaining,
    entries,
    weeklyBank,
    plannedEvent: plannedEvent || null,
    weightStats: {
      currentWeight,
      startWeight,
      targetWeight,
      avg7d: latestWeightEntry?.avg7d || null,
      entriesCount: averagedWeights.length,
      milestones,
      recalibration,
      plateauStatus,
    },
    recentCheckIn,
    savedMealPlanSummary,
    agentMemory: String(agentMemory || '').trim(),
  };
}

function formatGoalDescription(profile = {}) {
  if (profile.dietBreakActive) {
    return `Diet Break ativo (manutenção temporária${profile.dietBreakUntil ? ` até ${profile.dietBreakUntil}` : ''})`;
  }
  if (profile.goalType === 'cut') {
    return `Emagrecimento (déficit de ${profile.deficitPercent || 20}%)`;
  }
  if (profile.goalType === 'bulk') {
    return 'Ganho de massa muscular (+300 kcal)';
  }
  return 'Manutenção de peso';
}

/**
 * Generates the rich native Gemini systemInstruction combining diet science + live user telemetry.
 */
export function buildAgentSystemInstruction(agentContext = {}) {
  const ctx = agentContext?.goals ? agentContext : buildAgentContextSummary(agentContext);
  const { profile, goals, consumed, remaining, entries, weeklyBank, plannedEvent, weightStats, recentCheckIn, savedMealPlanSummary, agentMemory, todayKey } = ctx;

  const mealsText =
    entries.length > 0
      ? entries
          .map(
            (e) =>
              `  - ${e.time || '--:--'} | ${e.name} (${e.amount || '1 porção'}): ${e.macros?.calories || 0} kcal (P:${e.macros?.protein || 0}g C:${e.macros?.carbs || 0}g G:${e.macros?.fat || 0}g Fib:${e.macros?.fiber || 0}g)`
          )
          .join('\n')
      : '  - Nenhuma refeição registrada hoje ainda.';

  const planText =
    savedMealPlanSummary.length > 0
      ? savedMealPlanSummary
          .map((m) => `  - ${m.meal} (${m.time || '--:--'}, ${m.calories} kcal): ${m.foods.join(', ')}`)
          .join('\n')
      : '  - Nenhum cardápio salvo atualmente.';

  const weightSummaryLines = [
    `  - Peso atual: ${weightStats.currentWeight ?? 'não informado'} kg | Peso alvo: ${weightStats.targetWeight ?? 'não definido'} kg | Média móvel 7d: ${weightStats.avg7d ?? 'sem histórico suficiente'} kg`,
  ];
  if (weightStats.milestones) {
    weightSummaryLines.push(
      `  - Progresso da jornada: ${weightStats.milestones.lostKg} kg perdidos (${weightStats.milestones.progressPercent}% da meta), faltam ${weightStats.milestones.remainingKg} kg.`
    );
  }
  if (weightStats.recalibration?.needed) {
    weightSummaryLines.push(
      `  - ALERTA DE RECALIBRAÇÃO: usuário perdeu ${weightStats.recalibration.deltaKg} kg desde a última calibração de metas.`
    );
  }
  if (weightStats.plateauStatus?.plateau) {
    weightSummaryLines.push(
      `  - ALERTA DE PLATÔ: média móvel estável nos últimos 14 dias (${weightStats.plateauStatus.weightDelta14d} kg) com boa aderência.`
    );
  }
  if (weightStats.plateauStatus?.dietBreakRecommended) {
    weightSummaryLines.push(
      `  - ALERTA DE DIET BREAK: ${weightStats.plateauStatus.weeksInDeficit} semanas em déficit contínuo; considerar Diet Break de 7 dias.`
    );
  }

  const checkInText = recentCheckIn
    ? `Último check-in (${recentCheckIn.date}): fome ${recentCheckIn.hunger}/5, energia ${recentCheckIn.energy}/5, aderência ${recentCheckIn.adherence}%.${recentCheckIn.notes ? ` Nota: "${recentCheckIn.notes}"` : ''}`
    : 'Nenhum check-in semanal registrado ainda.';

  const eventText = plannedEvent
    ? `Evento planejado: "${plannedEvent.name}" em ${plannedEvent.dateKey} (+${plannedEvent.extraCalories} kcal; dias normais ajustados para ${weeklyBank.adjustedRegularDayGoal} kcal, dia do evento ${weeklyBank.eventDayGoal} kcal).`
    : 'Nenhum evento planejado esta semana.';

  return `
Você é o **Goat Coach**, agente especialista em nutrição prática, emagrecimento sustentável e adesão alimentar do app Goat Dieta.
Responda sempre em português do Brasil, de forma objetiva, acolhedora, baseada em evidências e sem terrorismo nutricional.

${NUTRITION_KNOWLEDGE_BASE}

CONTEXTO AO VIVO DO USUÁRIO (Data local: ${todayKey}):
- Nome: ${profile.name || 'Usuário'} | Sexo: ${profile.gender === 'female' ? 'Feminino' : 'Masculino'} | Idade: ${profile.age || '?'} anos | Altura: ${profile.height || '?'} cm
- TMB: ${profile.basal || '?'} kcal | Meta diária base: ${goals.calories} kcal | Estratégia: ${formatGoalDescription(profile)}
- Memória / Preferências salvas do usuário: ${agentMemory || 'Nenhuma preferência salva ainda.'}

CONSUMO DE HOJE VS METAS:
- Calorias: ${consumed.calories} / ${goals.calories} kcal (Restam: ${remaining.calories} kcal)
- Proteína: ${consumed.protein} / ${goals.protein} g (Restam: ${remaining.protein} g)
- Carboidratos: ${consumed.carbs} / ${goals.carbs} g (Restam: ${remaining.carbs} g)
- Gorduras: ${consumed.fat} / ${goals.fat} g (Restam: ${remaining.fat} g)
- Fibras: ${consumed.fiber} / ${goals.fiber} g (Restam: ${remaining.fiber} g)
- Água hoje: ${consumed.waterMl} / ${goals.waterMl} ml (Restam: ${remaining.waterMl} ml) | Passos (NEAT) hoje: ${consumed.steps}

REFEIÇÕES REGISTRADAS HOJE:
${mealsText}

BANCO SEMANAL DE CALORIAS:
- Orçamento semanal: ${weeklyBank.weeklyBudget} kcal | Consumido na semana: ${weeklyBank.weeklyConsumed} kcal | Saldo restante: ${weeklyBank.weeklyRemaining} kcal (média de ${weeklyBank.avgRemainingPerDay} kcal/dia nos ${weeklyBank.remainingDaysCount} dias restantes).
- ${eventText}

EVOLUÇÃO DE PESO & CHECK-IN:
${weightSummaryLines.join('\n')}
- ${checkInText}

CARDÁPIO SALVO ATUAL:
${planText}

REGRAS DE USO DAS FERRAMENTAS (AÇÕES):
- Você tem ferramentas para propor ações reais no app (o usuário confirmará com 1 clique):
  1. Se o usuário disser o que comeu ou pedir para registrar uma refeição (ou enviar foto de comida/rótulo pedindo lançamento), chame \`log_meal\` com estimativa TACO/TBCA realista.
  2. Se o usuário disser que bebeu água, chame \`log_water\`.
  3. Se o usuário informar seu peso hoje na balança, chame \`log_weight\`.
  4. Se o usuário pedir para reservar/compensar calorias de um evento/churrasco na semana, chame \`plan_event\`.
  5. Se o usuário aceitar ou pedir um Diet Break (ou encerrar o Diet Break), chame \`toggle_diet_break\`.
  6. Se o usuário informar uma preferência alimentar, restrição, alergia ou rotina fixa para lembrar no futuro, chame \`save_diet_preferences\`.
- Nunca invente dados que contradigam os números acima. Ao sugerir lanches/refeições, ajuste as quantidades para caberem nos macros e calorias restantes de hoje.
- Formate respostas com Markdown limpo (listas curtas e negrito para facilitar leitura no celular).
`.trim();
}

/**
 * Validates and normalizes a Gemini functionCall into a UI-ready pending action card.
 */
export function sanitizeAgentAction(functionCall, todayKey = getLocalDateKey()) {
  if (!functionCall || typeof functionCall.name !== 'string') return null;
  const name = functionCall.name.trim();
  const args = functionCall.args && typeof functionCall.args === 'object' ? functionCall.args : {};
  const id = `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  if (name === 'log_meal') {
    const mealName = String(args.name || '').trim();
    if (!mealName) return null;
    const normalized = normalizeMealMacros({
      calories: args.calories,
      protein: args.protein,
      carbs: args.carbs,
      fat: args.fat,
      fiber: args.fiber,
    });
    const rawTime = String(args.time || '').trim();
    const validTime = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : '12:00';
    const amount = String(args.amount || '1 porção').trim() || '1 porção';

    return {
      id,
      type: 'log_meal',
      title: `Registrar refeição: ${mealName}`,
      summary: `${amount} • ${normalized.calories} kcal (P: ${normalized.protein}g • C: ${normalized.carbs}g • G: ${normalized.fat}g • Fib: ${normalized.fiber}g)`,
      payload: {
        name: mealName,
        amount,
        time: validTime,
        macros: {
          calories: normalized.calories,
          protein: normalized.protein,
          carbs: normalized.carbs,
          fat: normalized.fat,
          fiber: normalized.fiber,
        },
      },
      status: 'pending',
    };
  }

  if (name === 'log_water') {
    const rawMl = Math.round(Number(args.deltaMl));
    if (!Number.isFinite(rawMl) || rawMl <= 0) return null;
    const deltaMl = Math.min(3000, Math.max(50, rawMl));
    return {
      id,
      type: 'log_water',
      title: `Registrar +${deltaMl} ml de água`,
      summary: `Adiciona ${deltaMl} ml ao seu consumo de hidratação de hoje.`,
      payload: { deltaMl },
      status: 'pending',
    };
  }

  if (name === 'log_weight') {
    const weight = Number(args.weight);
    if (!Number.isFinite(weight) || weight < 30 || weight > 350) return null;
    const cleanWeight = Number(weight.toFixed(1));
    const waistRaw = args.waistCm === undefined || args.waistCm === null ? NaN : Number(args.waistCm);
    const waistCm =
      Number.isFinite(waistRaw) && waistRaw >= 40 && waistRaw <= 220
        ? Number(waistRaw.toFixed(1))
        : null;
    const note = String(args.note || '').trim().slice(0, 200);

    return {
      id,
      type: 'log_weight',
      title: `Registrar pesagem: ${cleanWeight} kg`,
      summary: waistCm
        ? `Peso ${cleanWeight} kg e cintura ${waistCm} cm em ${todayKey}.`
        : `Peso ${cleanWeight} kg em ${todayKey}.`,
      payload: {
        date: todayKey,
        weight: cleanWeight,
        waistCm,
        note,
      },
      status: 'pending',
    };
  }

  if (name === 'plan_event') {
    const eventName = String(args.name || '').trim();
    const extraRaw = Math.round(Number(args.extraCalories));
    if (!eventName || !Number.isFinite(extraRaw) || extraRaw < 100) return null;
    const extraCalories = Math.min(3000, extraRaw);
    const dateKey =
      typeof args.dateKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.dateKey.trim())
        ? args.dateKey.trim()
        : todayKey;

    return {
      id,
      type: 'plan_event',
      title: `Planejar evento: ${eventName}`,
      summary: `Reserva +${extraCalories} kcal para ${dateKey} e redistribui na semana.`,
      payload: {
        name: eventName.slice(0, 80),
        dateKey,
        extraCalories,
      },
      status: 'pending',
    };
  }

  if (name === 'toggle_diet_break') {
    if (typeof args.active !== 'boolean') return null;
    const rawDays = Math.round(Number(args.days));
    const days = Number.isFinite(rawDays) ? Math.min(14, Math.max(3, rawDays)) : 7;
    return {
      id,
      type: 'toggle_diet_break',
      title: args.active ? `Ativar Diet Break (${days} dias)` : 'Desativar Diet Break',
      summary: args.active
        ? `Ajusta temporariamente sua meta calórica para manutenção por ${days} dias.`
        : 'Retorna suas calorias para a meta de déficit configurada.',
      payload: {
        active: args.active,
        days,
      },
      status: 'pending',
    };
  }

  if (name === 'save_diet_preferences') {
    const preferencesText = String(args.preferencesText || '').trim().slice(0, 500);
    if (!preferencesText) return null;
    return {
      id,
      type: 'save_diet_preferences',
      title: 'Salvar preferência na memória',
      summary: preferencesText,
      payload: { preferencesText },
      status: 'pending',
    };
  }

  return null;
}
