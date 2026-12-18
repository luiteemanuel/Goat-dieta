import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../firebase';
import { collection, doc, getDoc, getDocs, onSnapshot, setDoc } from 'firebase/firestore';
import {
    Send,
    Bot,
    User as UserIcon,
    Loader2,
    Sparkles,
    Camera,
    X,
    Brain,
    RotateCcw,
    CheckCircle2,
    XCircle,
    Utensils,
    Droplets,
    Scale,
    Calendar,
    ShieldCheck,
    AlertTriangle,
} from 'lucide-react';
import { chatWithNutritionist, isGeminiConfigured } from '../services/ai';
import { getLocalDateKey, getWeekDateKeys, shiftDateKey } from '../utils/date';
import {
    calculateBMR,
    calculateCalorieTarget,
    calculateMacros,
    sumMealTotals,
} from '../utils/nutrition';
import { buildAgentContextSummary } from '../utils/nutritionKnowledge';
import { parseSimpleMarkdown } from '../utils/markdown';
import clsx from 'clsx';

const EMPTY_TODAY_LOG = {
    totals: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 },
    entries: [],
    waterMl: 0,
    steps: 0,
};

function cleanForFirestore(value) {
    if (value === undefined) return null;
    if (Array.isArray(value)) return value.map(cleanForFirestore);
    if (value && typeof value === 'object') {
        return Object.fromEntries(
            Object.entries(value)
                .filter(([, v]) => v !== undefined)
                .map(([k, v]) => [k, cleanForFirestore(v)])
        );
    }
    return value;
}

function serializeMessagesForFirestore(messages = []) {
    return (Array.isArray(messages) ? messages : []).slice(-30).map((m) => ({
        id: String(m.id || `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`),
        role: m.role === 'user' ? 'user' : 'model',
        text: String(m.text || ''),
        actions: Array.isArray(m.actions)
            ? m.actions.map((a) => ({
                  id: String(a.id || ''),
                  type: String(a.type || ''),
                  title: String(a.title || ''),
                  summary: String(a.summary || ''),
                  payload: cleanForFirestore(a.payload || {}),
                  status: a.status || 'pending',
              }))
            : [],
        hasImage: Boolean(m.hasImage),
        createdAt: String(m.createdAt || new Date().toISOString()),
    }));
}

function createMessageId(prefix = 'msg') {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function renderInlineSegments(segments = []) {
    return segments.map((seg, idx) => {
        if (seg.type === 'bold') {
            return (
                <strong key={idx} className="font-semibold text-slate-900">
                    {seg.content}
                </strong>
            );
        }
        if (seg.type === 'code') {
            return (
                <code
                    key={idx}
                    className="px-1.5 py-0.5 rounded bg-slate-100 text-secondary-700 font-mono text-xs"
                >
                    {seg.content}
                </code>
            );
        }
        return <React.Fragment key={idx}>{seg.content}</React.Fragment>;
    });
}

function MarkdownMessage({ text }) {
    const blocks = useMemo(() => parseSimpleMarkdown(text), [text]);

    if (blocks.length === 0) {
        return <p className="leading-relaxed">{text}</p>;
    }

    return (
        <div className="space-y-1.5 text-sm leading-relaxed text-slate-700">
            {blocks.map((block, idx) => {
                if (block.type === 'heading') {
                    const HeadingTag = block.level === 1 ? 'h3' : 'h4';
                    return (
                        <HeadingTag
                            key={idx}
                            className={clsx(
                                'font-bold text-slate-900 pt-1',
                                block.level === 1 ? 'text-base' : 'text-sm'
                            )}
                        >
                            {renderInlineSegments(block.segments)}
                        </HeadingTag>
                    );
                }

                if (block.type === 'ul') {
                    return (
                        <ul key={idx} className="list-disc pl-4 space-y-1">
                            {block.items.map((itemSegments, itemIdx) => (
                                <li key={itemIdx}>{renderInlineSegments(itemSegments)}</li>
                            ))}
                        </ul>
                    );
                }

                if (block.type === 'ol') {
                    return (
                        <ol key={idx} className="list-decimal pl-4 space-y-1">
                            {block.items.map((itemSegments, itemIdx) => (
                                <li key={itemIdx}>{renderInlineSegments(itemSegments)}</li>
                            ))}
                        </ol>
                    );
                }

                return (
                    <p key={idx} className="leading-relaxed">
                        {renderInlineSegments(block.segments)}
                    </p>
                );
            })}
        </div>
    );
}

function getActionVisual(type) {
    switch (type) {
        case 'log_meal':
            return {
                Icon: Utensils,
                iconBg: 'bg-secondary-100 text-secondary-700',
            };
        case 'log_water':
            return {
                Icon: Droplets,
                iconBg: 'bg-primary-100 text-primary-700',
            };
        case 'log_weight':
            return {
                Icon: Scale,
                iconBg: 'bg-indigo-100 text-indigo-700',
            };
        case 'plan_event':
            return {
                Icon: Calendar,
                iconBg: 'bg-amber-100 text-amber-700',
            };
        case 'toggle_diet_break':
            return {
                Icon: ShieldCheck,
                iconBg: 'bg-emerald-100 text-emerald-700',
            };
        case 'save_diet_preferences':
            return {
                Icon: Brain,
                iconBg: 'bg-purple-100 text-purple-700',
            };
        default:
            return {
                Icon: Sparkles,
                iconBg: 'bg-secondary-100 text-secondary-700',
            };
    }
}

export default function Assistant() {
    const { currentUser } = useAuth();
    const todayKey = getLocalDateKey();
    const weekDateKeys = useMemo(() => getWeekDateKeys(todayKey), [todayKey]);

    // Live 360-degree Firestore state
    const [profile, setProfile] = useState({});
    const [goals, setGoals] = useState({});
    const [plannedEvent, setPlannedEvent] = useState(null);
    const [savedMealPlan, setSavedMealPlan] = useState(null);
    const [agentMemory, setAgentMemory] = useState('');
    const [todayLog, setTodayLog] = useState(EMPTY_TODAY_LOG);
    const [weekLogs, setWeekLogs] = useState({});
    const [weights, setWeights] = useState([]);
    const [checkIns, setCheckIns] = useState([]);
    const [telemetryRefreshKey, setTelemetryRefreshKey] = useState(0);

    // Chat & UI state
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const [resettingChat, setResettingChat] = useState(false);
    const [applyingActionId, setApplyingActionId] = useState('');
    const [actionError, setActionError] = useState('');

    // Memory panel state
    const [showMemory, setShowMemory] = useState(false);
    const [memoryDraft, setMemoryDraft] = useState('');
    const [savingMemory, setSavingMemory] = useState(false);
    const [memorySavedNotice, setMemorySavedNotice] = useState(false);

    // Image attachment state
    const [selectedImage, setSelectedImage] = useState(null);
    const [localImagePreviews, setLocalImagePreviews] = useState({});
    const fileInputRef = useRef(null);
    const messagesEndRef = useRef(null);
    const isSendingRef = useRef(false);

    // 1. Real-time listener on users/{uid}
    useEffect(() => {
        if (!currentUser) return;

        const userRef = doc(db, 'users', currentUser.uid);
        const unsubscribe = onSnapshot(
            userRef,
            (snap) => {
                if (snap.exists()) {
                    const data = snap.data() || {};
                    setProfile(data.profile || {});
                    setGoals(data.macros || {});
                    setPlannedEvent(data.plannedEvent || null);
                    setSavedMealPlan(data.savedMealPlan || null);
                    setAgentMemory(typeof data.agentMemory === 'string' ? data.agentMemory : '');
                    if (!isSendingRef.current) {
                        setMessages(
                            Array.isArray(data.assistantMessages) ? data.assistantMessages : []
                        );
                    }
                } else {
                    setProfile({});
                    setGoals({});
                    setPlannedEvent(null);
                    setSavedMealPlan(null);
                    setAgentMemory('');
                    if (!isSendingRef.current) {
                        setMessages([]);
                    }
                }
            },
            (error) => {
                console.error('Erro ao escutar perfil do usuário no Goat Coach:', error);
            }
        );

        return () => unsubscribe();
    }, [currentUser]);

    // 2. Real-time listener on users/{uid}/days/{todayKey}
    useEffect(() => {
        if (!currentUser) return;

        const logRef = doc(db, 'users', currentUser.uid, 'days', todayKey);
        const unsubscribe = onSnapshot(
            logRef,
            (snap) => {
                if (snap.exists()) {
                    const data = snap.data() || {};
                    setTodayLog({
                        totals: data.totals || {
                            calories: 0,
                            protein: 0,
                            carbs: 0,
                            fat: 0,
                            fiber: 0,
                        },
                        entries: Array.isArray(data.entries) ? data.entries : [],
                        waterMl: Number(data.waterMl) || 0,
                        steps: Number(data.steps) || 0,
                    });
                } else {
                    setTodayLog(EMPTY_TODAY_LOG);
                }
            },
            (error) => {
                console.error('Erro ao escutar diário de hoje no Goat Coach:', error);
            }
        );

        return () => unsubscribe();
    }, [currentUser, todayKey]);

    // 3. Async load of weekLogs, weights, and checkins
    const todayCalories = todayLog?.totals?.calories || 0;
    useEffect(() => {
        if (!currentUser) return;
        let cancelled = false;

        async function loadTelemetry() {
            try {
                const weekSnapsPromise = Promise.all(
                    weekDateKeys.map((key) =>
                        getDoc(doc(db, 'users', currentUser.uid, 'days', key))
                    )
                );
                const weightsPromise = getDocs(
                    collection(db, 'users', currentUser.uid, 'weights')
                );
                const checkinsPromise = getDocs(
                    collection(db, 'users', currentUser.uid, 'checkins')
                );

                const [weekSnaps, weightsSnap, checkinsSnap] = await Promise.all([
                    weekSnapsPromise,
                    weightsPromise,
                    checkinsPromise,
                ]);

                if (cancelled) return;

                const nextWeekLogs = {};
                weekDateKeys.forEach((key, idx) => {
                    const snap = weekSnaps[idx];
                    nextWeekLogs[key] = snap?.exists() ? snap.data() || {} : {};
                });

                const loadedWeights = weightsSnap.docs
                    .map((d) => {
                        const data = d.data() || {};
                        return {
                            id: d.id,
                            date: data.date || d.id,
                            weight: Number(data.weight),
                            waist:
                                data.waist !== null &&
                                data.waist !== undefined &&
                                data.waist !== ''
                                    ? Number(data.waist)
                                    : null,
                            note: data.note || '',
                        };
                    })
                    .filter(
                        (item) =>
                            typeof item.date === 'string' &&
                            Number.isFinite(item.weight) &&
                            item.weight > 0
                    );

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

                setWeekLogs(nextWeekLogs);
                setWeights(loadedWeights);
                setCheckIns(loadedCheckins);
            } catch (error) {
                console.error('Erro ao carregar telemetria semanal no Goat Coach:', error);
            }
        }

        loadTelemetry();
        return () => {
            cancelled = true;
        };
    }, [currentUser, todayKey, todayCalories, weekDateKeys, telemetryRefreshKey]);

    // Derive full 360-degree context cleanly during render
    const agentContext = useMemo(
        () =>
            buildAgentContextSummary({
                profile,
                goals,
                todayLog,
                weekLogs,
                weekDateKeys,
                weights,
                checkIns,
                plannedEvent,
                savedMealPlan,
                agentMemory,
                todayKey,
            }),
        [
            profile,
            goals,
            todayLog,
            weekLogs,
            weekDateKeys,
            weights,
            checkIns,
            plannedEvent,
            savedMealPlan,
            agentMemory,
            todayKey,
        ]
    );

    // Dynamic welcome greeting derived from live agentContext when no stored chat exists
    const welcomeMessage = useMemo(() => {
        const userName = agentContext.profile?.name;
        const greetingName = userName ? `, **${userName}**` : '';
        const { consumed, goals: ctxGoals, remaining, weightStats } = agentContext;

        const lines = [
            `Olá${greetingName}! Sou o **Goat Coach**, seu nutricionista especialista com contexto 360° da sua dieta.`,
            `- Hoje você consumiu **${consumed.calories} / ${ctxGoals.calories} kcal** (restam **${remaining.calories} kcal**, **${remaining.protein}g** de proteína e **${remaining.fiber}g** de fibras).`,
        ];

        if (weightStats.avg7d) {
            lines.push(`- Sua média móvel de peso (7d) está em **${weightStats.avg7d} kg**.`);
        }

        if (weightStats.plateauStatus?.plateau) {
            lines.push(
                `- Notei um **platô nos últimos 14 dias** — posso auditar calorias ocultas ou ajustar sua estratégia com você.`
            );
        }

        lines.push(
            `Pode me mandar o que comeu, enviar foto do prato ou rótulo, registrar água/peso ou tirar dúvidas!`
        );

        return {
            id: 'welcome-message',
            role: 'model',
            text: lines.join('\n'),
            actions: [],
            hasImage: false,
            createdAt: '',
        };
    }, [agentContext]);

    const displayMessages = messages.length > 0 ? messages : [welcomeMessage];

    // Contextual quick-prompt chips derived from live context
    const quickPrompts = useMemo(() => {
        const prompts = [];
        const { remaining, weightStats } = agentContext;

        if (weightStats.plateauStatus?.plateau) {
            prompts.push('Meu peso estagnou há 14 dias, audite calorias ocultas');
        } else if (weightStats.plateauStatus?.dietBreakRecommended) {
            prompts.push('Estou há semanas em déficit, devo ativar um Diet Break?');
        }

        if (remaining.protein > 25) {
            prompts.push(
                `Bateu fome! Sugira algo com ~${remaining.protein}g de proteína que caiba hoje`
            );
        } else {
            prompts.push('Como distribuir o restante das minhas calorias hoje?');
        }

        prompts.push('Comi 2 ovos e 1 pão francês no café');
        prompts.push('Tenho um churrasco no sábado, como compensar?');

        if (remaining.waterMl >= 500) {
            prompts.push('Bebi 500ml de água agora');
        }

        return prompts.slice(0, 4);
    }, [agentContext]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [displayMessages.length, loading]);

    async function persistMessages(nextMessages) {
        if (!currentUser) return;
        const payload = serializeMessagesForFirestore(nextMessages);
        await setDoc(
            doc(db, 'users', currentUser.uid),
            {
                assistantMessages: payload,
                updatedAt: new Date().toISOString(),
            },
            { merge: true }
        );
    }

    function handleToggleMemory() {
        if (!showMemory) {
            setMemoryDraft(agentMemory);
            setMemorySavedNotice(false);
        }
        setShowMemory((prev) => !prev);
    }

    async function handleSaveMemory(e) {
        e.preventDefault();
        if (!currentUser || savingMemory) return;
        setSavingMemory(true);
        setMemorySavedNotice(false);

        try {
            const trimmed = memoryDraft.trim();
            await setDoc(
                doc(db, 'users', currentUser.uid),
                {
                    agentMemory: trimmed,
                    updatedAt: new Date().toISOString(),
                },
                { merge: true }
            );
            setAgentMemory(trimmed);
            setMemorySavedNotice(true);
        } catch (error) {
            console.error('Erro ao salvar memória do Goat Coach:', error);
            setActionError('Não foi possível salvar suas preferências agora.');
        } finally {
            setSavingMemory(false);
        }
    }

    async function handleResetChat() {
        if (!currentUser || resettingChat || loading) return;
        setResettingChat(true);
        setActionError('');

        try {
            setMessages([]);
            setLocalImagePreviews({});
            await setDoc(
                doc(db, 'users', currentUser.uid),
                {
                    assistantMessages: [],
                    updatedAt: new Date().toISOString(),
                },
                { merge: true }
            );
        } catch (error) {
            console.error('Erro ao limpar conversa:', error);
            setActionError('Não foi possível iniciar uma nova conversa.');
        } finally {
            setResettingChat(false);
        }
    }

    function handleImageSelect(e) {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = () => {
            const result = typeof reader.result === 'string' ? reader.result : '';
            const commaIndex = result.indexOf(',');
            if (commaIndex === -1) return;

            const header = result.slice(0, commaIndex);
            const base64 = result.slice(commaIndex + 1);
            const mimeMatch = /data:([^;]+);/.exec(header);
            const mimeType = file.type || mimeMatch?.[1] || 'image/jpeg';

            setSelectedImage({
                base64,
                mimeType,
                previewUrl: result,
            });
            setActionError('');
        };
        reader.onerror = () => {
            setActionError('Não foi possível ler a imagem selecionada.');
        };
        reader.readAsDataURL(file);
    }

    function handleClearImage() {
        setSelectedImage(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    }

    async function sendMessageText(rawText) {
        const trimmedText = String(rawText || '').trim();
        const imageSnapshot = selectedImage;
        if ((!trimmedText && !imageSnapshot) || loading) return;

        const userMsgId = createMessageId('user');
        const userDisplayText = trimmedText || '📷 Foto enviada para análise nutricional';
        const userMsg = {
            id: userMsgId,
            role: 'user',
            text: userDisplayText,
            actions: [],
            hasImage: Boolean(imageSnapshot),
            createdAt: new Date().toISOString(),
        };

        if (imageSnapshot?.previewUrl) {
            setLocalImagePreviews((prev) => ({
                ...prev,
                [userMsgId]: imageSnapshot.previewUrl,
            }));
        }

        const previousMessages = messages;
        const optimisticMessages = [...previousMessages, userMsg];

        setInput('');
        handleClearImage();
        setActionError('');
        setMessages(optimisticMessages);
        setLoading(true);
        isSendingRef.current = true;

        try {
            const history = previousMessages
                .filter((m) => !String(m.id || '').startsWith('err-'))
                .map((m) => ({
                    role: m.role,
                    parts: [{ text: m.text }],
                }));

            const response = await chatWithNutritionist(
                history,
                trimmedText,
                agentContext,
                imageSnapshot
            );

            const modelMsg = {
                id: createMessageId('model'),
                role: 'model',
                text: response?.text || 'Entendido! Como posso ajudar com sua dieta?',
                actions: Array.isArray(response?.actions) ? response.actions : [],
                hasImage: false,
                createdAt: new Date().toISOString(),
            };

            const nextMessages = [...optimisticMessages, modelMsg].slice(-30);
            setMessages(nextMessages);

            try {
                await persistMessages(nextMessages);
            } catch (persistErr) {
                console.error('Erro ao salvar histórico do Goat Coach:', persistErr);
                setActionError(
                    'Resposta gerada, mas não foi possível salvar o histórico no Firestore.'
                );
            }
        } catch (error) {
            console.error('Erro no Goat Coach:', error);
            const errorMsg = {
                id: createMessageId('err'),
                role: 'model',
                text:
                    error?.message ||
                    'Desculpe, tive um problema ao processar sua resposta. Tente novamente.',
                actions: [],
                hasImage: false,
                createdAt: new Date().toISOString(),
            };
            setMessages([...optimisticMessages, errorMsg].slice(-30));
        } finally {
            isSendingRef.current = false;
            setLoading(false);
        }
    }

    async function updateActionStatus(messageId, actionId, nextStatus) {
        const nextMessages = messages.map((msg) => {
            if (msg.id !== messageId || !Array.isArray(msg.actions)) return msg;
            return {
                ...msg,
                actions: msg.actions.map((act) =>
                    act.id === actionId ? { ...act, status: nextStatus } : act
                ),
            };
        });
        setMessages(nextMessages);
        await persistMessages(nextMessages);
    }

    async function handleApplyAction(messageId, action) {
        if (!currentUser || !action || applyingActionId) return;
        setApplyingActionId(action.id);
        setActionError('');

        try {
            const userRef = doc(db, 'users', currentUser.uid);
            const logRef = doc(db, 'users', currentUser.uid, 'days', todayKey);

            if (action.type === 'log_meal') {
                const logSnap = await getDoc(logRef);
                const logData = logSnap.exists() ? logSnap.data() || {} : {};
                const prevEntries = Array.isArray(logData.entries) ? logData.entries : [];
                const nextEntry = {
                    id: Date.now().toString(),
                    ...action.payload,
                };
                const nextEntries = [...prevEntries, nextEntry];
                const totals = sumMealTotals(nextEntries);
                await setDoc(logRef, { entries: nextEntries, totals }, { merge: true });
            } else if (action.type === 'log_water') {
                const logSnap = await getDoc(logRef);
                const logData = logSnap.exists() ? logSnap.data() || {} : {};
                const nextWater = Math.max(
                    0,
                    (Number(logData.waterMl) || 0) + (Number(action.payload?.deltaMl) || 0)
                );
                await setDoc(logRef, { waterMl: nextWater }, { merge: true });
            } else if (action.type === 'log_weight') {
                const weightDate = action.payload?.date || todayKey;
                const weightValue = Number(action.payload?.weight);
                const waistValue = action.payload?.waistCm ?? null;
                const noteValue = action.payload?.note || '';

                await setDoc(
                    doc(db, 'users', currentUser.uid, 'weights', weightDate),
                    {
                        date: weightDate,
                        weight: weightValue,
                        waist: waistValue,
                        note: noteValue,
                        updatedAt: new Date().toISOString(),
                    },
                    { merge: true }
                );

                const userSnap = await getDoc(userRef);
                const userData = userSnap.exists() ? userSnap.data() || {} : {};
                const existingProfile = userData.profile || {};
                const nextProfile = {
                    ...existingProfile,
                    weight: weightValue,
                    ...(existingProfile.startWeight ? {} : { startWeight: weightValue }),
                };

                await setDoc(
                    userRef,
                    {
                        profile: nextProfile,
                        updatedAt: new Date().toISOString(),
                    },
                    { merge: true }
                );
                setTelemetryRefreshKey((prev) => prev + 1);
            } else if (action.type === 'plan_event') {
                await setDoc(
                    userRef,
                    {
                        plannedEvent: action.payload,
                        updatedAt: new Date().toISOString(),
                    },
                    { merge: true }
                );
            } else if (action.type === 'toggle_diet_break') {
                const userSnap = await getDoc(userRef);
                const userData = userSnap.exists() ? userSnap.data() || {} : {};
                const existingProfile = userData.profile || {};
                const active = Boolean(action.payload?.active);
                const days = Number(action.payload?.days) || 7;
                const dietBreakUntil = active ? shiftDateKey(todayKey, days) : '';

                if (existingProfile.weight && existingProfile.height && existingProfile.age) {
                    const { bmr } = calculateBMR({
                        weight: existingProfile.weight,
                        height: existingProfile.height,
                        age: existingProfile.age,
                        gender: existingProfile.gender || 'male',
                        bodyFatPercent: existingProfile.bodyFatPercent,
                    });

                    const calorieResult = calculateCalorieTarget({
                        bmr,
                        activityLevel: existingProfile.activityLevel || 1.2,
                        goalType: existingProfile.goalType || 'cut',
                        deficitPercent: existingProfile.deficitPercent ?? 20,
                        gender: existingProfile.gender || 'male',
                        dietBreakActive: active,
                    });

                    const macroResult = calculateMacros({
                        weight: existingProfile.weight,
                        targetWeight: existingProfile.targetWeight,
                        height: existingProfile.height,
                        targetCalories: calorieResult.targetCalories,
                        proteinMult: existingProfile.proteinMult || 2.0,
                        fatPercent: existingProfile.fatPercent || 25,
                        gender: existingProfile.gender || 'male',
                        bodyFatPercent: existingProfile.bodyFatPercent,
                    });

                    const nextMacros = {
                        calories: macroResult.calories,
                        protein: macroResult.protein,
                        carbs: macroResult.carbs,
                        fat: macroResult.fat,
                        fiber: macroResult.fiber,
                        waterMl: macroResult.waterMl,
                    };

                    const nextProfile = {
                        ...existingProfile,
                        dietBreakActive: active,
                        dietBreakUntil,
                        basal: bmr,
                        tmb: calorieResult.targetCalories,
                        targetCalories: calorieResult.targetCalories,
                    };

                    await setDoc(
                        userRef,
                        {
                            profile: nextProfile,
                            macros: nextMacros,
                            updatedAt: new Date().toISOString(),
                        },
                        { merge: true }
                    );
                } else {
                    await setDoc(
                        userRef,
                        {
                            profile: {
                                ...existingProfile,
                                dietBreakActive: active,
                                dietBreakUntil,
                            },
                            updatedAt: new Date().toISOString(),
                        },
                        { merge: true }
                    );
                }
            } else if (action.type === 'save_diet_preferences') {
                const preferencesText = String(action.payload?.preferencesText || '').trim();
                await setDoc(
                    userRef,
                    {
                        agentMemory: preferencesText,
                        updatedAt: new Date().toISOString(),
                    },
                    { merge: true }
                );
                setAgentMemory(preferencesText);
                if (showMemory) {
                    setMemoryDraft(preferencesText);
                }
            }

            await updateActionStatus(messageId, action.id, 'applied');
        } catch (error) {
            console.error('Erro ao aplicar ação do Goat Coach:', error);
            setActionError('Não foi possível aplicar a ação no app. Tente novamente.');
        } finally {
            setApplyingActionId('');
        }
    }

    async function handleDismissAction(messageId, actionId) {
        if (!currentUser || applyingActionId) return;
        setActionError('');
        try {
            await updateActionStatus(messageId, actionId, 'dismissed');
        } catch (error) {
            console.error('Erro ao ignorar ação:', error);
        }
    }

    async function handleSend(e) {
        e.preventDefault();
        await sendMessageText(input);
    }

    return (
        <div className="h-[calc(100vh-140px)] min-h-[540px] flex flex-col glass-card rounded-3xl overflow-hidden">
            {/* Header */}
            <div className="bg-white/60 px-4 py-3 border-b border-white/30 flex items-center justify-between gap-2 backdrop-blur-md">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="bg-secondary-100 p-2 rounded-xl text-secondary-600 flex-shrink-0">
                        <Sparkles size={22} />
                    </div>
                    <div className="min-w-0">
                        <h2 className="font-bold text-slate-900 text-sm sm:text-base truncate">
                            Goat Coach • Especialista Nutricional
                        </h2>
                        <p className="text-xs text-slate-500 flex items-center gap-1.5">
                            <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse flex-shrink-0" />
                            <span>Online • Contexto 360°</span>
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                        type="button"
                        onClick={handleToggleMemory}
                        className={clsx(
                            'flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-xl border transition-colors',
                            showMemory
                                ? 'bg-secondary-600 text-white border-secondary-600'
                                : 'bg-white/80 hover:bg-secondary-50 text-slate-700 border-slate-200'
                        )}
                        title="Preferências e memória persistente"
                    >
                        <Brain size={14} />
                        <span>Memória</span>
                        {agentMemory ? (
                            <span
                                className={clsx(
                                    'w-1.5 h-1.5 rounded-full',
                                    showMemory ? 'bg-white' : 'bg-secondary-500'
                                )}
                            />
                        ) : null}
                    </button>

                    <button
                        type="button"
                        onClick={handleResetChat}
                        disabled={resettingChat || loading || messages.length === 0}
                        className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded-xl bg-white/80 hover:bg-slate-100 text-slate-600 border border-slate-200 transition-colors disabled:opacity-40"
                        title="Iniciar nova conversa"
                    >
                        {resettingChat ? (
                            <Loader2 size={14} className="animate-spin" />
                        ) : (
                            <RotateCcw size={14} />
                        )}
                        <span className="hidden sm:inline">Nova conversa</span>
                    </button>
                </div>
            </div>

            {/* Live Context Strip */}
            <div className="px-4 py-2 bg-white/40 border-b border-white/25 backdrop-blur-md flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                <span className="px-2.5 py-1 rounded-full bg-primary-50 text-primary-700 border border-primary-200/70">
                    Restam: <strong>{agentContext.remaining.calories} kcal</strong>
                </span>
                <span className="px-2.5 py-1 rounded-full bg-secondary-50 text-secondary-700 border border-secondary-200/70">
                    P: <strong>{agentContext.remaining.protein}g</strong>
                </span>
                <span className="px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70">
                    Fib: <strong>{agentContext.remaining.fiber}g</strong>
                </span>
                <span className="px-2.5 py-1 rounded-full bg-sky-50 text-sky-700 border border-sky-200/70">
                    Água:{' '}
                    <strong>
                        {agentContext.consumed.waterMl}/{agentContext.goals.waterMl}ml
                    </strong>
                </span>
                {agentContext.weightStats.avg7d ? (
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                        Média 7d: <strong>{agentContext.weightStats.avg7d} kg</strong>
                    </span>
                ) : null}
                {agentContext.weightStats.plateauStatus?.plateau ? (
                    <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                        <AlertTriangle size={12} />
                        <span>Platô detectado</span>
                    </span>
                ) : null}
            </div>

            {/* Inline Memory / Preferences Panel */}
            {showMemory && (
                <form
                    onSubmit={handleSaveMemory}
                    className="px-4 py-3 bg-secondary-50/80 border-b border-secondary-200/60 backdrop-blur-md space-y-2"
                >
                    <div className="flex items-center justify-between gap-2">
                        <label
                            htmlFor="agent-memory-input"
                            className="text-xs font-bold text-secondary-900 flex items-center gap-1.5"
                        >
                            <Brain size={14} className="text-secondary-600" />
                            Memória / Preferências do Coach
                        </label>
                        {memorySavedNotice && (
                            <span className="text-[11px] font-semibold text-emerald-700">
                                Memória salva ✓
                            </span>
                        )}
                    </div>
                    <textarea
                        id="agent-memory-input"
                        rows={2}
                        value={memoryDraft}
                        onChange={(e) => {
                            setMemoryDraft(e.target.value);
                            setMemorySavedNotice(false);
                        }}
                        placeholder="Ex: Intolerância à lactose, treino às 18h, gosto de ovo/frango/cuscuz, orçamento econômico..."
                        className="w-full px-3 py-2 text-xs rounded-xl border border-secondary-200 bg-white focus:ring-2 focus:ring-secondary-400 outline-none resize-none text-slate-700"
                    />
                    <div className="flex justify-end gap-2">
                        <button
                            type="button"
                            onClick={() => setShowMemory(false)}
                            className="text-xs font-medium px-3 py-1.5 rounded-lg text-slate-600 hover:bg-white/70 transition-colors"
                        >
                            Fechar
                        </button>
                        <button
                            type="submit"
                            disabled={savingMemory}
                            className="text-xs font-semibold px-3.5 py-1.5 rounded-lg bg-secondary-600 hover:bg-secondary-700 text-white transition-colors flex items-center gap-1.5 disabled:opacity-50"
                        >
                            {savingMemory && <Loader2 size={12} className="animate-spin" />}
                            <span>Salvar Memória</span>
                        </button>
                    </div>
                </form>
            )}

            {/* Missing Gemini Key Notice */}
            {!isGeminiConfigured() && (
                <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-800 flex items-center gap-2">
                    <AlertTriangle size={14} className="flex-shrink-0 text-amber-600" />
                    <span>
                        <strong>VITE_GEMINI_API_KEY</strong> não encontrada no ambiente. Configure sua chave no arquivo <code className="font-mono">.env</code> (ou no painel de deploy) e reinicie o servidor para ativar o Goat Coach.
                    </span>
                </div>
            )}

            {/* Action / Feedback Banner */}
            {actionError && (
                <div className="px-4 py-2 bg-red-50 border-b border-red-200 text-xs text-red-700 flex items-center justify-between gap-2">
                    <span>{actionError}</span>
                    <button
                        type="button"
                        onClick={() => setActionError('')}
                        className="text-red-500 hover:text-red-700"
                    >
                        <X size={14} />
                    </button>
                </div>
            )}

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {displayMessages.map((msg, idx) => {
                    const isUser = msg.role === 'user';
                    const previewUrl = localImagePreviews[msg.id];
                    const msgActions = Array.isArray(msg.actions) ? msg.actions : [];

                    return (
                        <div
                            key={msg.id || idx}
                            className={clsx(
                                'flex gap-3 max-w-[92%] sm:max-w-[85%]',
                                isUser ? 'ml-auto flex-row-reverse' : ''
                            )}
                        >
                            <div
                                className={clsx(
                                    'w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 mt-1',
                                    isUser
                                        ? 'bg-slate-200 text-slate-600'
                                        : 'bg-secondary-600 text-white'
                                )}
                            >
                                {isUser ? <UserIcon size={16} /> : <Bot size={16} />}
                            </div>

                            <div className="space-y-2 min-w-0 flex-1">
                                <div
                                    className={clsx(
                                        'p-3.5 rounded-2xl text-sm shadow-sm',
                                        isUser
                                            ? 'bg-slate-800 text-white rounded-tr-sm whitespace-pre-wrap'
                                            : 'bg-white text-slate-700 border border-slate-100 rounded-tl-sm'
                                    )}
                                >
                                    {previewUrl ? (
                                        <img
                                            src={previewUrl}
                                            alt="Imagem enviada"
                                            className="max-h-40 rounded-xl mb-2 object-cover border border-white/20"
                                        />
                                    ) : msg.hasImage ? (
                                        <div className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-white/15 text-slate-200 mb-1.5">
                                            <Camera size={12} />
                                            <span>Imagem anexada</span>
                                        </div>
                                    ) : null}

                                    {isUser ? msg.text : <MarkdownMessage text={msg.text} />}
                                </div>

                                {/* Interactive Function-Calling Action Cards */}
                                {!isUser && msgActions.length > 0 && (
                                    <div className="space-y-2">
                                        {msgActions.map((action) => {
                                            const { Icon, iconBg } = getActionVisual(action.type);
                                            const isApplying = applyingActionId === action.id;

                                            return (
                                                <div
                                                    key={action.id}
                                                    className="glass-panel rounded-2xl p-3 border border-secondary-200/70 shadow-sm space-y-2.5"
                                                >
                                                    <div className="flex items-start gap-2.5">
                                                        <div
                                                            className={clsx(
                                                                'p-2 rounded-xl flex-shrink-0',
                                                                iconBg
                                                            )}
                                                        >
                                                            <Icon size={16} />
                                                        </div>
                                                        <div className="min-w-0 flex-1">
                                                            <p className="text-xs font-bold text-slate-900">
                                                                {action.title}
                                                            </p>
                                                            <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                                                                {action.summary}
                                                            </p>
                                                        </div>
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                                        {action.status === 'pending' && (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    disabled={Boolean(
                                                                        applyingActionId
                                                                    )}
                                                                    onClick={() =>
                                                                        handleApplyAction(
                                                                            msg.id,
                                                                            action
                                                                        )
                                                                    }
                                                                    className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-xl bg-secondary-600 hover:bg-secondary-700 text-white shadow-sm transition-colors disabled:opacity-50"
                                                                >
                                                                    {isApplying ? (
                                                                        <Loader2
                                                                            size={13}
                                                                            className="animate-spin"
                                                                        />
                                                                    ) : (
                                                                        <CheckCircle2 size={13} />
                                                                    )}
                                                                    <span>
                                                                        Confirmar e Aplicar
                                                                    </span>
                                                                </button>

                                                                <button
                                                                    type="button"
                                                                    disabled={Boolean(
                                                                        applyingActionId
                                                                    )}
                                                                    onClick={() =>
                                                                        handleDismissAction(
                                                                            msg.id,
                                                                            action.id
                                                                        )
                                                                    }
                                                                    className="flex items-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 transition-colors disabled:opacity-50"
                                                                >
                                                                    <XCircle size={13} />
                                                                    <span>Ignorar</span>
                                                                </button>
                                                            </>
                                                        )}

                                                        {action.status === 'applied' && (
                                                            <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                                                Aplicado no app ✓
                                                            </span>
                                                        )}

                                                        {action.status === 'dismissed' && (
                                                            <span className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-500 border border-slate-200">
                                                                Ignorado
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })}

                {loading && (
                    <div className="flex gap-3 max-w-[85%]">
                        <div className="w-8 h-8 rounded-full bg-secondary-600 text-white flex items-center justify-center flex-shrink-0 mt-1">
                            <Bot size={16} />
                        </div>
                        <div className="bg-white p-4 rounded-2xl rounded-tl-sm border border-slate-100 shadow-sm">
                            <div className="flex gap-1">
                                <span
                                    className="w-2 h-2 bg-secondary-400 rounded-full animate-bounce"
                                    style={{ animationDelay: '0ms' }}
                                />
                                <span
                                    className="w-2 h-2 bg-secondary-400 rounded-full animate-bounce"
                                    style={{ animationDelay: '150ms' }}
                                />
                                <span
                                    className="w-2 h-2 bg-secondary-400 rounded-full animate-bounce"
                                    style={{ animationDelay: '300ms' }}
                                />
                            </div>
                        </div>
                    </div>
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Contextual Quick-Prompt Chips */}
            <div className="px-4 pt-2.5 pb-1 bg-white/40 border-t border-white/20 backdrop-blur-md">
                <div className="flex gap-2 overflow-x-auto pb-1.5">
                    {quickPrompts.map((promptText) => (
                        <button
                            key={promptText}
                            type="button"
                            disabled={loading}
                            onClick={() => sendMessageText(promptText)}
                            className="flex-shrink-0 text-xs font-medium px-3 py-1.5 rounded-full bg-white hover:bg-secondary-50 text-secondary-700 border border-secondary-200 shadow-sm transition-colors disabled:opacity-50"
                        >
                            {promptText}
                        </button>
                    ))}
                </div>
            </div>

            {/* Image Attachment Preview */}
            {selectedImage?.previewUrl && (
                <div className="px-4 pt-2 bg-white/50 backdrop-blur-md flex items-center gap-3">
                    <div className="relative inline-block">
                        <img
                            src={selectedImage.previewUrl}
                            alt="Pré-visualização da foto"
                            className="h-16 w-16 object-cover rounded-xl border border-secondary-200 shadow-sm"
                        />
                        <button
                            type="button"
                            onClick={handleClearImage}
                            className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-800 text-white flex items-center justify-center shadow hover:bg-slate-900"
                            title="Remover foto"
                        >
                            <X size={12} />
                        </button>
                    </div>
                    <span className="text-xs text-slate-600">
                        Foto pronta para análise nutricional ou lançamento
                    </span>
                </div>
            )}

            {/* Input Area */}
            <form onSubmit={handleSend} className="p-4 pt-2 bg-white/50 backdrop-blur-md">
                <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleImageSelect}
                    className="hidden"
                />

                <div className="flex gap-2">
                    <button
                        type="button"
                        disabled={loading}
                        onClick={() => fileInputRef.current?.click()}
                        className="bg-white hover:bg-secondary-50 text-secondary-600 border border-slate-200 p-3 rounded-xl transition-colors disabled:opacity-50 flex-shrink-0"
                        title="Enviar foto de prato ou rótulo"
                    >
                        <Camera size={20} />
                    </button>

                    <input
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        disabled={loading}
                        placeholder="Pergunte, envie foto ou diga o que comeu..."
                        className="flex-1 min-w-0 px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-secondary-500 outline-none bg-white transition-all disabled:bg-slate-50 text-sm"
                    />

                    <button
                        type="submit"
                        disabled={(!input.trim() && !selectedImage) || loading}
                        className="bg-secondary-600 hover:bg-secondary-700 text-white p-3 rounded-xl transition-all shadow-lg shadow-secondary-200 disabled:opacity-50 disabled:shadow-none active:scale-95 flex-shrink-0"
                        title="Enviar mensagem"
                    >
                        {loading ? <Loader2 className="animate-spin" size={20} /> : <Send size={20} />}
                    </button>
                </div>
            </form>
        </div>
    );
}
