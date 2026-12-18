import { GoogleGenerativeAI } from "@google/generative-ai";
import { calculateBMR, normalizeMealMacros, sumMealTotals } from "../utils/nutrition";

const API_KEY = import.meta.env.VITE_GEMINI_API_KEY;

if (!API_KEY) {
    console.warn("VITE_GEMINI_API_KEY is missing in environment variables. AI features require a valid key.");
}

export const genAI = new GoogleGenerativeAI(API_KEY || "invalid_key");

function parseJsonResponse(text) {
    const jsonString = String(text || "")
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim();
    return JSON.parse(jsonString);
}

/**
 * Analyzes food description and/or meal/nutrition-label image using Brazilian TACO/TBCA standards.
 */
export async function analyzeFood(description = "", imageData = null) {
    try {
        const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });

        const prompt = `
      Analise o alimento, refeição ou rótulo nutricional abaixo (texto e/ou imagem) e retorne uma estimativa nutricional precisa em formato JSON.
      Use como referência principal a Tabela TACO/TBCA (Brasil).
      Atenção à distinção entre alimento CRU e COZIDO/PRONTO PARA CONSUMO: se o usuário não especificar "cru", assuma preparo padrão pronto para consumo (ex: arroz cozido, frango grelhado).
      Descrição do usuário: "${description || "Analisar alimento/rótulo na imagem"}"

      Retorne APENAS o JSON no seguinte formato, sem markdown ou explicações adicionais:
      {
        "name": "Nome curto e claro do prato",
        "calories": 0,
        "protein": 0,
        "carbs": 0,
        "fat": 0,
        "fiber": 0,
        "amount": "Tamanho da porção estimada (ex: 1 prato, 200g)"
      }
    `;

        const contentParts = imageData?.base64
            ? [
                  prompt,
                  {
                      inlineData: {
                          data: imageData.base64,
                          mimeType: imageData.mimeType || "image/jpeg",
                      },
                  },
              ]
            : prompt;

        const result = await model.generateContent(contentParts);
        const response = await result.response;
        const parsed = parseJsonResponse(response.text());
        const normalized = normalizeMealMacros(parsed);

        return {
            name: parsed.name || description || "Refeição analisada",
            amount: parsed.amount || "1 porção",
            calories: normalized.calories,
            protein: normalized.protein,
            carbs: normalized.carbs,
            fat: normalized.fat,
            fiber: normalized.fiber,
            calorieWarning: normalized.calorieWarning,
        };
    } catch (error) {
        console.error("Gemini Analysis Error:", error);
        throw new Error("Não foi possível analisar o alimento.");
    }
}

function translateGoal(profile = {}) {
    if (profile.dietBreakActive) return "Diet Break (Manutenção temporária para recuperação metabólica)";
    if (profile.goalType === "cut") return `Emagrecimento (Déficit de ${profile.deficitPercent || 20}%)`;
    if (profile.goalType === "bulk") return "Ganho de massa muscular (Superávit)";
    return "Manutenção de peso";
}

export async function chatWithNutritionist(history, message, userContext) {
    try {
        const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });

        const profile = userContext?.profile || {};
        const goals = userContext?.goals || {};
        const consumed = userContext?.consumed || {};
        const entries = Array.isArray(userContext?.entries) ? userContext.entries : [];

        const goalCalories = Number(goals.calories || profile.targetCalories || profile.tmb || 2000) || 2000;
        const goalProtein = Number(goals.protein || 150) || 150;
        const goalCarbs = Number(goals.carbs || 200) || 200;
        const goalFat = Number(goals.fat || 60) || 60;
        const goalFiber = Number(goals.fiber || 28) || 28;

        const calsConsumed = Number(consumed.calories || 0);
        const pConsumed = Number(consumed.protein || 0);
        const cConsumed = Number(consumed.carbs || 0);
        const fConsumed = Number(consumed.fat || 0);
        const fibConsumed = Number(consumed.fiber || 0);

        const remaining = {
            calories: Math.max(0, goalCalories - calsConsumed),
            protein: Math.max(0, goalProtein - pConsumed),
            carbs: Math.max(0, goalCarbs - cConsumed),
            fat: Math.max(0, goalFat - fConsumed),
            fiber: Math.max(0, goalFiber - fibConsumed),
        };

        const mealsSummary =
            entries.length > 0
                ? entries
                      .map(
                          (e) =>
                              `- ${e.time || "--:--"} | ${e.name} (${e.amount || "1 porção"}): ${e.macros?.calories || 0} kcal (P:${e.macros?.protein || 0}g C:${e.macros?.carbs || 0}g G:${e.macros?.fat || 0}g Fib:${e.macros?.fiber || 0}g)`
                      )
                      .join("\n")
                : "Nenhuma refeição registrada hoje ainda.";

        const systemInstruction = `
      Você é um nutricionista IA experiente, empático e baseado em evidências (focado em sustentabilidade para perda de peso).

      Dados do usuário:
      - Peso atual: ${profile.weight || "?"} kg | Peso alvo: ${profile.targetWeight || "não definido"} kg
      - TMB: ${profile.basal || "?"} kcal | Meta calórica diária: ${goalCalories} kcal
      - Objetivo: ${translateGoal(profile)}

      Consumo de Hoje vs Metas:
      - Calorias: ${calsConsumed} / ${goalCalories} kcal (Restam: ${remaining.calories} kcal)
      - Proteína: ${pConsumed} / ${goalProtein} g (Restam: ${remaining.protein} g)
      - Carboidratos: ${cConsumed} / ${goalCarbs} g (Restam: ${remaining.carbs} g)
      - Gorduras: ${fConsumed} / ${goalFat} g (Restam: ${remaining.fat} g)
      - Fibras: ${fibConsumed} / ${goalFiber} g (Restam: ${remaining.fiber} g)

      Refeições já registradas hoje:
      ${mealsSummary}

      Instruções:
      - Responda em português do Brasil de forma concisa, prática e motivadora.
      - Quando o usuário pedir sugestões de lanches ou receitas ou relatar fome, priorize alimentos com alta saciedade (proteína magra e fibras) que caibam exatamente nos macros restantes acima.
    `;

        const chat = model.startChat({
            history: [
                {
                    role: "user",
                    parts: [{ text: systemInstruction }],
                },
                {
                    role: "model",
                    parts: [{ text: "Entendido. Tenho todo o seu contexto nutricional de hoje. Como posso ajudar?" }],
                },
                ...(Array.isArray(history) ? history : []),
            ],
        });

        const result = await chat.sendMessage(message);
        const response = await result.response;
        return response.text();
    } catch (error) {
        console.error("Gemini Chat Error:", error);
        throw new Error("Erro ao conectar com o assistente.");
    }
}

export async function generateMealPlan(macros, profile, preferences = "") {
    try {
        const model = genAI.getGenerativeModel({ model: "gemini-2.0-flash" });

        const goalLabel =
            profile?.dietBreakActive
                ? "Diet Break (Manutenção)"
                : profile?.goalType === "cut"
                  ? "Emagrecer"
                  : profile?.goalType === "bulk"
                    ? "Ganhar massa"
                    : "Manter peso";

        const prompt = `
Você é um nutricionista especialista. Gere um cardápio diário completo para uma pessoa com as seguintes metas nutricionais:

- Calorias totais: ${macros?.calories || profile?.targetCalories || profile?.tmb || 2000} kcal
- Proteína: ${macros?.protein || 150}g
- Carboidratos: ${macros?.carbs || 200}g
- Gorduras: ${macros?.fat || 60}g
- Fibras: ${macros?.fiber || 28}g
- Peso: ${profile?.weight || "?"} kg
- Objetivo: ${goalLabel}
${preferences ? `- Preferências/Restrições: ${preferences}` : ""}

Distribua as calorias em 5 refeições: Café da Manhã, Lanche da Manhã, Almoço, Lanche da Tarde, Jantar.
Cada refeição deve ter alimentos práticos, acessíveis, ricos em saciedade e comuns no Brasil (referência TACO/TBCA).

Retorne APENAS o JSON no seguinte formato, sem markdown ou explicações:
{
  "meals": [
    {
      "meal": "Café da Manhã",
      "emoji": "🌅",
      "time": "07:00",
      "foods": [
        { "name": "Nome do alimento", "amount": "quantidade (ex: 2 ovos, 200ml, 40g)" }
      ],
      "macros": {
        "calories": 0,
        "protein": 0,
        "carbs": 0,
        "fat": 0,
        "fiber": 0
      }
    }
  ],
  "tip": "Uma dica nutricional curta e motivadora relacionada ao cardápio"
}
        `;

        const result = await model.generateContent(prompt);
        const response = await result.response;
        const parsed = parseJsonResponse(response.text());

        const meals = (Array.isArray(parsed.meals) ? parsed.meals : []).map((m) => ({
            ...m,
            foods: Array.isArray(m.foods) ? m.foods : [],
            macros: normalizeMealMacros(m.macros || {}),
        }));

        // Compute totals deterministically in JS rather than trusting LLM arithmetic
        const totals = sumMealTotals(meals);

        return {
            meals,
            totals,
            tip: parsed.tip || "",
        };
    } catch (error) {
        console.error("Meal Plan Generation Error:", error);
        throw new Error("Não foi possível gerar o cardápio. Tente novamente.");
    }
}

export async function calculateNutritionalProfile(userData) {
    const { bmr, formula } = calculateBMR({
        weight: userData?.weight,
        height: userData?.height,
        age: userData?.age,
        gender: userData?.gender || "male",
        bodyFatPercent: userData?.bodyFatPercent,
    });

    return {
        tmb: bmr,
        explanation:
            formula === "katch-mcardle"
                ? "Calculado localmente pela fórmula de Katch-McArdle (baseada em massa magra)."
                : "Calculado localmente pela fórmula de Mifflin-St Jeor.",
    };
}
