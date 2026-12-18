import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../firebase';
import { collection, doc, getDoc, getDocs, setDoc, deleteDoc } from 'firebase/firestore';
import { getLocalDateKey, formatDatePtBr, shiftDateKey } from '../utils/date';
import { calculateBMR, calculateCalorieTarget, calculateMacros } from '../utils/nutrition';
import {
    calculateMovingAverage,
    buildMilestones,
    estimateGoalDate,
    shouldSuggestRecalibration,
    detectPlateauAndDietBreak,
} from '../utils/weightLoss';
import {
    ResponsiveContainer,
    LineChart,
    Line,
    XAxis,
    YAxis,
    Tooltip,
    ReferenceLine,
    CartesianGrid,
} from 'recharts';
import {
    Scale,
    Target,
    TrendingDown,
    CheckCircle2,
    Circle,
    AlertTriangle,
    Sparkles,
    Trash2,
    Ruler,
    RefreshCw,
    ShieldCheck,
    Activity,
    ArrowRight,
    ClipboardCheck,
    Loader2,
} from 'lucide-react';
import clsx from 'clsx';

function CustomWeightTooltip({ active, payload, label }) {
    if (!active || !payload || payload.length === 0) return null;
    const point = payload[0]?.payload;
    if (!point) return null;

    return (
        <div className="bg-white/95 backdrop-blur-md border border-slate-200 rounded-xl p-3 shadow-lg text-xs space-y-1">
            <p className="font-bold text-slate-800">{formatDatePtBr(label)}</p>
            <p className="text-slate-600">
                Peso medido: <span className="font-semibold text-slate-900">{point.weight} kg</span>
            </p>
            <p className="text-primary-600">
                Média móvel (7d): <span className="font-bold">{point.avg7d} kg</span>
            </p>
            {point.waist ? (
                <p className="text-secondary-600">
                    Cintura: <span className="font-semibold">{point.waist} cm</span>
                </p>
            ) : null}
        </div>
    );
}

export default function Progress() {
    const { currentUser } = useAuth();
    const [loading, setLoading] = useState(true);
    const [savingWeight, setSavingWeight] = useState(false);
    const [savingCheckin, setSavingCheckin] = useState(false);
    const [recalibrating, setRecalibrating] = useState(false);
    const [togglingDietBreak, setTogglingDietBreak] = useState(false);

    const [profile, setProfile] = useState({});
    const [macros, setMacros] = useState({});
    const [lastCalibratedWeight, setLastCalibratedWeight] = useState(null);
    const [weightEntries, setWeightEntries] = useState([]);
    const [checkIns, setCheckIns] = useState([]);

    const [feedback, setFeedback] = useState({ type: '', text: '' });

    // Weight registration form
    const [weightForm, setWeightForm] = useState(() => ({
        date: getLocalDateKey(),
        weight: '',
        waist: '',
        note: '',
    }));

    // Weekly check-in form
    const [checkinForm, setCheckinForm] = useState({
        hunger: 3,
        energy: 3,
        adherence: 80,
        notes: '',
    });

    function showFeedback(type, text) {
        setFeedback({ type, text });
    }

    useEffect(() => {
        async function loadProgressData() {
            if (!currentUser) return;
            try {
                const userRef = doc(db, 'users', currentUser.uid);
                const weightsRef = collection(db, 'users', currentUser.uid, 'weights');
                const checkinsRef = collection(db, 'users', currentUser.uid, 'checkins');

                const [userSnap, weightsSnap, checkinsSnap] = await Promise.all([
                    getDoc(userRef),
                    getDocs(weightsRef),
                    getDocs(checkinsRef),
                ]);

                if (userSnap.exists()) {
                    const data = userSnap.data() || {};
                    const userProfile = data.profile || {};
                    setProfile(userProfile);
                    setMacros(data.macros || {});
                    const rawCalibrated =
                        userProfile.lastCalibratedWeight ||
                        data.lastCalibratedWeight ||
                        userProfile.startWeight ||
                        userProfile.weight ||
                        null;
                    const parsedCalibrated = Number(rawCalibrated);
                    setLastCalibratedWeight(
                        Number.isFinite(parsedCalibrated) && parsedCalibrated > 0 ? parsedCalibrated : null
                    );
                }

                const loadedWeights = weightsSnap.docs
                    .map((d) => {
                        const data = d.data() || {};
                        return {
                            id: d.id,
                            date: data.date || d.id,
                            weight: Number(data.weight),
                            waist: data.waist !== null && data.waist !== undefined && data.waist !== '' ? Number(data.waist) : null,
                            note: data.note || '',
                        };
                    })
                    .filter((item) => typeof item.date === 'string' && Number.isFinite(item.weight) && item.weight > 0);

                const loadedCheckins = checkinsSnap.docs
                    .map((d) => {
                        const data = d.data() || {};
                        return {
                            id: d.id,
                            date: data.date || d.id,
                            hunger: Number(data.hunger || 3),
                            energy: Number(data.energy || 3),
                            adherence: Number(data.adherence ?? 80),
                            notes: data.notes || '',
                        };
                    })
                    .filter((item) => typeof item.date === 'string');

                setWeightEntries(loadedWeights);
                setCheckIns(loadedCheckins);
            } catch (err) {
                console.error('Erro ao carregar progresso:', err);
                setFeedback({ type: 'error', text: 'Não foi possível carregar seu histórico de progresso.' });
            } finally {
                setLoading(false);
            }
        }

        loadProgressData();
    }, [currentUser]);

    const sortedWeightsAsc = useMemo(
        () => [...weightEntries].sort((a, b) => a.date.localeCompare(b.date)),
        [weightEntries]
    );

    const sortedWeightsDesc = useMemo(
        () => [...weightEntries].sort((a, b) => b.date.localeCompare(a.date)),
        [weightEntries]
    );

    const sortedCheckinsDesc = useMemo(
        () => [...checkIns].sort((a, b) => b.date.localeCompare(a.date)),
        [checkIns]
    );

    const movingAvgData = useMemo(
        () => calculateMovingAverage(sortedWeightsAsc, 7),
        [sortedWeightsAsc]
    );

    const currentWeight = useMemo(() => {
        if (sortedWeightsAsc.length > 0) {
            return Number(sortedWeightsAsc[sortedWeightsAsc.length - 1].weight);
        }
        const profileWeight = Number(profile?.weight);
        return Number.isFinite(profileWeight) && profileWeight > 0 ? profileWeight : null;
    }, [sortedWeightsAsc, profile]);

    const startWeight = useMemo(() => {
        const profileStart = Number(profile?.startWeight);
        if (Number.isFinite(profileStart) && profileStart > 0) return profileStart;
        if (sortedWeightsAsc.length > 0) return Number(sortedWeightsAsc[0].weight);
        return currentWeight;
    }, [profile, sortedWeightsAsc, currentWeight]);

    const targetWeight = useMemo(() => {
        const tw = Number(profile?.targetWeight);
        return Number.isFinite(tw) && tw > 0 ? tw : null;
    }, [profile]);

    const dailyDeficitKcal = useMemo(() => {
        const basal = Number(profile?.basal);
        const activity = Number(profile?.activityLevel || 1.2);
        const goalCalories = Number(macros?.calories || profile?.targetCalories || profile?.tmb);

        if (Number.isFinite(basal) && basal > 0 && Number.isFinite(goalCalories) && goalCalories > 0) {
            const tdee = Math.round(basal * activity);
            const diff = tdee - goalCalories;
            if (diff > 50) return diff;
        }
        if (profile?.goalType === 'cut' && Number(profile?.deficitPercent) > 0 && Number.isFinite(basal) && basal > 0) {
            return Math.round(basal * activity * (Number(profile.deficitPercent) / 100));
        }
        return 500;
    }, [profile, macros]);

    const milestoneSummary = useMemo(() => {
        if (!startWeight || !currentWeight || !targetWeight) return null;
        return buildMilestones({
            startWeight,
            currentWeight,
            targetWeight,
            stepKg: 2,
        });
    }, [startWeight, currentWeight, targetWeight]);

    const goalProjection = useMemo(() => {
        if (!currentWeight || !targetWeight) return null;
        return estimateGoalDate({
            weightEntries: sortedWeightsAsc,
            currentWeight,
            targetWeight,
            dailyDeficitKcal,
            referenceDateKey: getLocalDateKey(),
        });
    }, [sortedWeightsAsc, currentWeight, targetWeight, dailyDeficitKcal]);

    const recalibrationStatus = useMemo(
        () =>
            shouldSuggestRecalibration({
                lastCalibratedWeight: lastCalibratedWeight ?? startWeight ?? currentWeight,
                currentWeight,
                thresholdKg: 5,
            }),
        [lastCalibratedWeight, startWeight, currentWeight]
    );

    const plateauStatus = useMemo(
        () =>
            detectPlateauAndDietBreak({
                weightEntries: sortedWeightsAsc,
                checkIns,
                dietStartDate: profile?.dietStartDate || sortedWeightsAsc[0]?.date,
                dietBreakActive: Boolean(profile?.dietBreakActive),
                todayKey: getLocalDateKey(),
            }),
        [sortedWeightsAsc, checkIns, profile]
    );

    async function handleSaveWeight(e) {
        e.preventDefault();
        if (!currentUser) return;

        const parsedWeight = Number(weightForm.weight);
        if (!weightForm.date || !Number.isFinite(parsedWeight) || parsedWeight <= 0) {
            showFeedback('error', 'Informe uma data válida e um peso maior que zero.');
            return;
        }

        const parsedWaist =
            weightForm.waist !== '' && Number.isFinite(Number(weightForm.waist)) && Number(weightForm.waist) > 0
                ? Number(weightForm.waist)
                : null;

        setSavingWeight(true);
        setFeedback({ type: '', text: '' });

        try {
            const entry = {
                date: weightForm.date,
                weight: parsedWeight,
                waist: parsedWaist,
                note: weightForm.note.trim(),
                updatedAt: new Date().toISOString(),
            };

            await setDoc(doc(db, 'users', currentUser.uid, 'weights', weightForm.date), entry, { merge: true });

            const latestExistingDate =
                sortedWeightsAsc.length > 0 ? sortedWeightsAsc[sortedWeightsAsc.length - 1].date : '';

            const nextEntries = [
                ...weightEntries.filter((w) => w.date !== weightForm.date),
                { id: weightForm.date, ...entry },
            ];
            setWeightEntries(nextEntries);

            if (!latestExistingDate || weightForm.date >= latestExistingDate) {
                const earliestAfter = [...nextEntries].sort((a, b) => a.date.localeCompare(b.date))[0];
                const nextProfile = {
                    ...profile,
                    weight: parsedWeight,
                    startWeight: profile?.startWeight ? Number(profile.startWeight) : earliestAfter.weight,
                };
                await setDoc(
                    doc(db, 'users', currentUser.uid),
                    { profile: nextProfile, updatedAt: new Date().toISOString() },
                    { merge: true }
                );
                setProfile(nextProfile);
            }

            setWeightForm((prev) => ({ ...prev, weight: '', waist: '', note: '' }));
            showFeedback('success', `Peso de ${formatDatePtBr(weightForm.date)} salvo com sucesso!`);
        } catch (err) {
            console.error('Erro ao salvar peso:', err);
            showFeedback('error', 'Erro ao registrar peso. Tente novamente.');
        } finally {
            setSavingWeight(false);
        }
    }

    async function handleDeleteWeight(entry) {
        if (!currentUser || !entry?.date) return;
        try {
            await deleteDoc(doc(db, 'users', currentUser.uid, 'weights', entry.id || entry.date));
            setWeightEntries((prev) => prev.filter((w) => w.date !== entry.date));
            showFeedback('success', `Registro de ${formatDatePtBr(entry.date)} removido.`);
        } catch (err) {
            console.error('Erro ao excluir peso:', err);
            showFeedback('error', 'Não foi possível excluir este registro.');
        }
    }

    function buildRecalculatedTargets(weightToUse, nextDietBreakActive) {
        const gender = profile?.gender || 'male';
        const activityLevel = Number(profile?.activityLevel || 1.2);
        const goalType = profile?.goalType || 'cut';
        const deficitPercent = Number(profile?.deficitPercent ?? 20);
        const proteinMult = Number(profile?.proteinMult || 2.0);
        const fatPercent = Number(profile?.fatPercent || 25);

        let computedBmr = Number(profile?.basal || 0);
        const hasBodyFat =
            profile?.bodyFatPercent !== '' &&
            profile?.bodyFatPercent !== null &&
            profile?.bodyFatPercent !== undefined &&
            Number.isFinite(Number(profile.bodyFatPercent));
        const hasMifflinInputs = Number(profile?.height) > 0 && Number(profile?.age) > 0;

        if (hasBodyFat || hasMifflinInputs) {
            const bmrRes = calculateBMR({
                weight: weightToUse,
                height: profile?.height,
                age: profile?.age,
                gender,
                bodyFatPercent: profile?.bodyFatPercent,
            });
            computedBmr = bmrRes.bmr;
        } else if (computedBmr <= 0) {
            throw new Error('Complete Altura e Idade no Perfil antes de recalibrar suas metas.');
        }

        const calRes = calculateCalorieTarget({
            bmr: computedBmr,
            activityLevel,
            goalType,
            deficitPercent,
            gender,
            dietBreakActive: nextDietBreakActive,
        });

        const macroRes = calculateMacros({
            weight: weightToUse,
            targetWeight: profile?.targetWeight,
            height: profile?.height,
            targetCalories: calRes.targetCalories,
            proteinMult,
            fatPercent,
            gender,
            bodyFatPercent: profile?.bodyFatPercent,
        });

        return {
            bmr: computedBmr,
            targetCalories: calRes.targetCalories,
            nextMacros: {
                calories: macroRes.calories,
                protein: macroRes.protein,
                carbs: macroRes.carbs,
                fat: macroRes.fat,
                fiber: macroRes.fiber,
                waterMl: macroRes.waterMl,
            },
        };
    }

    async function handleRecalibrate() {
        if (!currentUser || !currentWeight) return;
        setRecalibrating(true);
        setFeedback({ type: '', text: '' });

        try {
            const { bmr, targetCalories, nextMacros } = buildRecalculatedTargets(
                currentWeight,
                Boolean(profile?.dietBreakActive)
            );

            const nextProfile = {
                ...profile,
                weight: currentWeight,
                basal: bmr,
                tmb: targetCalories,
                targetCalories,
                lastCalibratedWeight: currentWeight,
            };

            await setDoc(
                doc(db, 'users', currentUser.uid),
                {
                    profile: nextProfile,
                    macros: nextMacros,
                    lastCalibratedWeight: currentWeight,
                    updatedAt: new Date().toISOString(),
                },
                { merge: true }
            );

            setProfile(nextProfile);
            setMacros(nextMacros);
            setLastCalibratedWeight(currentWeight);
            showFeedback(
                'success',
                `Metas recalibradas para ${currentWeight} kg! Nova meta: ${nextMacros.calories} kcal (${nextMacros.protein}g P / ${nextMacros.carbs}g C / ${nextMacros.fat}g G).`
            );
        } catch (err) {
            console.error('Erro ao recalibrar:', err);
            showFeedback('error', err.message || 'Erro ao recalibrar metas.');
        } finally {
            setRecalibrating(false);
        }
    }

    async function handleToggleDietBreak() {
        if (!currentUser) return;
        const weightRef = currentWeight || Number(profile?.weight);
        if (!weightRef || weightRef <= 0) {
            showFeedback('error', 'Registre seu peso atual antes de ativar o Diet Break.');
            return;
        }

        setTogglingDietBreak(true);
        setFeedback({ type: '', text: '' });

        try {
            const nextActive = !profile?.dietBreakActive;
            const todayKey = getLocalDateKey();
            const dietBreakUntil = nextActive ? shiftDateKey(todayKey, 7) : null;

            const { bmr, targetCalories, nextMacros } = buildRecalculatedTargets(weightRef, nextActive);

            const nextProfile = {
                ...profile,
                basal: bmr,
                tmb: targetCalories,
                targetCalories,
                dietBreakActive: nextActive,
                dietBreakUntil,
            };

            await setDoc(
                doc(db, 'users', currentUser.uid),
                {
                    profile: nextProfile,
                    macros: nextMacros,
                    updatedAt: new Date().toISOString(),
                },
                { merge: true }
            );

            setProfile(nextProfile);
            setMacros(nextMacros);
            showFeedback(
                'success',
                nextActive
                    ? `Diet Break ativado até ${formatDatePtBr(dietBreakUntil)}! Meta ajustada para manutenção (${nextMacros.calories} kcal).`
                    : `Diet Break desativado. Meta retornada para ${nextMacros.calories} kcal.`
            );
        } catch (err) {
            console.error('Erro ao alternar Diet Break:', err);
            showFeedback('error', err.message || 'Não foi possível atualizar o Diet Break.');
        } finally {
            setTogglingDietBreak(false);
        }
    }

    async function handleSaveCheckin(e) {
        e.preventDefault();
        if (!currentUser) return;

        setSavingCheckin(true);
        setFeedback({ type: '', text: '' });

        try {
            const todayKey = getLocalDateKey();
            const checkinDoc = {
                date: todayKey,
                hunger: Number(checkinForm.hunger),
                energy: Number(checkinForm.energy),
                adherence: Number(checkinForm.adherence),
                notes: checkinForm.notes.trim(),
                updatedAt: new Date().toISOString(),
            };

            await setDoc(doc(db, 'users', currentUser.uid, 'checkins', todayKey), checkinDoc, { merge: true });

            setCheckIns((prev) => [
                ...prev.filter((c) => c.date !== todayKey),
                { id: todayKey, ...checkinDoc },
            ]);
            setCheckinForm((prev) => ({ ...prev, notes: '' }));
            showFeedback('success', 'Check-in semanal registrado com sucesso!');
        } catch (err) {
            console.error('Erro ao salvar check-in:', err);
            showFeedback('error', 'Não foi possível salvar seu check-in.');
        } finally {
            setSavingCheckin(false);
        }
    }

    if (loading) {
        return (
            <div className="max-w-5xl mx-auto p-8 text-center text-slate-500 flex items-center justify-center gap-2">
                <Loader2 size={20} className="animate-spin text-primary-600" />
                Carregando sua jornada...
            </div>
        );
    }

    return (
        <div className="space-y-6 max-w-5xl mx-auto pb-20">
            {/* Header */}
            <div className="flex items-start justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">Progresso & Jornada</h1>
                    <p className="text-slate-500 text-sm mt-1">
                        Acompanhe seu peso, tendência real em 7 dias, marcos e ajustes metabólicos
                    </p>
                </div>
                <div className="bg-primary-100 p-3 rounded-2xl text-primary-600 flex-shrink-0">
                    <TrendingDown size={24} />
                </div>
            </div>

            {/* Feedback Banner */}
            {feedback.text && (
                <div
                    className={clsx(
                        'p-4 rounded-2xl border text-sm font-medium',
                        feedback.type === 'error'
                            ? 'bg-red-50 border-red-200 text-red-700'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    )}
                >
                    {feedback.text}
                </div>
            )}

            {/* Smart Alerts: Recalibration, Plateau & Diet Break */}
            <div className="space-y-3">
                {recalibrationStatus.needed && (
                    <div className="glass-card p-5 rounded-2xl border-l-4 border-l-amber-500 flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="flex items-start gap-3">
                            <div className="p-2.5 bg-amber-100 text-amber-700 rounded-xl flex-shrink-0">
                                <AlertTriangle size={20} />
                            </div>
                            <div>
                                <h3 className="font-bold text-slate-900 text-sm">
                                    Hora de recalibrar suas metas ({recalibrationStatus.deltaKg} kg perdidos desde a última calibração)
                                </h3>
                                <p className="text-xs text-slate-600 mt-1">
                                    Com menos peso corporal, seu gasto energético diário diminui. Recalcule TMB e macros para manter o ritmo com segurança.
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={handleRecalibrate}
                            disabled={recalibrating}
                            className="flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-600 text-white font-semibold px-4 py-2.5 rounded-xl text-sm transition-all shadow-md active:scale-95 disabled:opacity-60 flex-shrink-0"
                        >
                            {recalibrating ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
                            Recalibrar Metas Agora
                        </button>
                    </div>
                )}

                <div
                    className={clsx(
                        'glass-card p-5 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-4 border-l-4',
                        profile?.dietBreakActive
                            ? 'border-l-secondary-500 bg-secondary-50/40'
                            : plateauStatus.dietBreakRecommended || plateauStatus.plateau
                              ? 'border-l-primary-500'
                              : 'border-l-slate-300'
                    )}
                >
                    <div className="flex items-start gap-3">
                        <div
                            className={clsx(
                                'p-2.5 rounded-xl flex-shrink-0',
                                profile?.dietBreakActive
                                    ? 'bg-secondary-100 text-secondary-700'
                                    : 'bg-primary-100 text-primary-600'
                            )}
                        >
                            {profile?.dietBreakActive ? <ShieldCheck size={20} /> : <Sparkles size={20} />}
                        </div>
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="font-bold text-slate-900 text-sm">
                                    {profile?.dietBreakActive
                                        ? 'Diet Break Ativo (Modo Manutenção)'
                                        : plateauStatus.dietBreakRecommended
                                          ? `Diet Break Recomendado (${plateauStatus.weeksInDeficit} semanas em déficit)`
                                          : plateauStatus.plateau
                                            ? 'Possível Platô Detectado (14 dias estáveis)'
                                            : 'Estratégia & Diet Break'}
                                </h3>
                                {profile?.dietBreakActive && profile?.dietBreakUntil && (
                                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-secondary-100 text-secondary-700">
                                        Até {formatDatePtBr(profile.dietBreakUntil)}
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-slate-600 mt-1">
                                {profile?.dietBreakActive
                                    ? 'Suas calorias estão temporariamente em manutenção para reduzir fadiga metabólica, controlar a fome e proteger sua massa magra.'
                                    : plateauStatus.suggestion ||
                                      'Ative um Diet Break de 7 dias em manutenção sempre que sentir fadiga acumulada ou completar 8–10 semanas de déficit.'}
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={handleToggleDietBreak}
                        disabled={togglingDietBreak}
                        className={clsx(
                            'flex items-center justify-center gap-2 font-semibold px-4 py-2.5 rounded-xl text-sm transition-all active:scale-95 disabled:opacity-60 flex-shrink-0',
                            profile?.dietBreakActive
                                ? 'bg-slate-800 hover:bg-slate-900 text-white'
                                : 'bg-secondary-600 hover:bg-secondary-700 text-white shadow-md shadow-secondary-200'
                        )}
                    >
                        {togglingDietBreak ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                        {profile?.dietBreakActive ? 'Desativar Diet Break' : 'Ativar Diet Break (7 dias)'}
                    </button>
                </div>
            </div>

            {/* Milestones & Goal Projection Card */}
            <div className="glass-card p-6 rounded-2xl space-y-5">
                <div className="flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-primary-100 text-primary-600 rounded-xl">
                            <Target size={20} />
                        </div>
                        <div>
                            <h2 className="font-bold text-slate-900 text-base">Marcos da Jornada & Projeção</h2>
                            <p className="text-xs text-slate-500">
                                Metas intermediárias de 2 kg para manter o foco no longo prazo
                            </p>
                        </div>
                    </div>
                    {targetWeight && (
                        <span className="text-xs font-bold px-3 py-1 rounded-full bg-primary-50 text-primary-700 border border-primary-100">
                            Alvo: {targetWeight} kg
                        </span>
                    )}
                </div>

                {!targetWeight ? (
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                            <p className="font-semibold text-slate-800 text-sm">Defina seu Peso Alvo para liberar os marcos</p>
                            <p className="text-xs text-slate-500 mt-1">
                                Configure seu Peso Alvo no Perfil para acompanhar marcos de 2 kg e estimativa realista da data de chegada.
                            </p>
                        </div>
                        <Link
                            to="/settings"
                            className="inline-flex items-center gap-1.5 bg-primary-600 hover:bg-primary-700 text-white text-sm font-semibold px-4 py-2.5 rounded-xl transition-colors flex-shrink-0"
                        >
                            Definir Peso Alvo
                            <ArrowRight size={16} />
                        </Link>
                    </div>
                ) : !currentWeight ? (
                    <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 text-sm text-slate-600">
                        Registre sua primeira pesagem abaixo para começar a acompanhar seus marcos até {targetWeight} kg.
                    </div>
                ) : (
                    <>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                            <div className="glass-panel p-4 rounded-xl">
                                <p className="text-xs text-slate-500">Eliminado</p>
                                <p className="text-2xl font-black text-emerald-600 mt-0.5">
                                    {milestoneSummary?.lostKg ?? 0} <span className="text-xs font-semibold">kg</span>
                                </p>
                            </div>
                            <div className="glass-panel p-4 rounded-xl">
                                <p className="text-xs text-slate-500">Faltam</p>
                                <p className="text-2xl font-black text-primary-600 mt-0.5">
                                    {milestoneSummary?.remainingKg ?? 0} <span className="text-xs font-semibold">kg</span>
                                </p>
                            </div>
                            <div className="glass-panel p-4 rounded-xl">
                                <p className="text-xs text-slate-500">Ritmo Estimado</p>
                                <p className="text-2xl font-black text-slate-800 mt-0.5">
                                    {goalProjection?.weeklyRateKg ?? 0} <span className="text-xs font-semibold">kg/sem</span>
                                </p>
                            </div>
                            <div className="glass-panel p-4 rounded-xl">
                                <p className="text-xs text-slate-500">Previsão da Meta</p>
                                <p className="text-sm font-bold text-secondary-700 mt-1.5">
                                    {goalProjection?.source === 'achieved'
                                        ? 'Meta atingida! 🎉'
                                        : formatDatePtBr(goalProjection?.estimatedDateKey)}
                                </p>
                                <p className="text-[11px] text-slate-400">
                                    {goalProjection?.source === 'trend'
                                        ? 'Tendência real (7d)'
                                        : goalProjection?.source === 'deficit'
                                          ? 'Pelo déficit calórico'
                                          : 'Parabéns!'}
                                </p>
                            </div>
                        </div>

                        {/* Progress bar */}
                        <div className="space-y-2">
                            <div className="flex justify-between text-xs font-semibold text-slate-600">
                                <span>
                                    Início: {startWeight} kg → Atual: {currentWeight} kg
                                </span>
                                <span>{milestoneSummary?.progressPercent ?? 0}% concluído</span>
                            </div>
                            <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                    className="h-full bg-gradient-to-r from-primary-500 to-emerald-500 rounded-full transition-all duration-700"
                                    style={{ width: `${milestoneSummary?.progressPercent ?? 0}%` }}
                                />
                            </div>
                        </div>

                        {/* Milestone Pills */}
                        {milestoneSummary?.milestones?.length > 0 && (
                            <div className="space-y-2">
                                <p className="text-xs font-semibold text-slate-600">Marcos intermediários</p>
                                <div className="flex flex-wrap gap-2">
                                    {milestoneSummary.milestones.map((m) => (
                                        <div
                                            key={m.targetKg}
                                            className={clsx(
                                                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors',
                                                m.achieved
                                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                                    : 'bg-slate-50 border-slate-200 text-slate-500'
                                            )}
                                        >
                                            {m.achieved ? (
                                                <CheckCircle2 size={14} className="text-emerald-600" />
                                            ) : (
                                                <Circle size={14} className="text-slate-400" />
                                            )}
                                            <span>{m.label}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </>
                )}
            </div>

            {/* Weight Trend Chart */}
            <div className="glass-card p-6 rounded-2xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-primary-100 text-primary-600 rounded-xl">
                            <Activity size={20} />
                        </div>
                        <div>
                            <h2 className="font-bold text-slate-900 text-base">Tendência do Peso (Média Móvel 7 Dias)</h2>
                            <p className="text-xs text-slate-500">
                                A média móvel de 7 dias filtra retenção de água e oscilações normais da balança.
                            </p>
                        </div>
                    </div>
                </div>

                {movingAvgData.length === 0 ? (
                    <div className="h-56 flex items-center justify-center bg-slate-50/70 rounded-2xl border border-dashed border-slate-200 text-sm text-slate-500 px-4 text-center">
                        Registre seu peso regularmente para visualizar a curva da média móvel de 7 dias.
                    </div>
                ) : (
                    <div className="h-72 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={movingAvgData} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                                <XAxis
                                    dataKey="date"
                                    tickFormatter={(val) => {
                                        const parts = String(val).split('-');
                                        return parts.length === 3 ? `${parts[2]}/${parts[1]}` : val;
                                    }}
                                    tick={{ fontSize: 11, fill: '#64748b' }}
                                />
                                <YAxis
                                    domain={['dataMin - 2', 'dataMax + 2']}
                                    tick={{ fontSize: 11, fill: '#64748b' }}
                                    width={42}
                                    unit="kg"
                                />
                                <Tooltip content={<CustomWeightTooltip />} />
                                {targetWeight && (
                                    <ReferenceLine
                                        y={targetWeight}
                                        stroke="#10b981"
                                        strokeDasharray="6 4"
                                        label={{
                                            value: `Meta ${targetWeight} kg`,
                                            position: 'insideTopRight',
                                            fill: '#059669',
                                            fontSize: 11,
                                            fontWeight: 600,
                                        }}
                                    />
                                )}
                                <Line
                                    type="monotone"
                                    dataKey="weight"
                                    name="Peso medido"
                                    stroke="#94a3b8"
                                    strokeWidth={1.5}
                                    strokeDasharray="4 4"
                                    dot={{ r: 3, fill: '#94a3b8' }}
                                    activeDot={{ r: 5 }}
                                />
                                <Line
                                    type="monotone"
                                    dataKey="avg7d"
                                    name="Média móvel 7d"
                                    stroke="#0284c7"
                                    strokeWidth={3}
                                    dot={false}
                                    activeDot={{ r: 6 }}
                                />
                            </LineChart>
                        </ResponsiveContainer>
                    </div>
                )}
            </div>

            {/* Weight & Check-in Grid */}
            <div className="grid lg:grid-cols-2 gap-6">
                {/* Weight & Waist Registration Card */}
                <div className="glass-card p-6 rounded-2xl space-y-5">
                    <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                        <div className="p-2 bg-primary-100 text-primary-600 rounded-xl">
                            <Scale size={20} />
                        </div>
                        <div>
                            <h2 className="font-bold text-slate-900 text-base">Registrar Peso & Cintura</h2>
                            <p className="text-xs text-slate-500">Pese-se pela manhã em jejum para maior consistência</p>
                        </div>
                    </div>

                    <form onSubmit={handleSaveWeight} className="space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1">Data</label>
                                <input
                                    type="date"
                                    required
                                    value={weightForm.date}
                                    onChange={(e) => setWeightForm((prev) => ({ ...prev, date: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none bg-white text-sm"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1">Peso (kg) *</label>
                                <input
                                    type="number"
                                    step="0.1"
                                    min="20"
                                    max="350"
                                    required
                                    placeholder="Ex: 86.4"
                                    value={weightForm.weight}
                                    onChange={(e) => setWeightForm((prev) => ({ ...prev, weight: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none bg-white text-sm"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1">
                                    Cintura (cm) <span className="font-normal text-slate-400">opcional</span>
                                </label>
                                <div className="relative">
                                    <input
                                        type="number"
                                        step="0.5"
                                        min="40"
                                        max="200"
                                        placeholder="Ex: 94"
                                        value={weightForm.waist}
                                        onChange={(e) => setWeightForm((prev) => ({ ...prev, waist: e.target.value }))}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none bg-white text-sm pr-8"
                                    />
                                    <Ruler size={14} className="absolute right-3 top-2.5 text-slate-400" />
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-600 mb-1">
                                    Nota <span className="font-normal text-slate-400">opcional</span>
                                </label>
                                <input
                                    type="text"
                                    placeholder="Ex: Após treino"
                                    value={weightForm.note}
                                    onChange={(e) => setWeightForm((prev) => ({ ...prev, note: e.target.value }))}
                                    className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none bg-white text-sm"
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={savingWeight}
                            className="w-full bg-primary-600 hover:bg-primary-700 text-white font-semibold py-2.5 rounded-xl transition-all shadow-md shadow-primary-200 active:scale-[0.98] disabled:opacity-60 flex items-center justify-center gap-2 text-sm"
                        >
                            {savingWeight ? <Loader2 size={16} className="animate-spin" /> : <Scale size={16} />}
                            Salvar Pesagem
                        </button>
                    </form>

                    {/* Recent History Table */}
                    <div className="space-y-2 pt-2">
                        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                            Histórico Recente
                        </h3>
                        {sortedWeightsDesc.length === 0 ? (
                            <p className="text-xs text-slate-400 py-3 text-center">Nenhuma pesagem registrada ainda.</p>
                        ) : (
                            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-100 bg-white/60">
                                {sortedWeightsDesc.slice(0, 14).map((entry) => (
                                    <div key={entry.date} className="flex items-center justify-between px-3 py-2.5 text-sm">
                                        <div>
                                            <p className="font-semibold text-slate-800 text-xs">{formatDatePtBr(entry.date)}</p>
                                            {entry.note && <p className="text-[11px] text-slate-400">{entry.note}</p>}
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <div className="text-right">
                                                <span className="font-bold text-slate-900">{entry.weight} kg</span>
                                                {entry.waist ? (
                                                    <span className="ml-2 text-xs text-secondary-600 font-medium">
                                                        {entry.waist} cm
                                                    </span>
                                                ) : null}
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleDeleteWeight(entry)}
                                                title="Remover pesagem"
                                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                {/* Check-in Semanal Card */}
                <div className="glass-card p-6 rounded-2xl space-y-5">
                    <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
                        <div className="p-2 bg-secondary-100 text-secondary-600 rounded-xl">
                            <ClipboardCheck size={20} />
                        </div>
                        <div>
                            <h2 className="font-bold text-slate-900 text-base">Check-in Semanal</h2>
                            <p className="text-xs text-slate-500">
                                Avalie fome, energia e aderência para detectar platôs com precisão
                            </p>
                        </div>
                    </div>

                    <form onSubmit={handleSaveCheckin} className="space-y-4">
                        <div>
                            <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1.5">
                                <span>Fome média na semana (1 = baixa, 5 = muita)</span>
                                <span className="text-secondary-600">{checkinForm.hunger}/5</span>
                            </div>
                            <div className="grid grid-cols-5 gap-2">
                                {[1, 2, 3, 4, 5].map((val) => (
                                    <button
                                        key={val}
                                        type="button"
                                        onClick={() => setCheckinForm((prev) => ({ ...prev, hunger: val }))}
                                        className={clsx(
                                            'py-2 rounded-xl text-xs font-bold border transition-all',
                                            checkinForm.hunger === val
                                                ? 'bg-secondary-600 text-white border-secondary-600 shadow-sm'
                                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                        )}
                                    >
                                        {val}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1.5">
                                <span>Energia / Disposição (1 = baixa, 5 = ótima)</span>
                                <span className="text-primary-600">{checkinForm.energy}/5</span>
                            </div>
                            <div className="grid grid-cols-5 gap-2">
                                {[1, 2, 3, 4, 5].map((val) => (
                                    <button
                                        key={val}
                                        type="button"
                                        onClick={() => setCheckinForm((prev) => ({ ...prev, energy: val }))}
                                        className={clsx(
                                            'py-2 rounded-xl text-xs font-bold border transition-all',
                                            checkinForm.energy === val
                                                ? 'bg-primary-600 text-white border-primary-600 shadow-sm'
                                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                        )}
                                    >
                                        {val}
                                    </button>
                                ))}
                            </div>
                        </div>

                        <div>
                            <div className="flex justify-between text-xs font-semibold text-slate-600 mb-1.5">
                                <span>Aderência ao plano</span>
                                <span className="text-emerald-600">{checkinForm.adherence}%</span>
                            </div>
                            <input
                                type="range"
                                min="0"
                                max="100"
                                step="5"
                                value={checkinForm.adherence}
                                onChange={(e) =>
                                    setCheckinForm((prev) => ({ ...prev, adherence: Number(e.target.value) }))
                                }
                                className="w-full accent-emerald-600"
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-semibold text-slate-600 mb-1">
                                Observações <span className="font-normal text-slate-400">opcional</span>
                            </label>
                            <textarea
                                rows={2}
                                placeholder="Como foi o sono, treinos, eventos sociais ou saciedade?"
                                value={checkinForm.notes}
                                onChange={(e) => setCheckinForm((prev) => ({ ...prev, notes: e.target.value }))}
                                className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-secondary-500 outline-none resize-none bg-white text-sm"
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={savingCheckin}
                            className="w-full bg-secondary-600 hover:bg-secondary-700 text-white font-semibold py-2.5 rounded-xl transition-all shadow-md shadow-secondary-200 active:scale-[0.98] disabled:opacity-60 flex items-center justify-center gap-2 text-sm"
                        >
                            {savingCheckin ? <Loader2 size={16} className="animate-spin" /> : <ClipboardCheck size={16} />}
                            Salvar Check-in de Hoje
                        </button>
                    </form>

                    <div className="space-y-2 pt-2">
                        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                            Check-ins Recentes
                        </h3>
                        {sortedCheckinsDesc.length === 0 ? (
                            <p className="text-xs text-slate-400 py-3 text-center">Nenhum check-in registrado ainda.</p>
                        ) : (
                            <div className="max-h-52 overflow-y-auto space-y-2">
                                {sortedCheckinsDesc.slice(0, 6).map((item) => (
                                    <div key={item.date} className="p-3 rounded-xl bg-white/70 border border-slate-100 text-xs space-y-1">
                                        <div className="flex items-center justify-between">
                                            <span className="font-bold text-slate-800">{formatDatePtBr(item.date)}</span>
                                            <span className="font-semibold text-emerald-600">{item.adherence}% aderência</span>
                                        </div>
                                        <div className="flex gap-3 text-slate-500">
                                            <span>Fome: {item.hunger}/5</span>
                                            <span>Energia: {item.energy}/5</span>
                                        </div>
                                        {item.notes && <p className="text-slate-600 italic">{item.notes}</p>}
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}
