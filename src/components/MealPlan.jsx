import React, { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../firebase';
import { doc, getDoc } from 'firebase/firestore';
import { generateMealPlan } from '../services/ai';
import {
    CalendarDays, Sparkles, Loader2, RefreshCw, ChevronDown,
    Flame, Beef, Wheat, Droplet, Lightbulb, Clock, UtensilsCrossed
} from 'lucide-react';
import clsx from 'clsx';

// --- Macro Badge Component ---
function MacroBadge({ icon: Icon, value, unit, label, colorClass }) {
    return (
        <div className={clsx("flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold", colorClass)}>
            <Icon size={12} />
            <span>{value}{unit}</span>
            <span className="font-normal opacity-70">{label}</span>
        </div>
    );
}

// --- Meal Card Component ---
function MealCard({ meal }) {
    const [open, setOpen] = useState(true);

    return (
        <div className="glass-card rounded-2xl overflow-hidden transition-all duration-300">
            {/* Card Header */}
            <button
                onClick={() => setOpen(o => !o)}
                className="w-full flex items-center justify-between p-4 text-left hover:bg-white/40 transition-colors"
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
                        <MacroBadge icon={Flame} value={meal.macros.calories} unit="kcal" label="" colorClass="bg-orange-100 text-orange-700" />
                        <MacroBadge icon={Beef} value={meal.macros.protein} unit="g" label="P" colorClass="bg-blue-100 text-blue-700" />
                        <MacroBadge icon={Wheat} value={meal.macros.carbs} unit="g" label="C" colorClass="bg-green-100 text-green-700" />
                        <MacroBadge icon={Droplet} value={meal.macros.fat} unit="g" label="G" colorClass="bg-yellow-100 text-yellow-700" />
                    </div>
                    <ChevronDown
                        size={16}
                        className={clsx("text-slate-400 transition-transform duration-300 flex-shrink-0", open ? "rotate-180" : "")}
                    />
                </div>
            </button>

            {/* Food List */}
            {open && (
                <div className="px-4 pb-4 border-t border-white/30">
                    <ul className="mt-3 space-y-2">
                        {meal.foods.map((food, idx) => (
                            <li key={idx} className="flex items-center justify-between text-sm">
                                <span className="text-slate-700">• {food.name}</span>
                                <span className="text-slate-400 text-xs font-medium bg-slate-100 px-2 py-0.5 rounded-lg">
                                    {food.amount}
                                </span>
                            </li>
                        ))}
                    </ul>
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
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        async function loadUserData() {
            if (!currentUser) return;
            try {
                const docRef = doc(db, 'users', currentUser.uid);
                const docSnap = await getDoc(docRef);
                if (docSnap.exists()) {
                    const data = docSnap.data();
                    setMacros(data.macros || null);
                    setProfile(data.profile || null);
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
        setMealPlan(null);
        try {
            const result = await generateMealPlan(macros, profile, preferences);
            setMealPlan(result);
        } catch (err) {
            setError(err.message);
        }
        setLoading(false);
    }

    const hasMacros = macros && macros.calories;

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
                <div className="glass-card p-4 rounded-2xl grid grid-cols-4 gap-3 text-center">
                    {[
                        { label: 'Calorias', value: macros.calories, unit: 'kcal', color: 'text-orange-600' },
                        { label: 'Proteína', value: macros.protein, unit: 'g', color: 'text-blue-600' },
                        { label: 'Carboidratos', value: macros.carbs, unit: 'g', color: 'text-green-600' },
                        { label: 'Gordura', value: macros.fat, unit: 'g', color: 'text-yellow-500' },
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

            {/* Meal Plan Cards */}
            {mealPlan && !loading && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between">
                        <h2 className="font-bold text-slate-800 text-base">Refeições do Dia</h2>
                        <button
                            onClick={handleGenerate}
                            className="flex items-center gap-1.5 text-xs text-primary-600 hover:text-primary-700 font-semibold px-3 py-1.5 rounded-lg hover:bg-primary-50 transition-colors"
                        >
                            <RefreshCw size={13} />
                            Regerar
                        </button>
                    </div>

                    {mealPlan.meals.map((meal, idx) => (
                        <MealCard key={idx} meal={meal} />
                    ))}

                    {/* Totals vs Goals */}
                    <div className="glass-card p-5 rounded-2xl space-y-4">
                        <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
                            <Flame size={16} className="text-orange-500" />
                            Resumo do Cardápio vs. Metas
                        </h3>
                        <div className="space-y-3">
                            <MacroProgress
                                label={`Calorias — ${mealPlan.totals.calories} kcal`}
                                current={mealPlan.totals.calories}
                                goal={macros?.calories || 2000}
                                colorClass="bg-gradient-to-r from-orange-400 to-orange-500"
                            />
                            <MacroProgress
                                label={`Proteína — ${mealPlan.totals.protein}g`}
                                current={mealPlan.totals.protein}
                                goal={macros?.protein || 150}
                                colorClass="bg-gradient-to-r from-blue-400 to-blue-500"
                            />
                            <MacroProgress
                                label={`Carboidratos — ${mealPlan.totals.carbs}g`}
                                current={mealPlan.totals.carbs}
                                goal={macros?.carbs || 200}
                                colorClass="bg-gradient-to-r from-green-400 to-green-500"
                            />
                            <MacroProgress
                                label={`Gorduras — ${mealPlan.totals.fat}g`}
                                current={mealPlan.totals.fat}
                                goal={macros?.fat || 60}
                                colorClass="bg-gradient-to-r from-yellow-400 to-yellow-500"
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
            )}
        </div>
    );
}
