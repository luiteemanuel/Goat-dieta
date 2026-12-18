import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
    Save,
    User,
    Calculator,
    Target,
    Sparkles,
    AlertTriangle,
    Info,
    RefreshCw,
    Droplets,
    PauseCircle,
} from 'lucide-react';
import {
    calculateBMR,
    calculateCalorieTarget,
    calculateMacros,
    normalizeHeightCm,
    recalculateCaloriesFromMacros,
} from '../utils/nutrition';
import { getLocalDateKey } from '../utils/date';

const DEFAULT_PROFILE = {
    name: '',
    weight: '',
    targetWeight: '',
    startWeight: '',
    height: '',
    age: '',
    gender: 'male',
    bodyFatPercent: '',
    activityLevel: '1.2',
    goalType: 'maintain',
    deficitPercent: '20',
    fatPercent: '25',
    proteinMult: '2.0',
    dietBreakActive: false,
    basal: '',
    tmb: '',
    targetCalories: '',
    dietStartDate: '',
};

const DEFAULT_MACROS = {
    calories: '',
    protein: '',
    carbs: '',
    fat: '',
    fiber: '',
    waterMl: '',
};

const RECALC_TRIGGER_FIELDS = new Set([
    'weight',
    'targetWeight',
    'height',
    'age',
    'gender',
    'bodyFatPercent',
    'activityLevel',
    'goalType',
    'deficitPercent',
    'fatPercent',
    'proteinMult',
    'dietBreakActive',
]);

function hasValidBmrInputs(profileData) {
    const weight = Number(profileData.weight);
    if (!Number.isFinite(weight) || weight <= 0) return false;

    const bf =
        profileData.bodyFatPercent === '' ||
        profileData.bodyFatPercent === null ||
        profileData.bodyFatPercent === undefined
            ? NaN
            : Number(profileData.bodyFatPercent);

    if (Number.isFinite(bf) && bf >= 3 && bf <= 60) return true;

    const height = normalizeHeightCm(profileData.height);
    const age = Number(profileData.age);
    return height > 0 && Number.isFinite(age) && age > 0;
}

function computeNutritionBreakdown(profileData) {
    if (!hasValidBmrInputs(profileData)) return null;

    try {
        const bmrResult = calculateBMR({
            weight: profileData.weight,
            height: profileData.height,
            age: profileData.age,
            gender: profileData.gender,
            bodyFatPercent: profileData.bodyFatPercent,
        });

        const calorieResult = calculateCalorieTarget({
            bmr: bmrResult.bmr,
            activityLevel: profileData.activityLevel,
            goalType: profileData.goalType,
            deficitPercent: profileData.deficitPercent,
            gender: profileData.gender,
            dietBreakActive: Boolean(profileData.dietBreakActive),
        });

        const macroResult = calculateMacros({
            weight: profileData.weight,
            targetWeight: profileData.targetWeight,
            height: profileData.height,
            targetCalories: calorieResult.targetCalories,
            proteinMult: profileData.proteinMult,
            fatPercent: profileData.fatPercent,
            gender: profileData.gender,
            bodyFatPercent: profileData.bodyFatPercent,
        });

        return { bmrResult, calorieResult, macroResult };
    } catch {
        return null;
    }
}

export default function Settings() {
    const { currentUser } = useAuth();
    const [loading, setLoading] = useState(false);
    const [successMessage, setSuccessMessage] = useState('');
    const [errorMessage, setErrorMessage] = useState('');
    const [manualMacros, setManualMacros] = useState(false);

    const [profile, setProfile] = useState(DEFAULT_PROFILE);
    const [macros, setMacros] = useState(DEFAULT_MACROS);

    useEffect(() => {
        let isMounted = true;

        async function loadUserData() {
            if (!currentUser) return;
            try {
                const docRef = doc(db, 'users', currentUser.uid);
                const docSnap = await getDoc(docRef);
                if (!isMounted) return;

                if (docSnap.exists()) {
                    const data = docSnap.data();
                    const rawProfile = data.profile || {};
                    const resolvedTmb = rawProfile.targetCalories || rawProfile.tmb || '';
                    const resolvedLastCalibrated =
                        rawProfile.lastCalibratedWeight || data.lastCalibratedWeight || '';
                    const normalizedHeight = normalizeHeightCm(rawProfile.height);
                    const loadedHeight =
                        normalizedHeight > 0 ? String(normalizedHeight) : rawProfile.height || '';

                    const loadedProfile = {
                        ...DEFAULT_PROFILE,
                        ...rawProfile,
                        height: loadedHeight,
                        tmb: rawProfile.tmb || resolvedTmb,
                        targetCalories: rawProfile.targetCalories || resolvedTmb,
                        lastCalibratedWeight: resolvedLastCalibrated,
                        activityLevel: String(rawProfile.activityLevel ?? '1.2'),
                        deficitPercent: String(rawProfile.deficitPercent ?? '20'),
                        fatPercent: String(rawProfile.fatPercent ?? '25'),
                        proteinMult: String(rawProfile.proteinMult ?? '2.0'),
                        dietBreakActive: Boolean(rawProfile.dietBreakActive),
                    };

                    const isManual = Boolean(data.manualMacros);
                    setManualMacros(isManual);

                    // Self-heal stale broken BMR/macros if height was previously saved in meters (e.g. 1.74)
                    const rawHeightNum = Number(String(rawProfile.height || '').replace(',', '.'));
                    const heightWasInMeters =
                        Number.isFinite(rawHeightNum) && rawHeightNum > 0 && rawHeightNum <= 3;
                    const healedBreakdown =
                        heightWasInMeters ? computeNutritionBreakdown(loadedProfile) : null;

                    if (healedBreakdown) {
                        setProfile({
                            ...loadedProfile,
                            basal: healedBreakdown.bmrResult.bmr,
                            tmb: healedBreakdown.calorieResult.targetCalories,
                            targetCalories: healedBreakdown.calorieResult.targetCalories,
                        });
                        if (!isManual) {
                            setMacros({
                                calories: healedBreakdown.macroResult.calories,
                                protein: healedBreakdown.macroResult.protein,
                                carbs: healedBreakdown.macroResult.carbs,
                                fat: healedBreakdown.macroResult.fat,
                                fiber: healedBreakdown.macroResult.fiber,
                                waterMl: healedBreakdown.macroResult.waterMl,
                            });
                        } else {
                            setMacros({
                                ...DEFAULT_MACROS,
                                ...(data.macros || {}),
                            });
                        }
                    } else {
                        setProfile(loadedProfile);
                        setMacros({
                            ...DEFAULT_MACROS,
                            ...(data.macros || {}),
                        });
                    }
                }
            } catch (error) {
                console.error('Error loading settings:', error);
                if (isMounted) {
                    setErrorMessage('Erro ao carregar configurações. Verifique sua conexão e tente novamente.');
                }
            }
        }

        loadUserData();
        return () => {
            isMounted = false;
        };
    }, [currentUser]);

    function recalculateAll(nextProfile, forceAutoMacros = false) {
        const breakdown = computeNutritionBreakdown(nextProfile);
        if (!breakdown) {
            setProfile(nextProfile);
            return null;
        }

        const { bmrResult, calorieResult, macroResult } = breakdown;
        const updatedProfile = {
            ...nextProfile,
            basal: bmrResult.bmr,
            tmb: calorieResult.targetCalories,
            targetCalories: calorieResult.targetCalories,
        };
        setProfile(updatedProfile);

        if (forceAutoMacros || !manualMacros) {
            if (forceAutoMacros) {
                setManualMacros(false);
            }
            setMacros({
                calories: macroResult.calories,
                protein: macroResult.protein,
                carbs: macroResult.carbs,
                fat: macroResult.fat,
                fiber: macroResult.fiber,
                waterMl: macroResult.waterMl,
            });
        }

        return breakdown;
    }

    function handleProfileChange(e) {
        const { name, type, value, checked } = e.target;
        const nextValue = type === 'checkbox' ? checked : value;
        const nextProfile = { ...profile, [name]: nextValue };

        if (errorMessage) setErrorMessage('');

        if (RECALC_TRIGGER_FIELDS.has(name)) {
            recalculateAll(nextProfile, false);
            return;
        }

        setProfile(nextProfile);
    }

    function handleMacroChange(e) {
        if (!manualMacros) return;
        const { name, value } = e.target;
        const parsed = value === '' ? '' : Math.max(0, Math.round(Number(value) || 0));

        setMacros((prev) => {
            const nextMacros = { ...prev, [name]: parsed };
            if (name === 'protein' || name === 'carbs' || name === 'fat') {
                nextMacros.calories = recalculateCaloriesFromMacros({
                    protein: nextMacros.protein,
                    carbs: nextMacros.carbs,
                    fat: nextMacros.fat,
                });
            }
            return nextMacros;
        });
    }

    function handleCalculateNow() {
        setErrorMessage('');
        const breakdown = recalculateAll(profile, true);
        if (!breakdown) {
            setErrorMessage(
                'Preencha Peso, Altura e Idade (ou Peso e % de Gordura Corporal) com valores válidos para calcular.'
            );
            return;
        }

        const { bmrResult, calorieResult } = breakdown;
        const formulaLabel = bmrResult.formula === 'katch-mcardle' ? 'Katch-McArdle' : 'Mifflin-St Jeor';
        setSuccessMessage(
            `Metas calculadas (${formulaLabel})! TMB: ${bmrResult.bmr} kcal • TDEE: ${calorieResult.tdee} kcal • Meta Final: ${calorieResult.targetCalories} kcal`
        );
        setTimeout(() => setSuccessMessage(''), 4500);
    }

    function handleToggleManualMacros(checked) {
        setErrorMessage('');
        if (checked) {
            setManualMacros(true);
            return;
        }
        setManualMacros(false);
        recalculateAll(profile, true);
    }

    function handleRecalculateAutoMacros() {
        setErrorMessage('');
        const breakdown = recalculateAll(profile, true);
        if (!breakdown) {
            setErrorMessage(
                'Preencha Peso, Altura e Idade (ou Peso e % de Gordura Corporal) para recalcular automaticamente.'
            );
            return;
        }
        setSuccessMessage('Metas de macros, fibras e água recalculadas automaticamente!');
        setTimeout(() => setSuccessMessage(''), 3000);
    }

    async function handleSave(e) {
        e.preventDefault();
        if (!currentUser) return;

        setLoading(true);
        setErrorMessage('');

        const normalizedHeight = normalizeHeightCm(profile.height);
        const normalizedProfile =
            normalizedHeight > 0 && String(normalizedHeight) !== String(profile.height)
                ? { ...profile, height: String(normalizedHeight) }
                : profile;

        const resolvedTargetCalories =
            normalizedProfile.targetCalories || normalizedProfile.tmb || '';
        const resolvedCalibratedWeight =
            normalizedProfile.weight || normalizedProfile.lastCalibratedWeight || '';
        const profileToSave = {
            ...normalizedProfile,
            startWeight: normalizedProfile.startWeight || normalizedProfile.weight,
            tmb: resolvedTargetCalories,
            targetCalories: resolvedTargetCalories,
            lastCalibratedWeight: resolvedCalibratedWeight,
            dietStartDate:
                normalizedProfile.dietStartDate ||
                (normalizedProfile.goalType === 'cut' ? getLocalDateKey() : ''),
        };

        const macrosToSave = {
            calories: macros.calories === '' ? '' : Number(macros.calories) || 0,
            protein: macros.protein === '' ? '' : Number(macros.protein) || 0,
            carbs: macros.carbs === '' ? '' : Number(macros.carbs) || 0,
            fat: macros.fat === '' ? '' : Number(macros.fat) || 0,
            fiber: macros.fiber === '' ? '' : Number(macros.fiber) || 0,
            waterMl: macros.waterMl === '' ? '' : Number(macros.waterMl) || 0,
        };

        try {
            await setDoc(
                doc(db, 'users', currentUser.uid),
                {
                    profile: profileToSave,
                    macros: macrosToSave,
                    manualMacros,
                    lastCalibratedWeight: resolvedCalibratedWeight || null,
                    updatedAt: new Date().toISOString(),
                },
                { merge: true }
            );
            setProfile(profileToSave);
            setMacros(macrosToSave);
            setSuccessMessage('Configurações salvas com sucesso!');
            setTimeout(() => setSuccessMessage(''), 3000);
        } catch (error) {
            console.error('Error saving settings:', error);
            setErrorMessage('Erro ao salvar configurações: ' + (error?.message || 'tente novamente.'));
        } finally {
            setLoading(false);
        }
    }

    const liveBreakdown = computeNutritionBreakdown(profile);
    const displayBmr = liveBreakdown?.bmrResult.bmr ?? (profile.basal || null);
    const displayTdee = liveBreakdown?.calorieResult.tdee ?? null;
    const displayTarget = liveBreakdown?.calorieResult.targetCalories ?? (profile.tmb || profile.targetCalories || null);
    const formulaLabel =
        liveBreakdown?.bmrResult.formula === 'katch-mcardle' ? 'Katch-McArdle' : 'Mifflin-St Jeor';
    const clampedToSafetyFloor = liveBreakdown?.calorieResult.clampedToSafetyFloor ?? false;
    const minSafeCalories =
        liveBreakdown?.calorieResult.minSafeCalories ?? (profile.gender === 'female' ? 1200 : 1500);
    const usedAdjustedWeight = liveBreakdown?.macroResult.usedAdjustedWeight ?? false;
    const referenceWeight = liveBreakdown?.macroResult.referenceWeight ?? null;

    return (
        <div className="space-y-6 max-w-5xl mx-auto pb-20">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900">Perfil e Metas</h1>
                    <p className="text-slate-500">Configure seus dados corporais e objetivos nutricionais</p>
                </div>
                <button
                    type="button"
                    onClick={handleSave}
                    disabled={loading}
                    className="flex items-center justify-center gap-2 bg-primary-600 hover:bg-primary-700 text-white px-6 py-2.5 rounded-xl font-medium transition-all shadow-lg shadow-primary-200 active:scale-95 disabled:opacity-70"
                >
                    <Save size={20} />
                    {loading ? 'Salvando...' : 'Salvar Alterações'}
                </button>
            </div>

            {successMessage && (
                <div className="bg-green-100 text-green-700 p-4 rounded-xl border border-green-200 font-medium">
                    {successMessage}
                </div>
            )}

            {errorMessage && (
                <div className="bg-red-50 text-red-700 p-4 rounded-xl border border-red-200 flex items-start gap-3 font-medium">
                    <AlertTriangle size={20} className="shrink-0 mt-0.5 text-red-600" />
                    <span>{errorMessage}</span>
                </div>
            )}

            <div className="grid md:grid-cols-2 gap-6">
                {/* Left Card: Dados Pessoais & Estratégia */}
                <div className="glass-card p-6 rounded-2xl space-y-6 h-fit">
                    <div className="flex items-center gap-3 text-slate-900 font-semibold text-lg border-b border-slate-100 pb-4">
                        <div className="p-2 bg-primary-100 text-primary-600 rounded-lg">
                            <User size={20} />
                        </div>
                        Dados Pessoais & Estratégia
                    </div>

                    <div className="space-y-4">
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">
                                Nome de Exibição
                            </label>
                            <input
                                type="text"
                                name="name"
                                value={profile.name}
                                onChange={handleProfileChange}
                                className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none"
                                placeholder="Seu nome"
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">
                                    Peso Atual (kg)
                                </label>
                                <input
                                    type="number"
                                    step="0.1"
                                    name="weight"
                                    value={profile.weight}
                                    onChange={handleProfileChange}
                                    className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none"
                                    placeholder="0.0"
                                />
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">
                                    Peso Alvo (kg)
                                </label>
                                <input
                                    type="number"
                                    step="0.1"
                                    name="targetWeight"
                                    value={profile.targetWeight}
                                    onChange={handleProfileChange}
                                    className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none"
                                    placeholder="Opcional"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">
                                    Altura (cm)
                                </label>
                                <input
                                    type="number"
                                    step="any"
                                    name="height"
                                    value={profile.height}
                                    onChange={handleProfileChange}
                                    onBlur={() => {
                                        const rawNum = Number(String(profile.height || '').replace(',', '.'));
                                        if (Number.isFinite(rawNum) && rawNum > 0 && rawNum <= 3) {
                                            recalculateAll(
                                                { ...profile, height: String(normalizeHeightCm(rawNum)) },
                                                false
                                            );
                                        }
                                    }}
                                    className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none"
                                    placeholder="175"
                                />
                                {Number(String(profile.height || '').replace(',', '.')) > 0 &&
                                Number(String(profile.height || '').replace(',', '.')) <= 3 && (
                                    <p className="text-[11px] text-primary-600 mt-1">
                                        Valor em metros detectado — usando {normalizeHeightCm(profile.height)} cm no cálculo.
                                    </p>
                                )}
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">
                                    Idade
                                </label>
                                <input
                                    type="number"
                                    name="age"
                                    value={profile.age}
                                    onChange={handleProfileChange}
                                    className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none"
                                    placeholder="28"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">
                                    Gênero
                                </label>
                                <select
                                    name="gender"
                                    value={profile.gender}
                                    onChange={handleProfileChange}
                                    className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none bg-white"
                                >
                                    <option value="male">Masculino</option>
                                    <option value="female">Feminino</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">
                                    % Gordura Corporal
                                </label>
                                <input
                                    type="number"
                                    step="0.1"
                                    min="3"
                                    max="60"
                                    name="bodyFatPercent"
                                    value={profile.bodyFatPercent}
                                    onChange={handleProfileChange}
                                    className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none"
                                    placeholder="Ex: 22"
                                />
                                <p className="text-[11px] text-slate-500 mt-1">
                                    Opcional — ativa fórmula Katch-McArdle
                                </p>
                            </div>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">
                                Nível de Atividade (Fator TDEE)
                            </label>
                            <select
                                name="activityLevel"
                                value={profile.activityLevel}
                                onChange={handleProfileChange}
                                className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none bg-white"
                            >
                                <option value="1.2">Sedentário (x1.2)</option>
                                <option value="1.375">Levemente Ativo (x1.375)</option>
                                <option value="1.55">Moderadamente Ativo (x1.55)</option>
                                <option value="1.725">Muito Ativo (x1.725)</option>
                                <option value="1.9">Super Ativo (x1.9)</option>
                            </select>
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">
                                Objetivo Atual
                            </label>
                            <select
                                name="goalType"
                                value={profile.goalType}
                                onChange={handleProfileChange}
                                className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none bg-white"
                            >
                                <option value="cut">Emagrecer</option>
                                <option value="maintain">Manter Peso (Normocalórica)</option>
                                <option value="bulk">Ganhar Massa (+300 kcal)</option>
                            </select>
                        </div>

                        {profile.goalType === 'cut' && (
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">
                                    Percentual de Déficit
                                </label>
                                <select
                                    name="deficitPercent"
                                    value={profile.deficitPercent}
                                    onChange={handleProfileChange}
                                    className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none bg-white"
                                >
                                    <option value="15">15% Leve</option>
                                    <option value="20">20% Moderado (Recomendado)</option>
                                    <option value="25">25% Agressivo</option>
                                </select>
                            </div>
                        )}

                        {/* Diet Break Toggle */}
                        <label className="flex items-start justify-between gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50/80 cursor-pointer hover:bg-slate-50 transition-colors">
                            <div className="flex items-start gap-3">
                                <div className="p-2 rounded-lg bg-secondary-100 text-secondary-600 shrink-0 mt-0.5">
                                    <PauseCircle size={18} />
                                </div>
                                <div>
                                    <span className="block text-sm font-semibold text-slate-800">
                                        Semana de Manutenção (Diet Break)
                                    </span>
                                    <span className="block text-xs text-slate-500 mt-0.5">
                                        Define temporariamente sua meta para o TDEE de manutenção sem perder seu percentual de déficit configurado.
                                    </span>
                                </div>
                            </div>
                            <div className="relative inline-flex items-center shrink-0 mt-1">
                                <input
                                    type="checkbox"
                                    name="dietBreakActive"
                                    checked={Boolean(profile.dietBreakActive)}
                                    onChange={handleProfileChange}
                                    className="sr-only peer"
                                />
                                <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-secondary-400 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-secondary-600" />
                            </div>
                        </label>

                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">
                                    Proteína (g/kg)
                                </label>
                                <select
                                    name="proteinMult"
                                    value={profile.proteinMult}
                                    onChange={handleProfileChange}
                                    className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none bg-white"
                                >
                                    <option value="1.4">1.4g/kg (Sedentário)</option>
                                    <option value="1.6">1.6g/kg (Moderada)</option>
                                    <option value="1.8">1.8g/kg (Alta)</option>
                                    <option value="2.0">2.0g/kg (Hipertrofia/Cut)</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">
                                    Gordura (% Calorias)
                                </label>
                                <select
                                    name="fatPercent"
                                    value={profile.fatPercent}
                                    onChange={handleProfileChange}
                                    className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none bg-white"
                                >
                                    <option value="20">20% (Mais carbos)</option>
                                    <option value="25">25% (Equilibrado)</option>
                                    <option value="30">30% (Mais gordura)</option>
                                </select>
                            </div>
                        </div>

                        <div className="pt-2">
                            <button
                                type="button"
                                onClick={handleCalculateNow}
                                className="w-full bg-gradient-to-r from-secondary-600 to-purple-600 hover:from-secondary-700 hover:to-purple-700 text-white font-semibold py-3 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-secondary-200 active:scale-[0.99]"
                            >
                                <Sparkles size={18} />
                                Calcular Metas Agora
                            </button>
                        </div>

                        {/* Breakdown Summary Box */}
                        <div className="glass-panel rounded-xl p-4 border border-slate-200/80 space-y-3">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                                    <Calculator size={14} className="text-primary-600" />
                                    Resumo Energético
                                </span>
                                <div className="flex items-center gap-2">
                                    {profile.dietBreakActive && (
                                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                                            Diet Break
                                        </span>
                                    )}
                                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-primary-100 text-primary-700 border border-primary-200">
                                        Fórmula: {formulaLabel}
                                    </span>
                                </div>
                            </div>

                            <div className="grid grid-cols-3 gap-2 text-center">
                                <div className="bg-white/80 rounded-lg p-2.5 border border-slate-100">
                                    <span className="block text-[11px] text-slate-500 font-medium">
                                        TMB (Basal)
                                    </span>
                                    <span className="block text-base font-bold text-slate-800 mt-0.5">
                                        {displayBmr ? `${displayBmr} kcal` : '—'}
                                    </span>
                                </div>
                                <div className="bg-white/80 rounded-lg p-2.5 border border-slate-100">
                                    <span className="block text-[11px] text-slate-500 font-medium">
                                        TDEE (Gasto Total)
                                    </span>
                                    <span className="block text-base font-bold text-slate-800 mt-0.5">
                                        {displayTdee ? `${displayTdee} kcal` : '—'}
                                    </span>
                                </div>
                                <div className="bg-primary-50/90 rounded-lg p-2.5 border border-primary-200">
                                    <span className="block text-[11px] text-primary-700 font-semibold">
                                        Meta Diária Final
                                    </span>
                                    <span className="block text-base font-bold text-primary-700 mt-0.5">
                                        {displayTarget ? `${displayTarget} kcal` : '—'}
                                    </span>
                                </div>
                            </div>
                        </div>

                        {clampedToSafetyFloor && (
                            <div className="bg-amber-50 text-amber-800 p-3.5 rounded-xl border border-amber-200 flex items-start gap-2.5 text-xs leading-relaxed">
                                <AlertTriangle size={16} className="shrink-0 mt-0.5 text-amber-600" />
                                <span>
                                    Piso clínico de segurança aplicado ({minSafeCalories} kcal — 1200 feminino / 1500 masculino) para proteger sua saúde metabólica.
                                </span>
                            </div>
                        )}
                    </div>
                </div>

                {/* Right Card: Metas de Macronutrientes, Fibras e Água */}
                <div className="glass-card p-6 rounded-2xl space-y-6 h-fit">
                    <div className="flex items-center gap-3 text-slate-900 font-semibold text-lg border-b border-slate-100 pb-4">
                        <div className="p-2 bg-secondary-100 text-secondary-600 rounded-lg">
                            <Target size={20} />
                        </div>
                        Metas de Macronutrientes, Fibras e Água
                    </div>

                    {/* Manual Mode Toggle Card */}
                    <div className="p-4 bg-slate-50 rounded-xl border border-slate-200/80 space-y-3">
                        <div className="flex items-center justify-between gap-3">
                            <div>
                                <span className="block text-sm font-semibold text-slate-800">
                                    Modo Manual
                                </span>
                                <span className="block text-xs text-slate-500">
                                    {manualMacros
                                        ? 'Ativo: edite P/C/G livremente; as calorias são recalculadas automaticamente.'
                                        : 'Desativado: macros seguem automaticamente o cálculo do seu perfil.'}
                                </span>
                            </div>

                            <label className="relative inline-flex items-center cursor-pointer shrink-0">
                                <input
                                    type="checkbox"
                                    checked={manualMacros}
                                    onChange={(e) => handleToggleManualMacros(e.target.checked)}
                                    className="sr-only peer"
                                />
                                <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none peer-focus:ring-2 peer-focus:ring-secondary-400 rounded-full peer peer-checked:after:translate-x-full after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-secondary-600" />
                            </label>
                        </div>

                        <button
                            type="button"
                            onClick={handleRecalculateAutoMacros}
                            className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-secondary-200 bg-white hover:bg-secondary-50 text-secondary-700 text-xs font-semibold transition-colors"
                        >
                            <RefreshCw size={14} />
                            Recalcular Automático
                        </button>
                    </div>

                    {usedAdjustedWeight && referenceWeight !== null && (
                        <div className="bg-primary-50 text-primary-800 p-3.5 rounded-xl border border-primary-200 flex items-start gap-2.5 text-xs leading-relaxed">
                            <Info size={16} className="shrink-0 mt-0.5 text-primary-600" />
                            <span>
                                Proteína e gordura foram calculadas usando <strong>{referenceWeight} kg</strong> (peso alvo/ajustado) em vez do peso atual para manter carboidratos e adesão sustentáveis na jornada.
                            </span>
                        </div>
                    )}

                    <div className="space-y-4">
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1 flex items-center justify-between">
                                <span>Calorias Totais</span>
                                <span className="text-xs text-slate-400 font-normal">
                                    {manualMacros ? '4×P + 4×C + 9×G' : 'Automático'}
                                </span>
                            </label>
                            <div className="relative">
                                <input
                                    type="number"
                                    name="calories"
                                    value={macros.calories}
                                    onChange={handleMacroChange}
                                    readOnly={!manualMacros}
                                    className={`w-full px-4 py-2 pr-14 rounded-xl border border-slate-200 outline-none font-bold ${
                                        manualMacros
                                            ? 'bg-white text-slate-800 focus:ring-2 focus:ring-secondary-500'
                                            : 'bg-slate-50 text-slate-600 cursor-not-allowed'
                                    }`}
                                    placeholder="0"
                                />
                                <span className="absolute right-4 top-2 text-slate-400 text-sm font-medium">
                                    kcal
                                </span>
                            </div>
                        </div>

                        <div className="grid grid-cols-3 gap-3">
                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-blue-600 uppercase block">
                                    Proteína
                                </label>
                                <div className="relative">
                                    <input
                                        type="number"
                                        name="protein"
                                        value={macros.protein}
                                        onChange={handleMacroChange}
                                        readOnly={!manualMacros}
                                        className={`w-full px-3 py-2 pr-7 rounded-xl border border-slate-200 outline-none ${
                                            manualMacros
                                                ? 'bg-white text-slate-800 focus:ring-2 focus:ring-blue-500'
                                                : 'bg-slate-50 text-slate-600 cursor-not-allowed'
                                        }`}
                                        placeholder="0"
                                    />
                                    <span className="absolute right-2.5 top-2.5 text-xs text-slate-400">
                                        g
                                    </span>
                                </div>
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-green-600 uppercase block">
                                    Carboidratos
                                </label>
                                <div className="relative">
                                    <input
                                        type="number"
                                        name="carbs"
                                        value={macros.carbs}
                                        onChange={handleMacroChange}
                                        readOnly={!manualMacros}
                                        className={`w-full px-3 py-2 pr-7 rounded-xl border border-slate-200 outline-none ${
                                            manualMacros
                                                ? 'bg-white text-slate-800 focus:ring-2 focus:ring-green-500'
                                                : 'bg-slate-50 text-slate-600 cursor-not-allowed'
                                        }`}
                                        placeholder="0"
                                    />
                                    <span className="absolute right-2.5 top-2.5 text-xs text-slate-400">
                                        g
                                    </span>
                                </div>
                            </div>

                            <div className="space-y-1">
                                <label className="text-xs font-semibold text-yellow-600 uppercase block">
                                    Gorduras
                                </label>
                                <div className="relative">
                                    <input
                                        type="number"
                                        name="fat"
                                        value={macros.fat}
                                        onChange={handleMacroChange}
                                        readOnly={!manualMacros}
                                        className={`w-full px-3 py-2 pr-7 rounded-xl border border-slate-200 outline-none ${
                                            manualMacros
                                                ? 'bg-white text-slate-800 focus:ring-2 focus:ring-yellow-500'
                                                : 'bg-slate-50 text-slate-600 cursor-not-allowed'
                                        }`}
                                        placeholder="0"
                                    />
                                    <span className="absolute right-2.5 top-2.5 text-xs text-slate-400">
                                        g
                                    </span>
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1">
                                    Fibras (g)
                                </label>
                                <div className="relative">
                                    <input
                                        type="number"
                                        name="fiber"
                                        value={macros.fiber}
                                        onChange={handleMacroChange}
                                        readOnly={!manualMacros}
                                        className={`w-full px-4 py-2 pr-10 rounded-xl border border-slate-200 outline-none ${
                                            manualMacros
                                                ? 'bg-white text-slate-800 focus:ring-2 focus:ring-secondary-500'
                                                : 'bg-slate-50 text-slate-600 cursor-not-allowed'
                                        }`}
                                        placeholder="25"
                                    />
                                    <span className="absolute right-3.5 top-2 text-slate-400 text-sm">
                                        g
                                    </span>
                                </div>
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-slate-700 mb-1 flex items-center gap-1.5">
                                    <Droplets size={14} className="text-primary-500" />
                                    Água Diária (ml)
                                </label>
                                <div className="relative">
                                    <input
                                        type="number"
                                        name="waterMl"
                                        value={macros.waterMl}
                                        onChange={handleMacroChange}
                                        readOnly={!manualMacros}
                                        className={`w-full px-4 py-2 pr-11 rounded-xl border border-slate-200 outline-none ${
                                            manualMacros
                                                ? 'bg-white text-slate-800 focus:ring-2 focus:ring-primary-500'
                                                : 'bg-slate-50 text-slate-600 cursor-not-allowed'
                                        }`}
                                        placeholder="2500"
                                    />
                                    <span className="absolute right-3.5 top-2 text-slate-400 text-sm">
                                        ml
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
