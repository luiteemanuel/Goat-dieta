import React, { useState, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../firebase';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { X, Sparkles, Loader2, Camera } from 'lucide-react';
import { analyzeFood } from '../services/ai';
import { getLocalDateKey } from '../utils/date';
import { sumMealTotals, normalizeMealMacros } from '../utils/nutrition';

function createInitialForm(initialData) {
    if (initialData) {
        const macros = initialData.macros || {};
        return {
            name: initialData.name || '',
            amount: initialData.amount || '',
            time: initialData.time || new Date().toTimeString().slice(0, 5),
            calories: macros.calories ?? '',
            protein: macros.protein ?? '',
            carbs: macros.carbs ?? '',
            fat: macros.fat ?? '',
            fiber: macros.fiber ?? '',
            description: '',
        };
    }

    return {
        name: '',
        amount: '',
        time: new Date().toTimeString().slice(0, 5),
        calories: '',
        protein: '',
        carbs: '',
        fat: '',
        fiber: '',
        description: '',
    };
}

export default function AddMealModal({
    isOpen,
    onClose,
    initialData,
    dateKey,
    existingMeals = [],
}) {
    const { currentUser } = useAuth();
    const [loading, setLoading] = useState(false);
    const [aiLoading, setAiLoading] = useState(false);
    const [imageData, setImageData] = useState(null);
    const [errorMessage, setErrorMessage] = useState('');
    const fileInputRef = useRef(null);

    const [form, setForm] = useState(() => createInitialForm(initialData));

    if (!isOpen) return null;

    const targetDateKey = dateKey || getLocalDateKey();

    function handleChange(e) {
        const { name, value } = e.target;
        setForm((prev) => ({ ...prev, [name]: value }));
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

            setImageData({
                base64,
                mimeType,
                previewUrl: result,
            });
            setErrorMessage('');
        };
        reader.onerror = () => {
            setErrorMessage('Não foi possível ler a imagem selecionada.');
        };
        reader.readAsDataURL(file);
    }

    function handleRemoveImage() {
        setImageData(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
        }
    }

    async function handleAiAnalysis() {
        if (!form.description.trim() && !imageData) return;
        setAiLoading(true);
        setErrorMessage('');

        try {
            const payloadImage = imageData
                ? { base64: imageData.base64, mimeType: imageData.mimeType }
                : null;
            const data = await analyzeFood(form.description, payloadImage);
            setForm((prev) => ({
                ...prev,
                name: data.name || prev.name,
                amount: data.amount || '1 porção',
                calories: data.calories ?? '',
                protein: data.protein ?? '',
                carbs: data.carbs ?? '',
                fat: data.fat ?? '',
                fiber: data.fiber ?? 0,
            }));
        } catch (error) {
            console.error('AI Error:', error);
            setErrorMessage(`Erro na IA: ${error.message || 'Erro desconhecido'}`);
        } finally {
            setAiLoading(false);
        }
    }

    async function handleSubmit(e) {
        e.preventDefault();
        if (!currentUser) return;
        setLoading(true);
        setErrorMessage('');

        const rawMacros = {
            calories: Math.max(0, Math.round(Number(form.calories) || 0)),
            protein: Math.max(0, Math.round(Number(form.protein) || 0)),
            carbs: Math.max(0, Math.round(Number(form.carbs) || 0)),
            fat: Math.max(0, Math.round(Number(form.fat) || 0)),
            fiber: Math.max(0, Math.round(Number(form.fiber) || 0)),
        };

        const normalized = normalizeMealMacros(rawMacros);
        const hasExplicitCalories =
            String(form.calories ?? '').trim() !== '' && rawMacros.calories > 0;

        const mealEntry = {
            id: initialData?.id || Date.now().toString(),
            name: form.name.trim(),
            amount: form.amount.trim() || '1 porção',
            time: form.time || new Date().toTimeString().slice(0, 5),
            macros: {
                calories: hasExplicitCalories ? rawMacros.calories : normalized.calories,
                protein: normalized.protein,
                carbs: normalized.carbs,
                fat: normalized.fat,
                fiber: normalized.fiber,
            },
        };

        const logRef = doc(db, 'users', currentUser.uid, 'days', targetDateKey);

        try {
            const docSnap = await getDoc(logRef);
            const currentEntries = docSnap.exists()
                ? docSnap.data().entries || []
                : Array.isArray(existingMeals)
                  ? existingMeals
                  : [];

            let nextEntries;
            if (initialData) {
                let replaced = false;
                nextEntries = currentEntries.map((entry) => {
                    if (replaced) return entry;
                    const matches = initialData.id
                        ? entry.id === initialData.id
                        : entry.name === initialData.name && entry.time === initialData.time;
                    if (matches) {
                        replaced = true;
                        return mealEntry;
                    }
                    return entry;
                });
                if (!replaced) {
                    nextEntries = [...currentEntries, mealEntry];
                }
            } else {
                nextEntries = [...currentEntries, mealEntry];
            }

            const totals = sumMealTotals(nextEntries);
            await setDoc(logRef, { entries: nextEntries, totals }, { merge: true });
            onClose();
        } catch (error) {
            console.error('Error saving meal:', error);
            setErrorMessage('Erro ao salvar refeição. Tente novamente.');
        } finally {
            setLoading(false);
        }
    }

    const canAnalyze = Boolean(form.description.trim() || imageData);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />

            <div className="relative w-full max-w-lg bg-white rounded-3xl p-6 md:p-8 shadow-2xl overflow-hidden max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between mb-6">
                    <h2 className="text-2xl font-bold text-slate-900">
                        {initialData ? 'Editar Refeição' : 'Nova Refeição'}
                    </h2>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 hover:bg-slate-100 rounded-full transition-colors"
                        aria-label="Fechar modal"
                    >
                        <X size={24} className="text-slate-500" />
                    </button>
                </div>

                {errorMessage && (
                    <div className="mb-4 px-4 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
                        {errorMessage}
                    </div>
                )}

                {!initialData && (
                    <div className="mb-8 space-y-3">
                        <label className="block text-sm font-semibold text-slate-700">
                            Descreva seu prato ou envie foto/rótulo para IA calcular
                        </label>
                        <div className="flex gap-2">
                            <input
                                type="text"
                                name="description"
                                value={form.description}
                                onChange={handleChange}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && canAnalyze && !aiLoading) {
                                        e.preventDefault();
                                        handleAiAnalysis();
                                    }
                                }}
                                className="flex-1 min-w-0 px-4 py-3 rounded-xl border border-secondary-200 focus:ring-2 focus:ring-secondary-500 outline-none bg-secondary-50 placeholder-secondary-300 text-sm"
                                placeholder='"200g de frango com batata doce"'
                            />
                            <input
                                ref={fileInputRef}
                                type="file"
                                accept="image/*"
                                capture="environment"
                                onChange={handleImageSelect}
                                className="hidden"
                            />
                            <button
                                type="button"
                                onClick={() => fileInputRef.current?.click()}
                                className="bg-slate-100 hover:bg-slate-200 text-slate-700 p-3 rounded-xl transition-colors shrink-0"
                                title="Tirar foto ou enviar imagem"
                                aria-label="Tirar foto ou enviar imagem"
                            >
                                <Camera size={20} />
                            </button>
                            <button
                                type="button"
                                onClick={handleAiAnalysis}
                                disabled={aiLoading || !canAnalyze}
                                className="bg-secondary-600 hover:bg-secondary-700 text-white p-3 rounded-xl transition-all shadow-lg shadow-secondary-200 disabled:opacity-60 disabled:shadow-none shrink-0"
                                title="Analisar com IA"
                                aria-label="Analisar com IA"
                            >
                                {aiLoading ? <Loader2 className="animate-spin" size={20} /> : <Sparkles size={20} />}
                            </button>
                        </div>

                        {imageData?.previewUrl && (
                            <div className="relative inline-flex items-center gap-3 p-2 rounded-xl bg-secondary-50 border border-secondary-200">
                                <img
                                    src={imageData.previewUrl}
                                    alt="Pré-visualização do alimento ou rótulo"
                                    className="w-16 h-16 object-cover rounded-lg"
                                />
                                <div className="text-xs text-slate-600 pr-6">
                                    <p className="font-semibold text-slate-800">Imagem pronta</p>
                                    <p>Toque no ícone ✨ para analisar</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={handleRemoveImage}
                                    className="absolute top-1.5 right-1.5 p-1 bg-white/90 hover:bg-red-50 text-slate-500 hover:text-red-600 rounded-full shadow-sm"
                                    aria-label="Remover imagem"
                                >
                                    <X size={14} />
                                </button>
                            </div>
                        )}
                    </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-6">
                    <div className="grid grid-cols-2 gap-4">
                        <div className="col-span-2">
                            <label className="block text-sm font-medium text-slate-700 mb-1">
                                Nome do Alimento
                            </label>
                            <input
                                required
                                name="name"
                                value={form.name}
                                onChange={handleChange}
                                className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none"
                                placeholder="Ex: Café da Manhã"
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">
                                Quantidade
                            </label>
                            <input
                                name="amount"
                                value={form.amount}
                                onChange={handleChange}
                                className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none"
                                placeholder="Ex: 1 prato"
                            />
                        </div>
                        <div>
                            <label className="block text-sm font-medium text-slate-700 mb-1">
                                Horário
                            </label>
                            <input
                                type="time"
                                name="time"
                                value={form.time}
                                onChange={handleChange}
                                className="w-full px-4 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none"
                            />
                        </div>
                    </div>

                    <div className="p-4 bg-slate-50 rounded-xl space-y-4 border border-slate-100">
                        <h3 className="font-semibold text-slate-700 flex items-center gap-2">
                            Informações Nutricionais
                        </h3>

                        <div className="space-y-4">
                            <div className="relative">
                                <label className="block text-xs uppercase font-bold text-slate-500 mb-1">
                                    Calorias
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    name="calories"
                                    value={form.calories}
                                    onChange={handleChange}
                                    className="w-full px-4 py-2 pr-14 rounded-xl border border-slate-200 focus:ring-2 focus:ring-primary-500 outline-none font-bold text-slate-800"
                                />
                                <span className="absolute right-4 bottom-2.5 text-slate-400 text-sm">
                                    kcal
                                </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                <div>
                                    <label className="block text-xs uppercase font-bold text-blue-600 mb-1">
                                        Proteína (g)
                                    </label>
                                    <input
                                        type="number"
                                        min="0"
                                        name="protein"
                                        value={form.protein}
                                        onChange={handleChange}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-blue-500 outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs uppercase font-bold text-green-600 mb-1">
                                        Carbos (g)
                                    </label>
                                    <input
                                        type="number"
                                        min="0"
                                        name="carbs"
                                        value={form.carbs}
                                        onChange={handleChange}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-green-500 outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs uppercase font-bold text-yellow-600 mb-1">
                                        Gorduras (g)
                                    </label>
                                    <input
                                        type="number"
                                        min="0"
                                        name="fat"
                                        value={form.fat}
                                        onChange={handleChange}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-yellow-500 outline-none"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs uppercase font-bold text-emerald-600 mb-1">
                                        Fibras (g)
                                    </label>
                                    <input
                                        type="number"
                                        min="0"
                                        name="fiber"
                                        value={form.fiber}
                                        onChange={handleChange}
                                        className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-emerald-500 outline-none"
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="pt-2">
                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full bg-primary-600 hover:bg-primary-700 text-white font-bold py-4 rounded-xl shadow-lg shadow-primary-200 transition-all active:scale-[0.98] disabled:opacity-70"
                        >
                            {loading ? 'Salvando...' : 'Salvar Refeição'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
