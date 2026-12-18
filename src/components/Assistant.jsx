import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../firebase';
import { doc, getDoc } from 'firebase/firestore';
import { Send, Bot, User as UserIcon, Loader2, Sparkles } from 'lucide-react';
import { chatWithNutritionist } from '../services/ai';
import { getLocalDateKey } from '../utils/date';
import clsx from 'clsx';

const QUICK_PROMPTS = [
    'Bateu fome! O que comer com os macros que sobram?',
    'Como está minha proteína e fibra hoje?',
    'Tenho um churrasco no fim de semana, como compensar?',
    'Sugira um jantar leve e que dê saciedade',
];

export default function Assistant() {
    const { currentUser } = useAuth();
    const [messages, setMessages] = useState([]);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const [userContext, setUserContext] = useState(null);
    const messagesEndRef = useRef(null);

    useEffect(() => {
        async function loadContext() {
            if (!currentUser) return;

            const today = getLocalDateKey();
            const userRef = doc(db, 'users', currentUser.uid);
            const logRef = doc(db, 'users', currentUser.uid, 'days', today);

            try {
                const [userSnap, logSnap] = await Promise.all([
                    getDoc(userRef),
                    getDoc(logRef),
                ]);

                const userData = userSnap.exists() ? userSnap.data() || {} : {};
                const profile = userData.profile || {};
                const goals = userData.macros || {};

                const logData = logSnap.exists() ? logSnap.data() || {} : {};
                const consumed = logData.totals || { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 };
                const entries = Array.isArray(logData.entries) ? logData.entries : [];

                setUserContext({ profile, goals, consumed, entries });

                const targetKcal = Number(goals.calories || profile.targetCalories || profile.tmb || 2000) || 2000;

                // Initial greeting
                setMessages([
                    {
                        role: 'model',
                        text: `Olá ${profile.name || 'Nutri'}! Sou seu assistente nutricional. Vi que você consumiu ${consumed?.calories || 0} calorias hoje. Como posso te ajudar a atingir sua meta de ${targetKcal} kcal?`,
                    },
                ]);
            } catch (error) {
                console.error("Error loading context:", error);
                setUserContext({
                    profile: {},
                    goals: {},
                    consumed: { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 },
                    entries: [],
                });
                setMessages([
                    {
                        role: 'model',
                        text: 'Olá! Sou seu assistente nutricional. Como posso te ajudar hoje?',
                    },
                ]);
            }
        }
        loadContext();
    }, [currentUser]);

    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    async function sendMessageText(rawText) {
        const userMessage = String(rawText || '').trim();
        if (!userMessage || loading) return;

        setInput('');
        const previousMessages = messages;
        setMessages((prev) => [...prev, { role: 'user', text: userMessage }]);
        setLoading(true);

        try {
            // Format history for Gemini (excluding the last user message we just added visually)
            const history = previousMessages.map((m) => ({
                role: m.role,
                parts: [{ text: m.text }],
            }));

            const responseText = await chatWithNutritionist(history, userMessage, userContext);
            setMessages((prev) => [...prev, { role: 'model', text: responseText }]);
        } catch (error) {
            console.error("Assistant error:", error);
            setMessages((prev) => [
                ...prev,
                { role: 'model', text: 'Desculpe, tive um problema ao processar sua resposta. Tente novamente.' },
            ]);
        } finally {
            setLoading(false);
        }
    }

    async function handleSend(e) {
        e.preventDefault();
        await sendMessageText(input);
    }

    return (
        <div className="h-[calc(100vh-140px)] flex flex-col glass-card rounded-3xl overflow-hidden">
            {/* Header */}
            <div className="bg-white/50 p-4 border-b border-white/20 flex items-center gap-3 backdrop-blur-md">
                <div className="bg-purple-100 p-2 rounded-xl text-purple-600">
                    <Sparkles size={24} />
                </div>
                <div>
                    <h2 className="font-bold text-slate-900">Assistente Nutricional</h2>
                    <p className="text-xs text-slate-500 flex items-center gap-1">
                        <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse"></span>
                        Online e contextualizado
                    </p>
                </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {messages.map((msg, idx) => {
                    const isUser = msg.role === 'user';
                    return (
                        <div
                            key={idx}
                            className={clsx(
                                "flex gap-3 max-w-[85%]",
                                isUser ? "ml-auto flex-row-reverse" : ""
                            )}
                        >
                            <div
                                className={clsx(
                                    "w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 mt-1",
                                    isUser ? "bg-slate-200 text-slate-600" : "bg-purple-600 text-white"
                                )}
                            >
                                {isUser ? <UserIcon size={16} /> : <Bot size={16} />}
                            </div>

                            <div
                                className={clsx(
                                    "p-3.5 rounded-2xl text-sm leading-relaxed shadow-sm whitespace-pre-wrap",
                                    isUser
                                        ? "bg-slate-800 text-white rounded-tr-sm"
                                        : "bg-white text-slate-700 border border-slate-100 rounded-tl-sm"
                                )}
                            >
                                {msg.text}
                            </div>
                        </div>
                    );
                })}

                {loading && (
                    <div className="flex gap-3 max-w-[85%]">
                        <div className="w-8 h-8 rounded-full bg-purple-600 text-white flex items-center justify-center flex-shrink-0 mt-1">
                            <Bot size={16} />
                        </div>
                        <div className="bg-white p-4 rounded-2xl rounded-tl-sm border border-slate-100 shadow-sm">
                            <div className="flex gap-1">
                                <span className="w-2 h-2 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></span>
                                <span className="w-2 h-2 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></span>
                                <span className="w-2 h-2 bg-purple-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></span>
                            </div>
                        </div>
                    </div>
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Quick-Prompt Chips */}
            <div className="px-4 pt-2.5 pb-1 bg-white/40 border-t border-white/20 backdrop-blur-md">
                <div className="flex gap-2 overflow-x-auto pb-1.5">
                    {QUICK_PROMPTS.map((promptText) => (
                        <button
                            key={promptText}
                            type="button"
                            disabled={loading}
                            onClick={() => sendMessageText(promptText)}
                            className="flex-shrink-0 text-xs font-medium px-3 py-1.5 rounded-full bg-white hover:bg-purple-50 text-purple-700 border border-purple-200 shadow-sm transition-colors disabled:opacity-50"
                        >
                            {promptText}
                        </button>
                    ))}
                </div>
            </div>

            {/* Input Area */}
            <form onSubmit={handleSend} className="p-4 pt-2 bg-white/50 backdrop-blur-md">
                <div className="flex gap-2">
                    <input
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        disabled={loading}
                        placeholder="Pergunte sobre sua dieta, alimentos ou receitas..."
                        className="flex-1 px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-purple-500 outline-none bg-white transition-all disabled:bg-slate-50"
                    />
                    <button
                        type="submit"
                        disabled={!input.trim() || loading}
                        className="bg-purple-600 hover:bg-purple-700 text-white p-3 rounded-xl transition-all shadow-lg shadow-purple-200 disabled:opacity-50 disabled:shadow-none active:scale-95"
                    >
                        {loading ? <Loader2 className="animate-spin" /> : <Send size={20} />}
                    </button>
                </div>
            </form>
        </div>
    );
}
