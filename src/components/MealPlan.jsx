import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { generateMealPlan } from '../services/ai';
import { getLocalDateKey } from '../utils/date';
import { sumMealTotals } from '../utils/nutrition';
import { buildShoppingListFromMealPlan } from '../utils/shoppingList';
import {
    CalendarDays,
    Sparkles,
    Loader2,
    RefreshCw,
    ChevronDown,
    Flame,
    Beef,
    Wheat,
    Droplet,
    Leaf,
    Lightbulb,
    Clock,
    UtensilsCrossed,
    PlusCircle,
    CheckCircle2,
    ShoppingCart,
    Copy,
    Check,
} from 'lucide-react';
import clsx from 'clsx';

const SHOPPING_CATEGORIES = [
    'Proteínas',
    'Laticínios e Ovos',
    'Grãos e Carboidratos',
    'Hortifruti',
    'Outros',
];

// --- Macro Badge Component ---
function MacroBadge({ icon, value, unit, label, colorClass }) {
    return (
        <div className={clsx("flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold", colorClass)}>
            {React.createElement(icon, { size: 12 })}
            <span>{value}{unit}</span>
            {label ? <span className="font-normal opacity-70">{label}</span> : null}
        </div>
    );
}

// --- Meal Card Component ---
function MealCard({ meal, onLogMeal, isLogging, isLogged }) {
    const [open, setOpen] = useState(true);
    const mealMacros = meal.macros || {};

    return (
        <div className="glass-card rounded-2xl overflow-hidden transition-all duration-300">
            {/* Card Header */}
            <button
                type="button"
                onClick={() => setOpen(o => !o)}
                className="w-full flex items-center justify-between p-4 text-left hover:bg-white/40 transition-colors gap-3"
            >
                <div className="flex items-center gap-3">
                    <span className="text-2xl">{meal.emoji}</span>
                    <div>
                        <h3 className="font-bold text-slate-800 text-sm">{meal.meal}</h3>
                        <div className="flex items-center gap-1 text-slate-400 text-xs">
                            <Clock size={10} />
                            <span>{meal.time}</span>
                        </div>
                    </div>
                </div>
                <div className="flex items-center gap-3">
                    <div className="flex gap-1.5 flex-wrap justify-end">
                        <MacroBadge icon={Flame} value={mealMacros.calories || 0} unit="kcal" label="" colorClass="bg-orange-100 text-orange-700" />
                        <MacroBadge icon={Beef} value={mealMacros.protein || 0} unit="g" label="P" colorClass="bg-blue-100 text-blue-700" />
                        <MacroBadge icon={Wheat} value={mealMacros.carbs || 0} unit="g" label="C" colorClass="bg-green-100 text-green-700" />
                        <MacroBadge icon={Droplet} value={mealMacros.fat || 0} unit="g" label="G" colorClass="bg-yellow-100 text-yellow-700" />
                        <MacroBadge icon={Leaf} value={mealMacros.fiber || 0} unit="g" label="Fib" colorClass="bg-emerald-100 text-emerald-700" />
                    </div>
                    <ChevronDown
                        size={16}
                        className={clsx("text-slate-400 transition-transform duration-300 flex-shrink-0", open ? "rotate-180" : "")}
                    />
                </div>
            </button>

            {/* Food List & Log Action */}
            {open && (
                <div className="px-4 pb-4 border-t border-white/30 space-y-3">
                    <ul className="mt-3 space-y-2">
                        {(meal.foods || []).map((food, idx) => (
                            <li key={idx} className="flex items-center justify-between text-sm gap-2">
                                <span className="text-slate-700">• {food.name}</span>
                                <span className="text-slate-400 text-xs font-medium bg-slate-100 px-2 py-0.5 rounded-lg flex-shrink-0">
                                    {food.amount}
                                </span>
                            </li>
                        ))}
                    </ul>

                    <div className="pt-2 border-t border-slate-100 flex justify-end">
                        <button
                            type="button"
                            onClick={onLogMeal}
                            disabled={isLogging}
                            className={clsx(
                                "inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-xl transition-all active:scale-95 disabled:opacity-60",
                                isLogged
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                    : "bg-primary-50 hover:bg-primary-100 text-primary-700 border border-primary-200"
                            )}
                        >
                            {isLogging ? (
                                <>
                                    <Loader2 size={14} className="animate-spin" />
                                    Registrando...
                                </>
                            ) : isLogged ? (
                                <>
                                    <CheckCircle2 size={14} className="text-emerald-600" />
                                    Registrado hoje!
                                </>
                            ) : (
                                <>
                                    <PlusCircle size={14} />
                                    Registrar no Diário
                                </>
                            )}
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}

// --- Progress Bar ---
function MacroProgress({ label, current, goal, colorClass }) {
    const pct = goal > 0 ? Math.min(100, Math.round((current / goal) * 100)) : 0;
    return (
        <div>
            <div className="flex justify-between text-xs font-medium mb-1">
                <span className="text-slate-600">{label}</span>
                <span className="text-slate-500">{current} / {goal}</span>
            </div>
            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                    className={clsx("h-full rounded-full transition-all duration-700", colorClass)}
                    style={{ width: `${pct}%` }}
                />
            </div>
        </div>
    );
}

// --- Main Component ---
export default function MealPlan() {
    const { currentUser } = useAuth();
    const [macros, setMacros] = useState(null);
    const [profile, setProfile] = useState(null);
    const [preferences, setPreferences] = useState('');
    const [mealPlan, setMealPlan] = useState(null);
    const [shoppingList, setShoppingList] = useState(null);
    const [activeSection, setActiveSection] = useState('meals'); // 'meals' | 'shopping'
    const [loading, setLoading] = useState(false);
    const [loggingIdx, setLoggingIdx] = useState(null);
    const [loggedMeals, setLoggedMeals] = useState({});
    const [copiedList, setCopiedList] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        async function loadUserData() {
            if (!currentUser) return;
            try {
                const docRef = doc(db, 'users', currentUser.uid);
                const docSnap = await getDoc(docRef);
                if (docSnap.exists()) {
                    const data = docSnap.data() || {};
                    setMacros(data.macros || null);
                    setProfile(data.profile || null);
                    setMealPlan(data.savedMealPlan || null);
                    setShoppingList(data.shoppingList || null);
                }
            } catch (err) {
                console.error("Error loading user data:", err);
            }
        }
        loadUserData();
    }, [currentUser]);

    async function handleGenerate() {
        setLoading(true);
        setError('');
        try {
            const result = await generateMealPlan(macros, profile, preferences);
            setMealPlan(result);
            setLoggedMeals({});
            setActiveSection('meals');

            if (currentUser) {
                try {
                    await setDoc(
                        doc(db, 'users', currentUser.uid),
                        { savedMealPlan: result, updatedAt: new Date().toISOString() },
                        { merge: true }
                    );
                } catch (saveErr) {
                    console.error("Error persisting meal plan:", saveErr);
                }
            }
        } catch (err) {
            setError(err.message);
        }
        setLoading(false);
    }

    async function handleLogMeal(meal, idx) {
        if (!currentUser || !meal) return;
        setLoggingIdx(idx);
        setError('');

        try {
            const todayKey = getLocalDateKey();
            const dayRef = doc(db, 'users', currentUser.uid, 'days', todayKey);
            const daySnap = await getDoc(dayRef);
            const existingEntries =
                daySnap.exists() && Array.isArray(daySnap.data()?.entries)
                    ? daySnap.data().entries
                    : [];

            const mealMacros = meal.macros || {};
            const newEntry = {
                id: `${Date.now()}-${idx}`,
                name: meal.meal,
                amount: (meal.foods || []).map((f) => f.name).join(', ').slice(0, 80),
                time: meal.time || '12:00',
                macros: {
                    calories: Number(mealMacros.calories || 0),
                    protein: Number(mealMacros.protein || 0),
                    carbs: Number(mealMacros.carbs || 0),
                    fat: Number(mealMacros.fat || 0),
                    fiber: Number(mealMacros.fiber || 0),
                },
            };

            const nextEntries = [...existingEntries, newEntry];
            const totals = sumMealTotals(nextEntries);

            await setDoc(dayRef, { entries: nextEntries, totals }, { merge: true });
            setLoggedMeals((prev) => ({ ...prev, [idx]: true }));
        } catch (err) {
            console.error("Error logging meal:", err);
            setError('Não foi possível registrar a refeição no diário.');
        } finally {
            setLoggingIdx(null);
        }
    }

    async function handleBuildShoppingList(days) {
        if (!mealPlan || !currentUser) return;
        setError('');
        try {
            const nextList = buildShoppingListFromMealPlan(mealPlan, days);
            setShoppingList(nextList);
            await setDoc(
                doc(db, 'users', currentUser.uid),
                { shoppingList: nextList, updatedAt: new Date().toISOString() },
                { merge: true }
            );
        } catch (err) {
            console.error("Error building shopping list:", err);
            setError('Erro ao salvar a lista de compras.');
        }
    }

    async function handleToggleShoppingItem(itemId) {
        if (!shoppingList || !currentUser) return;
        const nextItems = (shoppingList.items || []).map((item) =>
            item.id === itemId ? { ...item, checked: !item.checked } : item
        );
        const nextList = { ...shoppingList, items: nextItems };
        setShoppingList(nextList);

        try {
            await setDoc(
                doc(db, 'users', currentUser.uid),
                { shoppingList: nextList },
                { merge: true }
            );
        } catch (err) {
            console.error("Error updating shopping list item:", err);
        }
    }

    async function handleCopyShoppingList() {
        if (!shoppingList?.items?.length) return;
        const lines = [`Lista de Compras (${shoppingList.days || 7} dias)`];
        for (const cat of SHOPPING_CATEGORIES) {
            const catItems = shoppingList.items.filter((i) => i.category === cat);
            if (catItems.length === 0) continue;
            lines.push(`\n${cat}:`);
            for (const item of catItems) {
                lines.push(`${item.checked ? '[x]' : '[ ]'} ${item.name} — ${item.amount}`);
            }
        }
        try {
            await navigator.clipboard.writeText(lines.join('\n'));
            setCopiedList(true);
            setTimeout(() => setCopiedList(false), 2500);
        } catch (err) {
            console.error("Clipboard error:", err);
            setError('Não foi possível copiar a lista para a área de transferência.');
        }
    }

    const hasMacros = Boolean(Number(macros?.calories) > 0);

    return (
        <div className="space-y-6 max-w-3xl mx-auto pb-20">

            {/* Page Header */}
            <div className="flex items-start justify-between">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">Cardápio Inteligente</h1>
                    <p className="text-slate-500 text-sm mt-1">Gerado pela IA com base nos seus macros diários</p>
                </div>
                <div className="bg-primary-100 p-3 rounded-2xl text-primary-600">
                    <CalendarDays size={24} />
                </div>
            </div>

            {/* Warning if no macros */}
            {!hasMacros && (
                <div className="bg-amber-50 border border-amber-200 text-amber-700 p-4 rounded-2xl text-sm flex gap-3 items-start">
                    <Lightbulb size={18} className="flex-shrink-0 mt-0.5" />
                    <div>
                        <p className="font-semibold">Configure seu perfil primeiro</p>
                        <p className="opacity-80 mt-0.5">Acesse a aba <strong>Perfil</strong> e salve seus dados para que a IA personalize o cardápio.</p>
                    </div>
                </div>
            )}

            {/* Macros Summary */}
            {hasMacros && (
                <div className="glass-card p-4 rounded-2xl grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
                    {[
                        { label: 'Calorias', value: macros.calories || 0, unit: 'kcal', color: 'text-orange-600' },
                        { label: 'Proteína', value: macros.protein || 0, unit: 'g', color: 'text-blue-600' },
                        { label: 'Carboidratos', value: macros.carbs || 0, unit: 'g', color: 'text-green-600' },
                        { label: 'Gordura', value: macros.fat || 0, unit: 'g', color: 'text-yellow-500' },
                        { label: 'Fibras', value: macros.fiber || 28, unit: 'g', color: 'text-emerald-600' },
                    ].map(m => (
                        <div key={m.label}>
                            <p className={clsx("text-lg font-bold", m.color)}>{m.value}<span className="text-xs">{m.unit}</span></p>
                            <p className="text-xs text-slate-500">{m.label}</p>
                        </div>
                    ))}
                </div>
            )}

            {/* Preferences + Generate Button */}
            <div className="glass-card p-5 rounded-2xl space-y-4">
                <label className="block text-sm font-semibold text-slate-700">
                    Preferências ou Restrições <span className="font-normal text-slate-400">(opcional)</span>
                </label>
                <textarea
                    value={preferences}
                    onChange={(e) => setPreferences(e.target.value)}
                    rows={2}
                    placeholder='Ex: "Sem glúten", "Alimentos baratos", "Vegetariano", "Refeições rápidas de preparar"...'
                    className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none resize-none bg-white text-sm text-slate-700 placeholder:text-slate-400"
                />
                <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={loading}
                    className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-primary-600 to-secondary-600 hover:from-primary-700 hover:to-secondary-700 text-white font-semibold py-3.5 rounded-xl transition-all shadow-lg shadow-primary-200 active:scale-[0.98] disabled:opacity-60 disabled:shadow-none"
                >
                    {loading ? (
                        <>
                            <Loader2 size={18} className="animate-spin" />
                            Gerando seu cardápio...
                        </>
                    ) : (
                        <>
                            <Sparkles size={18} />
                            {mealPlan ? 'Gerar Novo Cardápio' : 'Gerar Cardápio com IA'}
                        </>
                    )}
                </button>
            </div>

            {/* Error */}
            {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-2xl text-sm flex gap-2 items-center">
                    <UtensilsCrossed size={16} />
                    {error}
                </div>
            )}

            {/* Loading Skeleton */}
            {loading && (
                <div className="space-y-3 animate-pulse">
                    {[...Array(5)].map((_, i) => (
                        <div key={i} className="h-20 bg-white/60 rounded-2xl border border-white/40" />
                    ))}
                </div>
            )}

            {/* Meal Plan & Shopping List Tabs */}
            {mealPlan && !loading && (
                <div className="space-y-4">
                    {/* Section Toggle Tabs */}
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="inline-flex bg-white/80 p-1 rounded-xl border border-slate-200 shadow-sm">
                            <button
                                type="button"
                                onClick={() => setActiveSection('meals')}
                                className={clsx(
                                    "px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5",
                                    activeSection === 'meals'
                                        ? "bg-primary-600 text-white shadow-sm"
                                        : "text-slate-600 hover:text-slate-900"
                                )}
                            >
                                <CalendarDays size={14} />
                                Refeições do Dia
                            </button>
                            <button
                                type="button"
                                onClick={() => setActiveSection('shopping')}
                                className={clsx(
                                    "px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5",
                                    activeSection === 'shopping'
                                        ? "bg-secondary-600 text-white shadow-sm"
                                        : "text-slate-600 hover:text-slate-900"
                                )}
                            >
                                <ShoppingCart size={14} />
                                Lista de Compras
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={handleGenerate}
                            className="flex items-center gap-1.5 text-xs text-primary-600 hover:text-primary-700 font-semibold px-3 py-1.5 rounded-lg hover:bg-primary-50 transition-colors"
                        >
                            <RefreshCw size={13} />
                            Regerar
                        </button>
                    </div>

                    {activeSection === 'meals' ? (
                        <div className="space-y-4">
                            {(mealPlan.meals || []).map((meal, idx) => (
                                <MealCard
                                    key={idx}
                                    meal={meal}
                                    onLogMeal={() => handleLogMeal(meal, idx)}
                                    isLogging={loggingIdx === idx}
                                    isLogged={Boolean(loggedMeals[idx])}
                                />
                            ))}

                            {/* Totals vs Goals */}
                            <div className="glass-card p-5 rounded-2xl space-y-4">
                                <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                                    <Flame size={16} className="text-orange-500" />
                                    Resumo do Cardápio vs. Metas
                                </h3>
                                <div className="space-y-3">
                                    <MacroProgress
                                        label={`Calorias — ${mealPlan.totals?.calories || 0} kcal`}
                                        current={mealPlan.totals?.calories || 0}
                                        goal={Number(macros?.calories) || Number(profile?.targetCalories) || Number(profile?.tmb) || 2000}
                                        colorClass="bg-gradient-to-r from-orange-400 to-orange-500"
                                    />
                                    <MacroProgress
                                        label={`Proteína — ${mealPlan.totals?.protein || 0}g`}
                                        current={mealPlan.totals?.protein || 0}
                                        goal={macros?.protein || 150}
                                        colorClass="bg-gradient-to-r from-blue-400 to-blue-500"
                                    />
                                    <MacroProgress
                                        label={`Carboidratos — ${mealPlan.totals?.carbs || 0}g`}
                                        current={mealPlan.totals?.carbs || 0}
                                        goal={macros?.carbs || 200}
                                        colorClass="bg-gradient-to-r from-green-400 to-green-500"
                                    />
                                    <MacroProgress
                                        label={`Gorduras — ${mealPlan.totals?.fat || 0}g`}
                                        current={mealPlan.totals?.fat || 0}
                                        goal={macros?.fat || 60}
                                        colorClass="bg-gradient-to-r from-yellow-400 to-yellow-500"
                                    />
                                    <MacroProgress
                                        label={`Fibras — ${mealPlan.totals?.fiber || 0}g`}
                                        current={mealPlan.totals?.fiber || 0}
                                        goal={macros?.fiber || 28}
                                        colorClass="bg-gradient-to-r from-emerald-400 to-emerald-500"
                                    />
                                </div>
                            </div>

                            {/* AI Tip */}
                            {mealPlan.tip && (
                                <div className="flex gap-3 items-start p-4 bg-purple-50 border border-purple-100 rounded-2xl">
                                    <div className="bg-purple-100 p-2 rounded-xl text-purple-600 flex-shrink-0">
                                        <Lightbulb size={16} />
                                    </div>
                                    <div>
                                        <p className="text-xs font-semibold text-purple-700 mb-0.5">Dica do Nutricionista IA</p>
                                        <p className="text-sm text-purple-700 opacity-80">{mealPlan.tip}</p>
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        /* Shopping List View */
                        <div className="glass-card p-5 rounded-2xl space-y-5">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                                <div>
                                    <h2 className="font-bold text-slate-900 text-base flex items-center gap-2">
                                        <ShoppingCart size={18} className="text-secondary-600" />
                                        Lista de Compras Automática
                                    </h2>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Agrupada automaticamente a partir dos ingredientes do seu cardápio
                                    </p>
                                </div>

                                <div className="flex items-center gap-2 flex-wrap">
                                    {[3, 7].map((days) => (
                                        <button
                                            key={days}
                                            type="button"
                                            onClick={() => handleBuildShoppingList(days)}
                                            className={clsx(
                                                "px-3 py-1.5 rounded-xl text-xs font-bold border transition-all",
                                                shoppingList?.days === days
                                                    ? "bg-secondary-600 text-white border-secondary-600 shadow-sm"
                                                    : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                                            )}
                                        >
                                            {days} dias
                                        </button>
                                    ))}

                                    {shoppingList?.items?.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={handleCopyShoppingList}
                                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-primary-50 hover:bg-primary-100 text-primary-700 border border-primary-200 transition-colors"
                                        >
                                            {copiedList ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                                            {copiedList ? 'Copiado!' : 'Copiar Lista'}
                                        </button>
                                    )}
                                </div>
                            </div>

                            {!shoppingList?.items?.length ? (
                                <div className="text-center py-8 space-y-3">
                                    <p className="text-sm text-slate-500">
                                        Escolha a quantidade de dias acima para gerar sua lista de compras consolidada.
                                    </p>
                                    <div className="flex justify-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => handleBuildShoppingList(3)}
                                            className="px-4 py-2 rounded-xl bg-secondary-50 text-secondary-700 text-xs font-bold hover:bg-secondary-100 transition-colors"
                                        >
                                            Gerar para 3 dias
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleBuildShoppingList(7)}
                                            className="px-4 py-2 rounded-xl bg-secondary-600 text-white text-xs font-bold hover:bg-secondary-700 transition-colors"
                                        >
                                            Gerar para 7 dias
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <div className="space-y-5">
                                    {SHOPPING_CATEGORIES.map((category) => {
                                        const catItems = shoppingList.items.filter((i) => i.category === category);
                                        if (catItems.length === 0) return null;

                                        return (
                                            <div key={category} className="space-y-2">
                                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                                    {category}
                                                </h3>
                                                <div className="divide-y divide-slate-100 rounded-xl border border-slate-100 bg-white/70">
                                                    {catItems.map((item) => (
                                                        <label
                                                            key={item.id}
                                                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 cursor-pointer hover:bg-white transition-colors"
                                                        >
                                                            <div className="flex items-center gap-3">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={Boolean(item.checked)}
                                                                    onChange={() => handleToggleShoppingItem(item.id)}
                                                                    className="w-4 h-4 rounded border-slate-300 text-secondary-600 focus:ring-secondary-500"
                                                                />
                                                                <span
                                                                    className={clsx(
                                                                        "text-sm font-medium transition-colors",
                                                                        item.checked ? "line-through text-slate-400" : "text-slate-800"
                                                                    )}
                                                                >
                                                                    {item.name}
                                                                </span>
                                                            </div>
                                                            <span
                                                                className={clsx(
                                                                    "text-xs font-semibold px-2 py-0.5 rounded-lg",
                                                                    item.checked
                                                                        ? "bg-slate-100 text-slate-400"
                                                                        : "bg-secondary-50 text-secondary-700"
                                                                )}
                                                            >
                                                                {item.amount}
                                                            </span>
                                                        </label>
                                                    ))}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
