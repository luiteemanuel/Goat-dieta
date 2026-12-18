/**
 * Builds a categorized shopping list from an AI-generated meal plan.
 */

function normalizeKey(str = '') {
  return String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function categorizeIngredient(name = '') {
  const n = normalizeKey(name);

  if (
    /(frango|peito|carne|patinho|bife|peixe|tilapia|salmao|atum|sardinha|whey|proteina|lombo|peru|camarao)/.test(
      n
    )
  ) {
    return 'Proteínas';
  }
  if (
    /(ovo|ovos|leite|iogurte|queijo|requeijao|ricota|cottage|manteiga|creme de leite)/.test(n)
  ) {
    return 'Laticínios e Ovos';
  }
  if (
    /(arroz|feijao|aveia|pao|tapioca|batata|mandioca|macarrao|cuscuz|granola|torrada|milho|quinoa)/.test(
      n
    )
  ) {
    return 'Grãos e Carboidratos';
  }
  if (
    /(banana|maca|mamao|morango|laranja|limao|abacate|salada|alface|tomate|brocolis|cenoura|legume|cebola|alho|espinafre|couve|fruta|melancia|abacaxi|uva|pera)/.test(
      n
    )
  ) {
    return 'Hortifruti';
  }
  return 'Outros';
}

function parseAmount(amountStr = '') {
  const clean = String(amountStr).trim();
  const match = /^(\d+(?:[.,]\d+)?)\s*(.*)$/.exec(clean);
  if (!match) return null;
  const qty = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const unit = match[2].trim();
  return { qty, unit };
}

function formatScaledUnit(totalQty, unit = '') {
  const lowerUnit = unit.toLowerCase();
  if ((lowerUnit === 'g' || lowerUnit === 'gr' || lowerUnit === 'gramas') && totalQty >= 1000) {
    return `${(totalQty / 1000).toFixed(2).replace(/\.?0+$/, '')} kg`;
  }
  if (lowerUnit === 'ml' && totalQty >= 1000) {
    return `${(totalQty / 1000).toFixed(2).replace(/\.?0+$/, '')} L`;
  }
  const formattedQty = Number.isInteger(totalQty)
    ? String(totalQty)
    : totalQty.toFixed(1).replace(/\.0$/, '');
  return unit ? `${formattedQty} ${unit}`.trim() : formattedQty;
}

/**
 * Aggregates meal plan foods across N days into a categorized shopping checklist.
 * @param {object} mealPlan
 * @param {number} [days=7]
 */
export function buildShoppingListFromMealPlan(mealPlan, days = 7) {
  const numDays = Math.max(1, Math.round(Number(days) || 7));
  const meals = Array.isArray(mealPlan?.meals) ? mealPlan.meals : [];
  const grouped = new Map();

  for (const meal of meals) {
    const foods = Array.isArray(meal?.foods) ? meal.foods : [];
    for (const food of foods) {
      const rawName = String(food?.name || '').trim();
      if (!rawName) continue;
      const key = normalizeKey(rawName);
      const parsed = parseAmount(food?.amount || '');

      if (!grouped.has(key)) {
        grouped.set(key, {
          id: key.replace(/\s+/g, '-') || `item-${grouped.size + 1}`,
          name: rawName,
          occurrences: 0,
          parsedEntries: [],
          rawAmounts: [],
          category: categorizeIngredient(rawName),
        });
      }

      const bucket = grouped.get(key);
      bucket.occurrences += 1;
      if (parsed) {
        bucket.parsedEntries.push(parsed);
      } else if (food?.amount) {
        bucket.rawAmounts.push(String(food.amount).trim());
      }
    }
  }

  const items = [];
  for (const bucket of grouped.values()) {
    let amountLabel = '';

    if (bucket.parsedEntries.length > 0 && bucket.rawAmounts.length === 0) {
      const unitSet = new Set(bucket.parsedEntries.map((p) => p.unit.toLowerCase()));
      if (unitSet.size === 1) {
        const sumQty = bucket.parsedEntries.reduce((acc, p) => acc + p.qty, 0);
        const totalForDays = sumQty * numDays;
        amountLabel = formatScaledUnit(totalForDays, bucket.parsedEntries[0].unit);
      } else {
        const parts = bucket.parsedEntries.map((p) => formatScaledUnit(p.qty * numDays, p.unit));
        amountLabel = parts.join(' + ');
      }
    } else if (bucket.rawAmounts.length > 0 && bucket.parsedEntries.length === 0) {
      amountLabel = `${bucket.rawAmounts[0]} (x${bucket.occurrences * numDays})`;
    } else if (bucket.parsedEntries.length > 0) {
      const parts = [
        ...bucket.parsedEntries.map((p) => formatScaledUnit(p.qty * numDays, p.unit)),
        ...bucket.rawAmounts,
      ];
      amountLabel = parts.join(' + ');
    } else {
      amountLabel = `${bucket.occurrences * numDays} porções`;
    }

    items.push({
      id: bucket.id,
      name: bucket.name,
      amount: amountLabel,
      occurrences: bucket.occurrences,
      category: bucket.category,
      checked: false,
    });
  }

  const categoryOrder = [
    'Proteínas',
    'Laticínios e Ovos',
    'Grãos e Carboidratos',
    'Hortifruti',
    'Outros',
  ];

  items.sort((a, b) => {
    const catDiff = categoryOrder.indexOf(a.category) - categoryOrder.indexOf(b.category);
    if (catDiff !== 0) return catDiff;
    return a.name.localeCompare(b.name, 'pt-BR');
  });

  return {
    days: numDays,
    items,
    generatedAt: new Date().toISOString(),
  };
}
