import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../firebase';
import { doc, getDoc, setDoc, onSnapshot } from 'firebase/firestore';
import {
    Plus,
    Trash2,
    Edit2,
    Coffee,
    Sun,
    Moon,
    Utensils,
    ChevronLeft,
    ChevronRight,
    Copy,
    Star,
    X,
} from 'lucide-react';
import AddMealModal from './AddMealModal';
import { getLocalDateKey, shiftDateKey, formatDatePtBr } from '../utils/date';
import { sumMealTotals } from '../utils/nutrition';

function getFavoriteKey(item) {
    if (!item) return '';
    const name = String(item.name || '').trim().toLowerCase();
    const amount = String(item.amount || '').trim().toLowerCase();
    return `${name}::${amount}`;
}

function cleanMacros(macros = {}) {
    return {
        calories: Math.max(0, Math.round(Number(macros.calories) || 0)),
        protein: Math.max(0, Math.round(Number(macros.protein) || 0)),
        carbs: Math.max(0, Math.round(Number(macros.carbs) || 0)),
        fat: Math.max(0, Math.round(Number(macros.fat) || 0)),
        fiber: Math.max(0, Math.round(Number(macros.fiber) || 0)),
    };
}

export default function FoodLog() {
    const { currentUser } = useAuth();
    const [selectedDate, setSelectedDate] = useState(() => getLocalDateKey());
    const [meals, setMeals] = useState([]);
    const [dayTotals, setDayTotals] = useState(null);
    const [loadedDate, setLoadedDate] = useState(null);
    const [favoriteMeals, setFavoriteMeals] = useState([]);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [selectedMeal, setSelectedMeal] = useState(null);
    const [copyingYesterday, setCopyingYesterday] = useState(false);
    const [feedback, setFeedback] = useState(null);
    const feedbackTimerRef = useRef(null);

    const todayKey = getLocalDateKey();
    const isNextDisabled = selectedDate >= todayKey;
    const loading = Boolean(currentUser) && loadedDate !== selectedDate;

    function showFeedback(text, type = 'info') {
        if (feedbackTimerRef.current) {
            clearTimeout(feedbackTimerRef.current);
        }
        setFeedback({ text, type });
        feedbackTimerRef.current = setTimeout(() => {
            setFeedback(null);
        }, 3500);
    }

    useEffect(() => {
        return () => {
            if (feedbackTimerRef.current) {
                clearTimeout(feedbackTimerRef.current);
            }
        };
    }, []);

    useEffect(() => {
        if (!currentUser) return undefined;

        const logRef = doc(db, 'users', currentUser.uid, 'days', selectedDate);
        let unsubscribe = () => {};

        try {
            unsubscribe = onSnapshot(
                logRef,
                (docSnap) => {
                    if (docSnap.exists()) {
                        const data = docSnap.data();
                        setMeals(Array.isArray(data.entries) ? data.entries : []);
                        setDayTotals(data.totals || null);
                    } else {
                        setMeals([]);
                        setDayTotals(null);
                    }
                    setLoadedDate(selectedDate);
                },
                (error) => {
                    console.error('Error listening to day log:', error);
                    setMeals([]);
                    setDayTotals(null);
                    setLoadedDate(selectedDate);
                }
            );
        } catch (error) {
            console.error('Error setting up day log listener:', error);
        }

        return () => unsubscribe();
    }, [currentUser, selectedDate]);

    useEffect(() => {
        if (!currentUser) return undefined;

        const userRef = doc(db, 'users', currentUser.uid);
        let unsubscribe = () => {};

        try {
            unsubscribe = onSnapshot(
                userRef,
                (docSnap) => {
                    if (docSnap.exists()) {
                        const data = docSnap.data();
                        setFavoriteMeals(Array.isArray(data.favoriteMeals) ? data.favoriteMeals : []);
                    } else {
                        setFavoriteMeals([]);
                    }
                },
                (error) => {
                    console.error('Error listening to favorite meals:', error);
                    setFavoriteMeals([]);
                }
            );
        } catch (error) {
            console.error('Error setting up favorite meals listener:', error);
        }

        return () => unsubscribe();
    }, [currentUser]);

    async function handleDelete(meal) {
        if (!currentUser) return;
        if (!confirm('Tem certeza que deseja remover este alimento?')) return;

        const logRef = doc(db, 'users', currentUser.uid, 'days', selectedDate);

        let removed = false;
        const nextEntries = meals.filter((entry) => {
            if (removed) return true;
            const matches = meal.id
                ? entry.id === meal.id
                : entry === meal ||
                  (entry.name === meal.name &&
                      entry.time === meal.time &&
                      entry.amount === meal.amount);
            if (matches) {
                removed = true;
                return false;
            }
            return true;
        });

        const totals = sumMealTotals(nextEntries);

        try {
            await setDoc(logRef, { entries: nextEntries, totals }, { merge: true });
        } catch (error) {
            console.error('Error deleting meal:', error);
            showFeedback('Não foi possível remover a refeição.', 'error');
        }
    }

    async function handleCopyYesterday() {
        if (!currentUser || copyingYesterday) return;
        setCopyingYesterday(true);

        try {
            const yesterdayKey = shiftDateKey(selectedDate, -1);
            const yesterdayRef = doc(db, 'users', currentUser.uid, 'days', yesterdayKey);
            const yesterdaySnap = await getDoc(yesterdayRef);

            const yesterdayEntries = yesterdaySnap.exists()
                ? yesterdaySnap.data().entries || []
                : [];

            if (!Array.isArray(yesterdayEntries) || yesterdayEntries.length === 0) {
                showFeedback('Nenhuma refeição encontrada no dia anterior.', 'info');
                return;
            }

            const timestamp = Date.now();
            const clonedEntries = yesterdayEntries.map((entry, idx) => ({
                ...entry,
                id: `${timestamp}-${idx}`,
                macros: cleanMacros(entry.macros || entry),
            }));

            const nextEntries = [...meals, ...clonedEntries];
            const totals = sumMealTotals(nextEntries);
            const logRef = doc(db, 'users', currentUser.uid, 'days', selectedDate);

            await setDoc(logRef, { entries: nextEntries, totals }, { merge: true });
            showFeedback(
                `${clonedEntries.length} ${clonedEntries.length === 1 ? 'refeição copiada' : 'refeições copiadas'} de ontem!`,
                'success'
            );
        } catch (error) {
            console.error('Error copying yesterday meals:', error);
            showFeedback('Erro ao copiar refeições de ontem.', 'error');
        } finally {
            setCopyingYesterday(false);
        }
    }

    function isMealFavorited(meal) {
        const key = getFavoriteKey(meal);
        return favoriteMeals.some(
            (fav) =>
                (meal.favId && fav.favId === meal.favId) ||
                (key && getFavoriteKey(fav) === key)
        );
    }

    async function handleToggleFavorite(meal) {
        if (!currentUser) return;
        const userRef = doc(db, 'users', currentUser.uid);
        const key = getFavoriteKey(meal);
        const exists = isMealFavorited(meal);

        let nextFavorites;
        if (exists) {
            nextFavorites = favoriteMeals.filter(
                (fav) =>
                    !(
                        (meal.favId && fav.favId === meal.favId) ||
                        (key && getFavoriteKey(fav) === key)
                    )
            );
        } else {
            const newFav = {
                favId: meal.favId || `fav-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                name: meal.name || 'Refeição',
                amount: meal.amount || '1 porção',
                macros: cleanMacros(meal.macros || {}),
            };
            nextFavorites = [...favoriteMeals, newFav];
        }

        try {
            await setDoc(userRef, { favoriteMeals: nextFavorites }, { merge: true });
            showFeedback(
                exists ? 'Removido dos favoritos.' : 'Adicionado aos favoritos!',
                'success'
            );
        } catch (error) {
            console.error('Error updating favorite meals:', error);
            showFeedback('Erro ao atualizar favoritos.', 'error');
        }
    }

    async function handleRemoveFavorite(e, fav) {
        e.stopPropagation();
        if (!currentUser) return;

        const userRef = doc(db, 'users', currentUser.uid);
        const favKey = getFavoriteKey(fav);
        const nextFavorites = favoriteMeals.filter((item) =>
            fav.favId ? item.favId !== fav.favId : getFavoriteKey(item) !== favKey
        );

        try {
            await setDoc(userRef, { favoriteMeals: nextFavorites }, { merge: true });
        } catch (error) {
            console.error('Error removing favorite meal:', error);
            showFeedback('Erro ao remover favorito.', 'error');
        }
    }

    async function handleAddFavorite(fav) {
        if (!currentUser) return;

        const nowTime = new Date().toTimeString().slice(0, 5);
        const newEntry = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: fav.name || 'Refeição',
            amount: fav.amount || '1 porção',
            time: nowTime,
            macros: cleanMacros(fav.macros || {}),
        };

        const nextEntries = [...meals, newEntry];
        const totals = sumMealTotals(nextEntries);
        const logRef = doc(db, 'users', currentUser.uid, 'days', selectedDate);

        try {
            await setDoc(logRef, { entries: nextEntries, totals }, { merge: true });
            showFeedback(`"${newEntry.name}" adicionado ao diário!`, 'success');
        } catch (error) {
            console.error('Error adding favorite meal:', error);
            showFeedback('Erro ao adicionar favorito.', 'error');
        }
    }

    function handleOpenNewMeal() {
        setSelectedMeal(null);
        setIsModalOpen(true);
    }

    function handleEdit(meal) {
        setSelectedMeal(meal);
        setIsModalOpen(true);
    }

    function handleCloseModal() {
        setIsModalOpen(false);
        setSelectedMeal(null);
    }

    const getMealIcon = (time) => {
        const hour = parseInt(String(time || '12:00').split(':')[0], 10);
        if (hour < 10) return <Coffee size={20} className="text-yellow-600" />;
        if (hour < 16) return <Sun size={20} className="text-orange-500" />;
        return <Moon size={20} className="text-indigo-500" />;
    };

    const sortedMeals = [...meals].sort((a, b) =>
        (a.time || '').localeCompare(b.time || '')
    );

    const computedTotals = meals.length > 0 ? sumMealTotals(meals) : cleanMacros(dayTotals || {});

    return (
        <div className="space-y-6 pb-20">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4">
                    <div>
                        <h1 className="text-2xl font-bold text-slate-900">Diário Alimentar</h1>
                        <p className="text-slate-500 text-sm">Registre suas refeições do dia</p>
                    </div>

                    <div className="flex items-center self-start sm:self-auto gap-1 bg-white/80 backdrop-blur-md border border-slate-200 rounded-xl px-1.5 py-1 shadow-sm">
                        <button
                            type="button"
                            onClick={() => setSelectedDate((prev) => shiftDateKey(prev, -1))}
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                            aria-label="Dia anterior"
                        >
                            <ChevronLeft size={18} />
                        </button>
                        <span className="text-sm font-semibold text-slate-800 px-2 min-w-[116px] text-center">
                            {formatDatePtBr(selectedDate)}
                        </span>
                        <button
                            type="button"
                            onClick={() => setSelectedDate((prev) => shiftDateKey(prev, 1))}
                            disabled={isNextDisabled}
                            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors disabled:opacity-35 disabled:pointer-events-none"
                            aria-label="Próximo dia"
                        >
                            <ChevronRight size={18} />
                        </button>
                    </div>
                </div>

                <div className="flex items-center gap-2 sm:gap-3">
                    <button
                        type="button"
                        onClick={handleCopyYesterday}
                        disabled={copyingYesterday}
                        className="flex items-center gap-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 px-3.5 py-2.5 rounded-xl font-medium shadow-sm transition-all active:scale-95 disabled:opacity-60 text-sm"
                    >
                        <Copy size={17} className="text-secondary-600" />
                        <span>{copyingYesterday ? 'Copiando...' : 'Copiar de Ontem'}</span>
                    </button>
                    <button
                        type="button"
                        onClick={handleOpenNewMeal}
                        className="flex items-center gap-2 bg-primary-600 hover:bg-primary-700 text-white px-4 py-2.5 rounded-xl font-medium shadow-lg shadow-primary-200 transition-all active:scale-95 text-sm"
                    >
                        <Plus size={19} />
                        <span className="hidden md:inline">Adicionar Refeição</span>
                        <span className="md:hidden">Adicionar</span>
                    </button>
                </div>
            </div>

            {feedback && (
                <div
                    className={`px-4 py-2.5 rounded-xl text-sm font-medium border flex items-center justify-between ${
                        feedback.type === 'success'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : feedback.type === 'error'
                              ? 'bg-red-50 text-red-800 border-red-200'
                              : 'bg-primary-50 text-primary-800 border-primary-200'
                    }`}
                >
                    <span>{feedback.text}</span>
                    <button
                        type="button"
                        onClick={() => setFeedback(null)}
                        className="p-1 opacity-70 hover:opacity-100"
                        aria-label="Fechar aviso"
                    >
                        <X size={15} />
                    </button>
                </div>
            )}

            {favoriteMeals.length > 0 && (
                <div className="glass-card p-3.5 rounded-2xl space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                        <Star size={14} className="text-amber-500 fill-amber-400" />
                        <span>Refeições Favoritas</span>
                        <span className="text-slate-400 font-normal normal-case">
                            (toque para adicionar rápido)
                        </span>
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                        {favoriteMeals.map((fav, idx) => (
                            <div
                                key={fav.favId || `${getFavoriteKey(fav)}-${idx}`}
                                onClick={() => handleAddFavorite(fav)}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        handleAddFavorite(fav);
                                    }
                                }}
                                className="flex items-center gap-2 shrink-0 bg-white/80 hover:bg-primary-50 border border-slate-200 hover:border-primary-300 rounded-xl pl-3 pr-2 py-1.5 cursor-pointer transition-colors group"
                            >
                                <div className="text-left">
                                    <div className="text-xs font-semibold text-slate-800 leading-tight">
                                        {fav.name}
                                    </div>
                                    <div className="text-[11px] text-slate-500">
                                        {fav.macros?.calories ?? 0} kcal · P:{fav.macros?.protein ?? 0}g
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={(e) => handleRemoveFavorite(e, fav)}
                                    className="p-1 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                                    aria-label={`Remover ${fav.name} dos favoritos`}
                                >
                                    <X size={13} />
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            {!loading && meals.length > 0 && (
                <div className="glass-panel px-4 py-3 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                    <span className="font-semibold text-slate-700">Total do dia:</span>
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="font-bold text-slate-900">{computedTotals.calories} kcal</span>
                        <span className="text-blue-600 font-medium">P: {computedTotals.protein}g</span>
                        <span className="text-green-600 font-medium">C: {computedTotals.carbs}g</span>
                        <span className="text-yellow-600 font-medium">G: {computedTotals.fat}g</span>
                        <span className="text-emerald-600 font-medium">Fib: {computedTotals.fiber}g</span>
                    </div>
                </div>
            )}

            {loading ? (
                <div className="text-center py-12 text-slate-500">Carregando refeições...</div>
            ) : sortedMeals.length === 0 ? (
                <div className="glass-card p-12 rounded-2xl text-center space-y-4">
                    <div className="bg-slate-100 w-16 h-16 rounded-full flex items-center justify-center mx-auto text-slate-400">
                        <Utensils size={32} />
                    </div>
                    <div>
                        <h3 className="text-lg font-semibold text-slate-900">Nenhuma refeição registrada</h3>
                        <p className="text-slate-500">
                            Comece adicionando uma refeição ou copie do dia anterior!
                        </p>
                    </div>
                </div>
            ) : (
                <div className="space-y-3">
                    {sortedMeals.map((meal, index) => {
                        const macros = meal.macros || {};
                        const favorited = isMealFavorited(meal);

                        return (
                            <div
                                key={meal.id || `${meal.name}-${meal.time}-${index}`}
                                className="glass-panel p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 group hover:border-primary-200 transition-all"
                            >
                                <div className="flex items-center gap-3.5 min-w-0">
                                    <div className="bg-slate-100 p-3 rounded-xl shrink-0">
                                        {getMealIcon(meal.time)}
                                    </div>
                                    <div className="min-w-0">
                                        <h3 className="font-bold text-slate-900 truncate">{meal.name}</h3>
                                        <div className="text-sm text-slate-500 flex items-center gap-2 flex-wrap">
                                            <span>{meal.time || '--:--'}</span>
                                            <span className="w-1 h-1 bg-slate-300 rounded-full" />
                                            <span>{meal.amount || '1 porção'}</span>
                                        </div>
                                    </div>
                                </div>

                                <div className="flex items-center justify-between sm:justify-end gap-4 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-200/60">
                                    <div className="text-left sm:text-right">
                                        <div className="font-bold text-slate-900 text-sm sm:text-base">
                                            {macros.calories ?? 0} kcal
                                        </div>
                                        <div className="text-xs text-slate-500 flex flex-wrap gap-x-2.5 gap-y-0.5 sm:justify-end">
                                            <span className="text-blue-600 font-medium">
                                                P: {macros.protein ?? 0}g
                                            </span>
                                            <span className="text-green-600 font-medium">
                                                C: {macros.carbs ?? 0}g
                                            </span>
                                            <span className="text-yellow-600 font-medium">
                                                G: {macros.fat ?? 0}g
                                            </span>
                                            <span className="text-emerald-600 font-medium">
                                                Fib: {macros.fiber ?? 0}g
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => handleToggleFavorite(meal)}
                                            className={`p-2 rounded-lg transition-colors ${
                                                favorited
                                                    ? 'text-amber-500 bg-amber-50 hover:bg-amber-100'
                                                    : 'text-slate-400 hover:text-amber-500 hover:bg-amber-50'
                                            }`}
                                            aria-label={
                                                favorited
                                                    ? 'Remover dos favoritos'
                                                    : 'Salvar nos favoritos'
                                            }
                                        >
                                            <Star
                                                size={18}
                                                className={favorited ? 'fill-amber-400' : ''}
                                            />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleEdit(meal)}
                                            className="p-2 text-slate-400 hover:text-primary-600 hover:bg-primary-50 rounded-lg transition-colors"
                                            aria-label="Editar refeição"
                                        >
                                            <Edit2 size={18} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDelete(meal)}
                                            className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                            aria-label="Excluir refeição"
                                        >
                                            <Trash2 size={18} />
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {isModalOpen && (
                <AddMealModal
                    key={selectedMeal?.id || `${selectedMeal?.name || 'new'}-${selectedMeal?.time || ''}`}
                    isOpen={isModalOpen}
                    onClose={handleCloseModal}
                    initialData={selectedMeal}
                    dateKey={selectedDate}
                    existingMeals={meals}
                />
            )}
        </div>
    );
}
