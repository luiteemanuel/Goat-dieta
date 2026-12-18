import React, { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../firebase';
import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';
import {
    ResponsiveContainer,
    BarChart,
    Bar,
    XAxis,
    YAxis,
    Tooltip,
    ReferenceLine,
    Cell,
} from 'recharts';
import {
    Activity,
    Flame,
    Droplet,
    Wheat,
    Leaf,
    GlassWater,
    Footprints,
    ChevronLeft,
    ChevronRight,
    MessageSquare,
    CalendarDays,
    Scale,
    Sparkles,
    AlertTriangle,
    CalendarPlus,
    ChevronDown,
    ChevronUp,
    Trash2,
    Check,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import {
    getLocalDateKey,
    shiftDateKey,
    getWeekDateKeys,
    formatDatePtBr,
} from '../utils/date';
import {
    calculateWeeklyCalorieBank,
    shouldSuggestRecalibration,
} from '../utils/weightLoss';

const DEFAULT_GOALS = {
    calories: 2000,
    protein: 150,
    carbs: 200,
    fat: 60,
    fiber: 28,
    waterMl: 2500,
};

const DEFAULT_CONSUMED = {
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    fiber: 0,
};

const WEEKDAY_SHORT = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
const STEPS_GOAL = 8000;
const EXTRA_CALORIE_PRESETS = [500, 750, 1000];

function WeeklyChartTooltip({ active, payload }) {
    if (!active || !payload || payload.length === 0) return null;
    const item = payload[0]?.payload;
    if (!item) return null;

    return (
        <div className="bg-white/95 backdrop-blur-md border border-slate-200 rounded-xl shadow-lg px-3 py-2 text-xs space-y-1">
            <div className="font-bold text-slate-900">
                {item.label} • {item.formattedDate}
            </div>
            <div className="text-slate-600">
                Consumido: <span className="font-semibold text-slate-900">{item.calories} kcal</span>
            </div>
            <div className="text-slate-500">
                Meta do dia: <span className="font-medium text-slate-700">{item.goalForDay} kcal</span>
            </div>
            {item.isEventDay && (
                <div className="text-secondary-600 font-semibold">Dia do evento planejado</div>
            )}
        </div>
    );
}

export default function Dashboard() {
    const { currentUser } = useAuth();
    const [selectedDate, setSelectedDate] = useState(() => getLocalDateKey());
    const [goals, setGoals] = useState(DEFAULT_GOALS);
    const [profile, setProfile] = useState({});
    const [lastCalibratedWeight, setLastCalibratedWeight] = useState(null);
    const [plannedEvent, setPlannedEvent] = useState(null);

    const [consumed, setConsumed] = useState(DEFAULT_CONSUMED);
    const [waterMl, setWaterMl] = useState(0);
    const [steps, setSteps] = useState(0);
    const [stepsInput, setStepsInput] = useState('0');
    const [weekLogs, setWeekLogs] = useState({});
    const [loading, setLoading] = useState(true);

    const [savingWater, setSavingWater] = useState(false);
    const [savingSteps, setSavingSteps] = useState(false);
    const [savingEvent, setSavingEvent] = useState(false);

    const [isEventPanelOpen, setIsEventPanelOpen] = useState(false);
    const [eventName, setEventName] = useState('');
    const [eventDateKey, setEventDateKey] = useState('');
    const [eventExtraCalories, setEventExtraCalories] = useState('750');

    const todayKey = getLocalDateKey();
    const weekDateKeys = useMemo(() => getWeekDateKeys(selectedDate), [selectedDate]);

    // 1. Listen to User Profile, Goals, and Planned Event
    useEffect(() => {
        if (!currentUser) return;

        const userRef = doc(db, 'users', currentUser.uid);
        const unsubscribe = onSnapshot(
            userRef,
            (docSnap) => {
                if (docSnap.exists()) {
                    const data = docSnap.data() || {};
                    const macros = data.macros || {};
                    const userProfile = data.profile || {};
                    setGoals({
                        calories:
                            Number(macros.calories) ||
                            Number(userProfile.targetCalories) ||
                            Number(userProfile.tmb) ||
                            DEFAULT_GOALS.calories,
                        protein: Number(macros.protein) || DEFAULT_GOALS.protein,
                        carbs: Number(macros.carbs) || DEFAULT_GOALS.carbs,
                        fat: Number(macros.fat) || DEFAULT_GOALS.fat,
                        fiber: Number(macros.fiber) || DEFAULT_GOALS.fiber,
                        waterMl: Number(macros.waterMl) || DEFAULT_GOALS.waterMl,
                    });
                    setProfile(userProfile);
                    const rawCalibrated =
                        Number(userProfile.lastCalibratedWeight) > 0
                            ? Number(userProfile.lastCalibratedWeight)
                            : Number(data.lastCalibratedWeight) > 0
                              ? Number(data.lastCalibratedWeight)
                              : Number(userProfile.startWeight) > 0
                                ? Number(userProfile.startWeight)
                                : null;
                    setLastCalibratedWeight(rawCalibrated);
                    setPlannedEvent(data.plannedEvent || null);
                } else {
                    setGoals(DEFAULT_GOALS);
                    setProfile({});
                    setLastCalibratedWeight(null);
                    setPlannedEvent(null);
                }
            },
            (error) => {
                console.error('Erro ao carregar dados do usuário:', error);
            }
        );

        return () => unsubscribe();
    }, [currentUser]);

    // 2. Listen to Selected Date Logs (Realtime)
    useEffect(() => {
        if (!currentUser) return;

        const dayRef = doc(db, 'users', currentUser.uid, 'days', selectedDate);
        const unsubscribe = onSnapshot(
            dayRef,
            (docSnap) => {
                if (docSnap.exists()) {
                    const data = docSnap.data() || {};
                    const totals = data.totals || {};
                    setConsumed({
                        calories: Number(totals.calories) || 0,
                        protein: Number(totals.protein) || 0,
                        carbs: Number(totals.carbs) || 0,
                        fat: Number(totals.fat) || 0,
                        fiber: Number(totals.fiber) || 0,
                    });
                    const dayWater = Number(data.waterMl) || 0;
                    const daySteps = Number(data.steps) || 0;
                    setWaterMl(dayWater);
                    setSteps(daySteps);
                    setStepsInput(String(daySteps));
                } else {
                    setConsumed(DEFAULT_CONSUMED);
                    setWaterMl(0);
                    setSteps(0);
                    setStepsInput('0');
                }
                setLoading(false);
            },
            (error) => {
                console.error('Erro ao carregar registro do dia:', error);
                setLoading(false);
            }
        );

        return () => unsubscribe();
    }, [currentUser, selectedDate]);

    // 3. Fetch 7 days of the selected week for Weekly Calorie Bank
    useEffect(() => {
        if (!currentUser) return;
        let cancelled = false;

        async function loadWeekLogs() {
            try {
                const snapshots = await Promise.all(
                    weekDateKeys.map((key) =>
                        getDoc(doc(db, 'users', currentUser.uid, 'days', key))
                    )
                );
                if (cancelled) return;
                const nextWeekLogs = {};
                snapshots.forEach((snap, idx) => {
                    const key = weekDateKeys[idx];
                    nextWeekLogs[key] = snap.exists() ? snap.data() : null;
                });
                setWeekLogs(nextWeekLogs);
            } catch (error) {
                console.error('Erro ao carregar balanço semanal:', error);
            }
        }

        loadWeekLogs();
        return () => {
            cancelled = true;
        };
    }, [currentUser, weekDateKeys, consumed.calories]);

    const baseDailyGoal = Math.max(1, Number(goals.calories) || 2000);

    const bank = useMemo(
        () =>
            calculateWeeklyCalorieBank({
                dailyGoal: baseDailyGoal,
                weekLogs,
                weekDateKeys,
                plannedEvent,
                todayKey,
            }),
        [baseDailyGoal, weekLogs, weekDateKeys, plannedEvent, todayKey]
    );

    const isEventInCurrentWeek = Boolean(
        plannedEvent &&
            typeof plannedEvent.dateKey === 'string' &&
            weekDateKeys.includes(plannedEvent.dateKey) &&
            Number(plannedEvent.extraCalories) > 0
    );

    const isSelectedEventDay =
        isEventInCurrentWeek && selectedDate === plannedEvent.dateKey;

    const effectiveDailyGoal = isEventInCurrentWeek
        ? isSelectedEventDay
            ? bank.eventDayGoal
            : bank.adjustedRegularDayGoal
        : baseDailyGoal;

    const recalibration = shouldSuggestRecalibration({
        lastCalibratedWeight,
        currentWeight: profile?.weight,
    });

    const weeklyChartData = useMemo(() => {
        return weekDateKeys.map((dateKey, idx) => {
            const dayData = weekLogs[dateKey];
            const dayCalories = Math.max(
                0,
                Math.round(Number(dayData?.totals?.calories ?? dayData?.calories ?? 0) || 0)
            );
            const isEventDay =
                isEventInCurrentWeek && plannedEvent?.dateKey === dateKey;
            const goalForDay = isEventInCurrentWeek
                ? isEventDay
                    ? bank.eventDayGoal
                    : bank.adjustedRegularDayGoal
                : baseDailyGoal;

            return {
                label: WEEKDAY_SHORT[idx],
                dateKey,
                formattedDate: formatDatePtBr(dateKey, todayKey),
                calories: dayCalories,
                goalForDay,
                isSelected: dateKey === selectedDate,
                isEventDay,
                isOver: dayCalories > goalForDay,
            };
        });
    }, [
        weekDateKeys,
        weekLogs,
        isEventInCurrentWeek,
        plannedEvent,
        bank.eventDayGoal,
        bank.adjustedRegularDayGoal,
        baseDailyGoal,
        selectedDate,
        todayKey,
    ]);

    function handlePrevDate() {
        setSelectedDate((prev) => shiftDateKey(prev, -1));
    }

    function handleNextDate() {
        setSelectedDate((prev) => {
            const next = shiftDateKey(prev, 1);
            return next > todayKey ? prev : next;
        });
    }

    function handleToggleEventPanel() {
        setIsEventPanelOpen((prev) => {
            const nextOpen = !prev;
            if (nextOpen) {
                setEventName(plannedEvent?.name || '');
                setEventDateKey(
                    plannedEvent?.dateKey && weekDateKeys.includes(plannedEvent.dateKey)
                        ? plannedEvent.dateKey
                        : weekDateKeys[5] || selectedDate
                );
                setEventExtraCalories(
                    plannedEvent?.extraCalories
                        ? String(plannedEvent.extraCalories)
                        : '750'
                );
            }
            return nextOpen;
        });
    }

    async function handleWaterAdjust(delta) {
        if (!currentUser || savingWater) return;
        const nextWater = Math.max(0, waterMl + delta);
        setWaterMl(nextWater);
        setSavingWater(true);
        try {
            await setDoc(
                doc(db, 'users', currentUser.uid, 'days', selectedDate),
                { waterMl: nextWater },
                { merge: true }
            );
        } catch (error) {
            console.error('Erro ao atualizar água:', error);
        } finally {
            setSavingWater(false);
        }
    }

    async function saveSteps(nextSteps) {
        if (!currentUser || savingSteps) return;
        const sanitized = Math.max(0, Math.round(Number(nextSteps) || 0));
        setSteps(sanitized);
        setStepsInput(String(sanitized));
        setSavingSteps(true);
        try {
            await setDoc(
                doc(db, 'users', currentUser.uid, 'days', selectedDate),
                { steps: sanitized },
                { merge: true }
            );
        } catch (error) {
            console.error('Erro ao atualizar passos:', error);
        } finally {
            setSavingSteps(false);
        }
    }

    function handleApplySteps(e) {
        e.preventDefault();
        saveSteps(stepsInput);
    }

    async function handleSavePlannedEvent(e) {
        e.preventDefault();
        if (!currentUser || savingEvent) return;
        const extra = Math.max(0, Math.round(Number(eventExtraCalories) || 0));
        if (extra <= 0) return;

        const payload = {
            name: eventName.trim() || 'Evento planejado',
            dateKey: eventDateKey || weekDateKeys[5] || selectedDate,
            extraCalories: extra,
        };

        setSavingEvent(true);
        try {
            await setDoc(
                doc(db, 'users', currentUser.uid),
                { plannedEvent: payload },
                { merge: true }
            );
            setIsEventPanelOpen(false);
        } catch (error) {
            console.error('Erro ao salvar evento:', error);
        } finally {
            setSavingEvent(false);
        }
    }

    async function handleRemovePlannedEvent() {
        if (!currentUser || savingEvent) return;
        setSavingEvent(true);
        try {
            await setDoc(
                doc(db, 'users', currentUser.uid),
                { plannedEvent: null },
                { merge: true }
            );
        } catch (error) {
            console.error('Erro ao remover evento:', error);
        } finally {
            setSavingEvent(false);
        }
    }

    if (loading) {
        return <div className="p-8 text-center text-slate-500">Carregando dashboard...</div>;
    }

    const caloriesPercent = Math.min(
        100,
        Math.round((consumed.calories / Math.max(1, effectiveDailyGoal)) * 100)
    );
    const remainingCalories = effectiveDailyGoal - consumed.calories;

    const macroData = [
        {
            name: 'Proteína',
            value: consumed.protein,
            max: goals.protein || 150,
            color: '#3b82f6',
            icon: Activity,
        },
        {
            name: 'Carboidratos',
            value: consumed.carbs,
            max: goals.carbs || 200,
            color: '#22c55e',
            icon: Wheat,
        },
        {
            name: 'Gorduras',
            value: consumed.fat,
            max: goals.fat || 60,
            color: '#eab308',
            icon: Droplet,
        },
        {
            name: 'Fibras',
            value: consumed.fiber || 0,
            max: goals.fiber || 28,
            color: '#10b981',
            icon: Leaf,
        },
    ];

    const waterGoal = Math.max(1, Number(goals.waterMl) || 2500);
    const waterPercent = Math.min(100, Math.round((waterMl / waterGoal) * 100));
    const stepsPercent = Math.min(100, Math.round((steps / STEPS_GOAL) * 100));

    return (
        <div className="space-y-6 pb-20">
            {/* Header & Date Switcher */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">Visão Geral</h1>
                    {profile?.targetWeight && profile?.weight ? (
                        <p className="text-sm text-slate-500">
                            Peso atual: <span className="font-semibold text-slate-700">{profile.weight} kg</span> • Meta:{' '}
                            <span className="font-semibold text-slate-700">{profile.targetWeight} kg</span>
                        </p>
                    ) : null}
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                    <button
                        type="button"
                        onClick={handlePrevDate}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors"
                    >
                        <ChevronLeft size={16} />
                        <span>Anterior</span>
                    </button>

                    <span className="text-sm font-semibold text-slate-700 bg-white px-3.5 py-1.5 rounded-xl border border-slate-200 shadow-sm capitalize">
                        {formatDatePtBr(selectedDate, todayKey)}
                    </span>

                    <button
                        type="button"
                        onClick={handleNextDate}
                        disabled={selectedDate >= todayKey}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                        <span>Próximo</span>
                        <ChevronRight size={16} />
                    </button>
                </div>
            </div>

            {/* Diet Break & Recalibration Banners */}
            {(profile?.dietBreakActive || recalibration.needed) && (
                <div className="space-y-3">
                    {profile?.dietBreakActive && (
                        <div className="glass-panel border border-secondary-200 bg-gradient-to-r from-secondary-50/90 to-primary-50/90 px-5 py-3.5 rounded-2xl flex items-center justify-between gap-4">
                            <div className="flex items-center gap-3">
                                <div className="p-2 rounded-xl bg-secondary-100 text-secondary-700">
                                    <Sparkles size={18} />
                                </div>
                                <p className="text-sm font-medium text-slate-800">
                                    Modo Diet Break ativo — meta ajustada para manutenção
                                </p>
                            </div>
                            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-secondary-100 text-secondary-700 shrink-0">
                                Manutenção
                            </span>
                        </div>
                    )}

                    {recalibration.needed && (
                        <div className="glass-panel border border-amber-200 bg-amber-50/90 px-5 py-3.5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                                    <AlertTriangle size={18} />
                                </div>
                                <p className="text-sm font-medium text-amber-950">
                                    Você já perdeu 5+ kg desde a última calibração! Recalibre suas metas.
                                    {recalibration.deltaKg > 0 && (
                                        <span className="text-amber-700 font-semibold ml-1">
                                            (-{recalibration.deltaKg} kg)
                                        </span>
                                    )}
                                </p>
                            </div>
                            <Link
                                to="/settings"
                                className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-amber-600 text-white hover:bg-amber-700 transition-colors self-start sm:self-auto shrink-0"
                            >
                                <span>Recalibrar metas</span>
                                <ChevronRight size={14} />
                            </Link>
                        </div>
                    )}
                </div>
            )}

            {/* Calories Main Card */}
            <div className="glass-card p-8 rounded-3xl relative overflow-hidden">
                <div className="absolute top-0 right-0 w-64 h-64 bg-primary-100 rounded-full blur-3xl -mr-16 -mt-16 opacity-50 pointer-events-none" />

                <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-8">
                    <div className="space-y-2 text-center md:text-left">
                        <div className="flex flex-wrap items-center gap-2 text-primary-600 font-semibold mb-1 justify-center md:justify-start">
                            <Flame size={20} className="fill-current" />
                            <span>Calorias Diárias</span>
                            {isEventInCurrentWeek && (
                                <span
                                    className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${
                                        isSelectedEventDay
                                            ? 'bg-secondary-100 text-secondary-700'
                                            : 'bg-primary-100 text-primary-700'
                                    }`}
                                >
                                    {isSelectedEventDay
                                        ? `Evento: +${plannedEvent.extraCalories} kcal`
                                        : `Ajustada (-${bank.dailyReduction} kcal)`}
                                </span>
                            )}
                        </div>

                        <div className="text-5xl font-black text-slate-900 tracking-tight">
                            {consumed.calories}{' '}
                            <span className="text-2xl text-slate-400 font-medium">
                                / {effectiveDailyGoal} kcal
                            </span>
                        </div>

                        <div className="text-sm text-slate-500 space-y-0.5">
                            <p>
                                {remainingCalories >= 0 ? (
                                    <>
                                        Restam{' '}
                                        <span className="font-semibold text-slate-800">
                                            {remainingCalories} kcal
                                        </span>{' '}
                                        ({caloriesPercent}% consumido)
                                    </>
                                ) : (
                                    <>
                                        Excedido em{' '}
                                        <span className="font-semibold text-amber-600">
                                            {Math.abs(remainingCalories)} kcal
                                        </span>{' '}
                                        ({caloriesPercent}% da meta)
                                    </>
                                )}
                            </p>
                            {isEventInCurrentWeek && (
                                <p className="text-xs text-slate-400">
                                    Meta base: {baseDailyGoal} kcal • Meta ajustada hoje: {effectiveDailyGoal} kcal
                                </p>
                            )}
                        </div>
                    </div>

                    <div className="w-full max-w-xs space-y-3">
                        <div className="flex justify-between text-sm font-medium text-slate-600">
                            <span>Progresso</span>
                            <span>{caloriesPercent}%</span>
                        </div>
                        <div className="h-4 w-full bg-slate-100 rounded-full overflow-hidden">
                            <div
                                className={`h-full rounded-full transition-all duration-700 ease-out ${
                                    remainingCalories < 0
                                        ? 'bg-gradient-to-r from-amber-500 to-rose-500'
                                        : 'bg-gradient-to-r from-primary-500 to-secondary-500'
                                }`}
                                style={{ width: `${caloriesPercent}%` }}
                            />
                        </div>
                    </div>
                </div>
            </div>

            {/* Macros Grid (4 cards) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
                {macroData.map((macro) => {
                    const maxVal = Math.max(1, Number(macro.max) || 1);
                    const val = Math.max(0, Number(macro.value) || 0);
                    const percent = Math.min(100, Math.round((val / maxVal) * 100)) || 0;
                    const Icon = macro.icon;

                    return (
                        <div key={macro.name} className="glass-panel p-5 rounded-2xl space-y-4">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2.5 min-w-0">
                                    <div
                                        className="p-2 rounded-xl text-white shadow-sm shrink-0"
                                        style={{ backgroundColor: macro.color }}
                                    >
                                        <Icon size={18} />
                                    </div>
                                    <span className="font-semibold text-slate-700 truncate">
                                        {macro.name}
                                    </span>
                                </div>
                                <span className="text-xs font-bold px-2 py-1 rounded bg-slate-100 text-slate-600 shrink-0">
                                    {percent}%
                                </span>
                            </div>

                            <div className="flex items-end gap-1">
                                <span className="text-2xl md:text-3xl font-bold text-slate-900">
                                    {val}
                                </span>
                                <span className="text-sm text-slate-500 font-medium mb-1">
                                    / {macro.max}g
                                </span>
                            </div>

                            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                                <div
                                    className="h-full rounded-full transition-all duration-700"
                                    style={{ width: `${percent}%`, backgroundColor: macro.color }}
                                />
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* Water & Steps (NEAT) Tracker Row */}
            <div className="grid md:grid-cols-2 gap-6">
                {/* Hydration */}
                <div className="glass-panel p-6 rounded-2xl space-y-4">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className="p-2.5 rounded-xl bg-sky-500 text-white shadow-sm">
                                <GlassWater size={20} />
                            </div>
                            <div>
                                <h3 className="font-bold text-slate-900">Hidratação (Água)</h3>
                                <p className="text-xs text-slate-500">Meta diária: {waterGoal} ml</p>
                            </div>
                        </div>
                        <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700">
                            {waterPercent}%
                        </span>
                    </div>

                    <div className="flex items-end justify-between">
                        <div className="flex items-end gap-1.5">
                            <span className="text-3xl font-bold text-slate-900">{waterMl}</span>
                            <span className="text-sm text-slate-500 font-medium mb-1">
                                / {waterGoal} ml
                            </span>
                        </div>
                    </div>

                    <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                            className="h-full bg-gradient-to-r from-sky-400 to-primary-600 rounded-full transition-all duration-500"
                            style={{ width: `${waterPercent}%` }}
                        />
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                        <button
                            type="button"
                            onClick={() => handleWaterAdjust(-250)}
                            disabled={savingWater || waterMl <= 0}
                            className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 transition-colors"
                        >
                            -250ml
                        </button>
                        <button
                            type="button"
                            onClick={() => handleWaterAdjust(250)}
                            disabled={savingWater}
                            className="px-3 py-1.5 rounded-xl bg-sky-50 border border-sky-200 text-xs font-semibold text-sky-700 hover:bg-sky-100 transition-colors"
                        >
                            +250ml
                        </button>
                        <button
                            type="button"
                            onClick={() => handleWaterAdjust(500)}
                            disabled={savingWater}
                            className="px-3 py-1.5 rounded-xl bg-primary-600 text-xs font-semibold text-white hover:bg-primary-700 transition-colors"
                        >
                            +500ml
                        </button>
                    </div>
                </div>

                {/* Steps / NEAT */}
                <div className="glass-panel p-6 rounded-2xl space-y-4">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className="p-2.5 rounded-xl bg-secondary-500 text-white shadow-sm">
                                <Footprints size={20} />
                            </div>
                            <div>
                                <h3 className="font-bold text-slate-900">Passos / Movimento (NEAT)</h3>
                                <p className="text-xs text-slate-500">Meta diária: 8.000 passos</p>
                            </div>
                        </div>
                        <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-secondary-50 text-secondary-700">
                            {stepsPercent}%
                        </span>
                    </div>

                    <div className="flex items-end gap-1.5">
                        <span className="text-3xl font-bold text-slate-900">
                            {steps.toLocaleString('pt-BR')}
                        </span>
                        <span className="text-sm text-slate-500 font-medium mb-1">
                            / 8.000 passos
                        </span>
                    </div>

                    <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                            className="h-full bg-gradient-to-r from-secondary-400 to-secondary-600 rounded-full transition-all duration-500"
                            style={{ width: `${stepsPercent}%` }}
                        />
                    </div>

                    <form onSubmit={handleApplySteps} className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                            type="button"
                            onClick={() => saveSteps(steps + 1000)}
                            disabled={savingSteps}
                            className="px-3 py-1.5 rounded-xl bg-secondary-50 border border-secondary-200 text-xs font-semibold text-secondary-700 hover:bg-secondary-100 transition-colors"
                        >
                            +1.000
                        </button>

                        <input
                            type="number"
                            min="0"
                            step="100"
                            value={stepsInput}
                            onChange={(e) => setStepsInput(e.target.value)}
                            aria-label="Quantidade de passos"
                            className="w-28 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-secondary-400"
                        />

                        <button
                            type="submit"
                            disabled={savingSteps}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-secondary-600 text-xs font-semibold text-white hover:bg-secondary-700 transition-colors disabled:opacity-50"
                        >
                            <Check size={14} />
                            <span>Aplicar</span>
                        </button>
                    </form>
                </div>
            </div>

            {/* Weekly Calorie Bank + Chart + Event Planner */}
            <div className="glass-card p-6 md:p-8 rounded-3xl space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div>
                        <h2 className="text-lg font-bold text-slate-900">
                            Balanço Semanal de Calorias (Banco de Calorias)
                        </h2>
                        <p className="text-sm text-slate-500">
                            Acompanhe seu orçamento da semana (Seg–Dom) e redistribua calorias para eventos.
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={handleToggleEventPanel}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-secondary-50 border border-secondary-200 text-secondary-700 text-sm font-semibold hover:bg-secondary-100 transition-colors self-start md:self-auto"
                    >
                        <CalendarPlus size={16} />
                        <span>Planejar Evento / Fim de Semana</span>
                        {isEventPanelOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>
                </div>

                {/* Summary Metrics */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="glass-panel p-4 rounded-2xl">
                        <span className="text-xs font-medium text-slate-500">Orçamento Semanal</span>
                        <div className="text-2xl font-bold text-slate-900 mt-1">
                            {bank.weeklyBudget.toLocaleString('pt-BR')}{' '}
                            <span className="text-sm font-medium text-slate-400">kcal</span>
                        </div>
                    </div>

                    <div className="glass-panel p-4 rounded-2xl">
                        <span className="text-xs font-medium text-slate-500">Consumido na Semana</span>
                        <div className="text-2xl font-bold text-primary-600 mt-1">
                            {bank.weeklyConsumed.toLocaleString('pt-BR')}{' '}
                            <span className="text-sm font-medium text-slate-400">kcal</span>
                        </div>
                    </div>

                    <div className="glass-panel p-4 rounded-2xl">
                        <span className="text-xs font-medium text-slate-500">
                            Saldo Semanal ({bank.remainingDaysCount}d restantes)
                        </span>
                        <div
                            className={`text-2xl font-bold mt-1 ${
                                bank.weeklyRemaining >= 0 ? 'text-emerald-600' : 'text-amber-600'
                            }`}
                        >
                            {bank.weeklyRemaining >= 0 ? '+' : ''}
                            {bank.weeklyRemaining.toLocaleString('pt-BR')}{' '}
                            <span className="text-sm font-medium text-slate-400">kcal</span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Média disponível: {bank.avgRemainingPerDay.toLocaleString('pt-BR')} kcal/dia
                        </p>
                    </div>
                </div>

                {/* Active Planned Event Banner */}
                {plannedEvent && Number(plannedEvent.extraCalories) > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-secondary-50/80 border border-secondary-200 rounded-2xl px-4 py-3">
                        <div className="text-sm text-slate-800 space-y-0.5">
                            <div className="font-semibold text-secondary-900">
                                {plannedEvent.name || 'Evento planejado'} •{' '}
                                <span className="capitalize">
                                    {formatDatePtBr(plannedEvent.dateKey, todayKey)}
                                </span>
                            </div>
                            {isEventInCurrentWeek ? (
                                <p className="text-xs text-secondary-800">
                                    Redução de {bank.dailyReduction} kcal nos outros 6 dias para liberar +
                                    {plannedEvent.extraCalories} kcal no evento
                                </p>
                            ) : (
                                <p className="text-xs text-slate-600">
                                    Evento salvo (+{plannedEvent.extraCalories} kcal) fora da semana selecionada.
                                </p>
                            )}
                        </div>

                        <button
                            type="button"
                            onClick={handleRemovePlannedEvent}
                            disabled={savingEvent}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-rose-600 text-xs font-semibold hover:bg-rose-50 transition-colors self-start sm:self-auto shrink-0"
                        >
                            <Trash2 size={14} />
                            <span>Remover Evento</span>
                        </button>
                    </div>
                )}

                {/* Collapsible Event Planner Form */}
                {isEventPanelOpen && (
                    <form
                        onSubmit={handleSavePlannedEvent}
                        className="bg-slate-50/80 border border-slate-200 rounded-2xl p-5 space-y-4"
                    >
                        <div className="grid sm:grid-cols-3 gap-4">
                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                                    Nome do Evento
                                </label>
                                <input
                                    type="text"
                                    value={eventName}
                                    onChange={(e) => setEventName(e.target.value)}
                                    placeholder="Ex: Churrasco sábado"
                                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-secondary-400"
                                />
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                                    Dia da Semana
                                </label>
                                <select
                                    value={eventDateKey}
                                    onChange={(e) => setEventDateKey(e.target.value)}
                                    className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-secondary-400"
                                >
                                    {weekDateKeys.map((key, idx) => (
                                        <option key={key} value={key}>
                                            {WEEKDAY_SHORT[idx]} — {formatDatePtBr(key, todayKey)}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                                    Calorias Extras (kcal)
                                </label>
                                <div className="flex items-center gap-2">
                                    <input
                                        type="number"
                                        min="50"
                                        step="50"
                                        value={eventExtraCalories}
                                        onChange={(e) => setEventExtraCalories(e.target.value)}
                                        className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-secondary-400"
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                                <span className="text-xs font-medium text-slate-500">Sugestões:</span>
                                {EXTRA_CALORIE_PRESETS.map((preset) => (
                                    <button
                                        key={preset}
                                        type="button"
                                        onClick={() => setEventExtraCalories(String(preset))}
                                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                                            Number(eventExtraCalories) === preset
                                                ? 'bg-secondary-600 text-white border-secondary-600'
                                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                                        }`}
                                    >
                                        +{preset} kcal
                                    </button>
                                ))}
                            </div>

                            <button
                                type="submit"
                                disabled={savingEvent || Number(eventExtraCalories) <= 0}
                                className="px-4 py-2 rounded-xl bg-secondary-600 text-white text-sm font-semibold hover:bg-secondary-700 transition-colors disabled:opacity-50"
                            >
                                {savingEvent ? 'Salvando...' : 'Aplicar ao Banco Semanal'}
                            </button>
                        </div>
                    </form>
                )}

                {/* Recharts Weekly Bar Chart */}
                <div className="w-full">
                    <div className="h-[220px] w-full">
                        <ResponsiveContainer width="100%" height={220}>
                            <BarChart
                                data={weeklyChartData}
                                margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
                            >
                                <XAxis
                                    dataKey="label"
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fill: '#64748b', fontSize: 12, fontWeight: 600 }}
                                />
                                <YAxis
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fill: '#94a3b8', fontSize: 11 }}
                                />
                                <Tooltip
                                    content={<WeeklyChartTooltip />}
                                    cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                                />
                                <ReferenceLine
                                    y={baseDailyGoal}
                                    stroke="#94a3b8"
                                    strokeDasharray="4 4"
                                />
                                <Bar dataKey="calories" radius={[8, 8, 0, 0]} maxBarSize={44}>
                                    {weeklyChartData.map((entry) => {
                                        let fillColor = '#38bdf8';
                                        if (entry.isEventDay) {
                                            fillColor = '#8b5cf6';
                                        } else if (entry.isSelected) {
                                            fillColor = '#0284c7';
                                        } else if (entry.isOver) {
                                            fillColor = '#f59e0b';
                                        } else if (entry.calories === 0) {
                                            fillColor = '#e2e8f0';
                                        }
                                        return <Cell key={entry.dateKey} fill={fillColor} />;
                                    })}
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 mt-3 justify-center sm:justify-start">
                        <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-primary-600" />
                            Dia selecionado
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-secondary-500" />
                            Evento planejado
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                            Acima da meta
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                            <span className="w-4 border-t-2 border-dashed border-slate-400" />
                            Meta base ({baseDailyGoal} kcal)
                        </span>
                    </div>
                </div>
            </div>

            {/* Quick Action CTAs */}
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Link
                    to="/log"
                    className="group glass-card p-5 rounded-2xl flex items-center justify-between hover:border-primary-200 transition-all cursor-pointer"
                >
                    <div className="flex items-center gap-3.5">
                        <div className="bg-green-100 p-3.5 rounded-full text-green-600 group-hover:scale-110 transition-transform">
                            <Activity size={22} />
                        </div>
                        <div>
                            <h3 className="font-bold text-slate-900">Registrar Refeição</h3>
                            <p className="text-xs text-slate-500">Adicione o que comeu</p>
                        </div>
                    </div>
                    <ChevronRight className="text-slate-300 group-hover:text-primary-500 transition-colors shrink-0" />
                </Link>

                <Link
                    to="/progress"
                    className="group glass-card p-5 rounded-2xl flex items-center justify-between hover:border-primary-200 transition-all cursor-pointer"
                >
                    <div className="flex items-center gap-3.5">
                        <div className="bg-sky-100 p-3.5 rounded-full text-sky-600 group-hover:scale-110 transition-transform">
                            <Scale size={22} />
                        </div>
                        <div>
                            <h3 className="font-bold text-slate-900">Evolução & Peso</h3>
                            <p className="text-xs text-slate-500">Tendências e metas</p>
                        </div>
                    </div>
                    <ChevronRight className="text-slate-300 group-hover:text-primary-500 transition-colors shrink-0" />
                </Link>

                <Link
                    to="/mealplan"
                    className="group glass-card p-5 rounded-2xl flex items-center justify-between hover:border-primary-200 transition-all cursor-pointer"
                >
                    <div className="flex items-center gap-3.5">
                        <div className="bg-amber-100 p-3.5 rounded-full text-amber-600 group-hover:scale-110 transition-transform">
                            <CalendarDays size={22} />
                        </div>
                        <div>
                            <h3 className="font-bold text-slate-900">Cardápio IA</h3>
                            <p className="text-xs text-slate-500">Plano de refeições</p>
                        </div>
                    </div>
                    <ChevronRight className="text-slate-300 group-hover:text-primary-500 transition-colors shrink-0" />
                </Link>

                <Link
                    to="/assistant"
                    className="group glass-card p-5 rounded-2xl flex items-center justify-between hover:border-primary-200 transition-all cursor-pointer"
                >
                    <div className="flex items-center gap-3.5">
                        <div className="bg-purple-100 p-3.5 rounded-full text-purple-600 group-hover:scale-110 transition-transform">
                            <MessageSquare size={22} />
                        </div>
                        <div>
                            <h3 className="font-bold text-slate-900">Assistente IA</h3>
                            <p className="text-xs text-slate-500">Tire dúvidas da dieta</p>
                        </div>
                    </div>
                    <ChevronRight className="text-slate-300 group-hover:text-primary-500 transition-colors shrink-0" />
                </Link>
            </div>
        </div>
    );
}
