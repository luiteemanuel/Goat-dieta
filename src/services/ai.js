import { GoogleGenerativeAI } from "@google/generative-ai";
import { calculateBMR, normalizeMealMacros, sumMealTotals } from "../utils/nutrition";
import {
    AGENT_TOOL_DECLARATIONS,
    buildAgentContextSummary,
    buildAgentSystemInstruction,
    sanitizeAgentAction,
} from "../utils/nutritionKnowledge";
import { getLocalDateKey } from "../utils/date";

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

function normalizeGeminiHistory(history = []) {
    const raw = (Array.isArray(history) ? history : [])
        .filter((item) => item && (item.role === "user" || item.role === "model"))
        .map((item) => ({
            role: item.role,
            parts: Array.isArray(item.parts)
                ? item.parts
                : [{ text: String(item.text || "").trim() }],
        }))
        .filter((item) => item.parts.some((p) => p?.text && p.text.trim().length > 0));

    // Gemini startChat requires history to begin with a 'user' message
    while (raw.length > 0 && raw[0].role !== "user") {
        raw.shift();
    }

    // Collapse consecutive same-role messages cleanly
    const normalized = [];
    for (const entry of raw) {
        const prev = normalized[normalized.length - 1];
        if (prev && prev.role === entry.role) {
            prev.parts = [...prev.parts, ...entry.parts];
        } else {
            normalized.push({ role: entry.role, parts: [...entry.parts] });
        }
    }

    return normalized;
}

/**
 * Specialized Goat Coach agent with native systemInstruction, 360-degree live context,
 * multimodal image input, and Gemini function calling for one-click app actions.
 */
export async function chatWithNutritionist(history, message, userContext, imageData = null) {
    try {
        const agentContext = buildAgentContextSummary(userContext || {});
        const systemInstruction = buildAgentSystemInstruction(agentContext);

        const model = genAI.getGenerativeModel({
            model: "gemini-2.0-flash",
            systemInstruction,
            tools: [{ functionDeclarations: AGENT_TOOL_DECLARATIONS }],
        });

        const chat = model.startChat({
            history: normalizeGeminiHistory(history),
        });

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

        const result = await chat.sendMessage(messageParts);
        const response = await result.response;

        const todayKey = agentContext.todayKey || getLocalDateKey();
        const rawCalls = typeof response.functionCalls === "function" ? response.functionCalls() || [] : [];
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
