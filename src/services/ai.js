import { GoogleGenerativeAI } from "@google/generative-ai";
import { calculateBMR, normalizeMealMacros, sumMealTotals } from "../utils/nutrition";
import {
    AGENT_TOOL_DECLARATIONS,
    buildAgentContextSummary,
    buildAgentSystemInstruction,
    sanitizeAgentAction,
} from "../utils/nutritionKnowledge";
import { getLocalDateKey } from "../utils/date";
import {
    formatGeminiError,
    getGeminiModelCandidates,
    isModelFallbackError,
    isToolUnsupportedError,
    normalizeGeminiHistory,
} from "../utils/aiHelpers";

const API_KEY = typeof import.meta.env.VITE_GEMINI_API_KEY === "string"
    ? import.meta.env.VITE_GEMINI_API_KEY.trim()
    : "";
const CONFIGURED_MODEL = typeof import.meta.env.VITE_GEMINI_MODEL === "string"
    ? import.meta.env.VITE_GEMINI_MODEL.trim()
    : "";

export function isGeminiConfigured() {
    return Boolean(API_KEY && API_KEY !== "invalid_key");
}

if (!isGeminiConfigured()) {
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

async function runWithModelFallback(executor) {
    if (!isGeminiConfigured()) {
        throw new Error(formatGeminiError(null, false));
    }

    const candidates = getGeminiModelCandidates(CONFIGURED_MODEL);
    let lastError = null;

    for (let i = 0; i < candidates.length; i += 1) {
        const modelName = candidates[i];
        try {
            return await executor(modelName);
        } catch (error) {
            lastError = error;
            const hasNext = i < candidates.length - 1;
            if (hasNext && isModelFallbackError(error)) {
                console.warn(`Gemini model "${modelName}" failed (${error?.message}). Trying fallback...`);
                continue;
            }
            throw error;
        }
    }

    throw lastError;
}

/**
 * Analyzes food description and/or meal/nutrition-label image using Brazilian TACO/TBCA standards.
 */
export async function analyzeFood(description = "", imageData = null) {
    try {
        return await runWithModelFallback(async (modelName) => {
            const model = genAI.getGenerativeModel({ model: modelName });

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
        });
    } catch (error) {
        console.error("Gemini Analysis Error:", error);
        if (!isGeminiConfigured()) {
            throw new Error(formatGeminiError(error, false));
        }
        throw new Error("Não foi possível analisar o alimento.");
    }
}

/**
 * Specialized Goat Coach agent with native systemInstruction, 360-degree live context,
 * multimodal image input, and Gemini function calling for one-click app actions.
 */
export async function chatWithNutritionist(history, message, userContext, imageData = null) {
    try {
        const agentContext = buildAgentContextSummary(userContext || {});
        const systemInstruction = buildAgentSystemInstruction(agentContext);
        const normalizedHistory = normalizeGeminiHistory(history);

        const messageParts = imageData?.base64
            ? [
                  String(message || "").trim() ||
                      "Analise esta imagem considerando minhas metas e consumo de hoje.",
                  {
                      inlineData: {
                          data: imageData.base64,
                          mimeType: imageData.mimeType || "image/jpeg",
                      },
                  },
              ]
            : String(message || "").trim();

        const response = await runWithModelFallback(async (modelName) => {
            const sendWithConfig = async (useTools) => {
                const model = genAI.getGenerativeModel({
                    model: modelName,
                    systemInstruction,
                    ...(useTools ? { tools: [{ functionDeclarations: AGENT_TOOL_DECLARATIONS }] } : {}),
                });
                const chat = model.startChat({ history: normalizedHistory });
                const result = await chat.sendMessage(messageParts);
                return result.response;
            };

            try {
                return await sendWithConfig(true);
            } catch (err) {
                if (isToolUnsupportedError(err)) {
                    console.warn(`Model "${modelName}" rejected tools schema; retrying without tools.`);
                    return await sendWithConfig(false);
                }
                throw err;
            }
        });

        const todayKey = agentContext.todayKey || getLocalDateKey();
        const rawCalls =
            typeof response.functionCalls === "function" ? response.functionCalls() || [] : [];
        const actions = rawCalls
            .map((call) => sanitizeAgentAction(call, todayKey))
            .filter(Boolean);

        let text = "";
        try {
            text = response.text() || "";
        } catch {
            text = "";
        }

        if (!text.trim() && actions.length > 0) {
            const actionList = actions.map((a) => `- **${a.title}** (${a.summary})`).join("\n");
            text = `Preparei ${actions.length === 1 ? "esta ação" : "estas ações"} para você confirmar:\n\n${actionList}`;
        }

        return {
            text: text.trim() || "Entendido! Como posso ajudar com sua dieta agora?",
            actions,
        };
    } catch (error) {
        console.error("Gemini Chat Error:", error);
        throw new Error(formatGeminiError(error, isGeminiConfigured()));
    }
}

export async function generateMealPlan(macros, profile, preferences = "") {
    try {
        return await runWithModelFallback(async (modelName) => {
            const model = genAI.getGenerativeModel({ model: modelName });

            const goalLabel =
                profile?.dietBreakActive
                    ? "Diet Break (Manutenção)"
                    : profile?.goalType === "cut"
                      ? "Emagrecer"
                      : profile?.goalType === "bulk"
                        ? "Ganhar massa"
                        : "Manter peso";

            const calorieGoal =
                macros?.calories || profile?.targetCalories || profile?.tmb || 2000;

            const prompt = `
Você é um nutricionista especialista. Gere um cardápio diário completo para uma pessoa com as seguintes metas nutricionais:

- Calorias totais: ${calorieGoal} kcal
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
        });
    } catch (error) {
        console.error("Meal Plan Generation Error:", error);
        if (!isGeminiConfigured()) {
            throw new Error(formatGeminiError(error, false));
        }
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
