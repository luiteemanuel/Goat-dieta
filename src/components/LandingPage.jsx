import { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import {
    calculateBMR,
    calculateCalorieTarget,
    calculateMacros,
    normalizeHeightCm,
} from '../utils/nutrition';
import {
    Sparkles,
    Calculator,
    TrendingDown,
    CalendarDays,
    Camera,
    Smartphone,
    ShieldCheck,
    ArrowRight,
    CheckCircle2,
    AlertCircle,
    Loader2,
    Droplets,
    Flame,
    Utensils,
    Bot,
    Share,
    PlusSquare,
    Apple,
} from 'lucide-react';
import clsx from 'clsx';

const FEATURES = [
    {
        icon: Calculator,
        color: 'bg-primary-100 text-primary-700',
        title: 'Cálculo Clínico no Peso-Alvo',
        description:
            'Mifflin-St Jeor e Katch-McArdle com déficit percentual, piso seguro (1200/1500 kcal) e proteína ajustada para jornadas de -20 kg.',
    },
    {
        icon: Bot,
        color: 'bg-secondary-100 text-secondary-700',
        title: 'Goat Coach IA 360°',
        description:
            'Agente especialista com referência TACO/TBCA que lê seus macros restantes, peso, check-ins e aplica ações no app com 1 clique.',
    },
    {
        icon: Camera,
        color: 'bg-emerald-100 text-emerald-700',
        title: 'Diário por Texto ou Foto',
        description:
            'Fotografe seu prato ou rótulo nutricional para estimar calorias, macros e fibras, além de Copiar de Ontem e Favoritos.',
    },
    {
        icon: TrendingDown,
        color: 'bg-indigo-100 text-indigo-700',
        title: 'Média Móvel 7d & Platô',
        description:
            'Filtra oscilações de retenção hídrica, acompanha marcos de 2 em 2 kg, detecta platôs reais e sugere Diet Break.',
    },
    {
        icon: Flame,
        color: 'bg-amber-100 text-amber-700',
        title: 'Banco Semanal de Calorias',
        description:
            'Tem churrasco ou evento no sábado? Redistribua calorias suavemente nos outros dias sem sair do déficit semanal.',
    },
    {
        icon: CalendarDays,
        color: 'bg-sky-100 text-sky-700',
        title: 'Cardápio & Lista de Compras',
        description:
            'Gera cardápio brasileiro acessível com lançamento direto no diário e lista de compras separada por setor de mercado.',
    },
];

export default function LandingPage() {
    const { currentUser, login, signup } = useAuth();
    const navigate = useNavigate();

    // Integrated Auth Box State
    const [authTab, setAuthTab] = useState('login'); // 'login' | 'signup'
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [authError, setAuthError] = useState('');
    const [authLoading, setAuthLoading] = useState(false);

    // Interactive Public Simulator State
    const [sim, setSim] = useState({
        weight: '115',
        targetWeight: '95',
        height: '174',
        age: '27',
        gender: 'male',
        activityLevel: '1.375',
        goalType: 'cut',
    });

    const simResult = useMemo(() => {
        const w = Number(sim.weight);
        const h = normalizeHeightCm(sim.height);
        const a = Number(sim.age);
        if (!Number.isFinite(w) || w <= 0 || h <= 0 || !Number.isFinite(a) || a <= 0) {
            return null;
        }

        try {
            const bmrRes = calculateBMR({
                weight: w,
                height: h,
                age: a,
                gender: sim.gender,
            });
            const calRes = calculateCalorieTarget({
                bmr: bmrRes.bmr,
                activityLevel: Number(sim.activityLevel),
                goalType: sim.goalType,
                deficitPercent: 20,
                gender: sim.gender,
            });
            const macroRes = calculateMacros({
                weight: w,
                targetWeight: Number(sim.targetWeight) || undefined,
                height: h,
                targetCalories: calRes.targetCalories,
                proteinMult: 2.0,
                fatPercent: 25,
                gender: sim.gender,
            });
            return { bmrRes, calRes, macroRes, normalizedHeight: h };
        } catch {
            return null;
        }
    }, [sim]);

    function handleSimChange(e) {
        const { name, value } = e.target;
        setSim((prev) => ({ ...prev, [name]: value }));
    }

    function switchToSignupAndFocus() {
        setAuthTab('signup');
        setAuthError('');
        const authEl = document.getElementById('acesso');
        if (authEl) {
            authEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    async function handleAuthSubmit(e) {
        e.preventDefault();
        if (authLoading) return;

        setAuthError('');

        if (authTab === 'signup') {
            if (password.length < 6) {
                setAuthError('A senha deve ter pelo menos 6 caracteres.');
                return;
            }
            if (password !== confirmPassword) {
                setAuthError('As senhas não coincidem.');
                return;
            }
        }

        setAuthLoading(true);
        try {
            if (authTab === 'login') {
                await login(email.trim(), password);
            } else {
                await signup(email.trim(), password);
            }
            navigate('/');
        } catch (error) {
            console.error('Auth error on LandingPage:', error);
            if (authTab === 'login') {
                setAuthError('Não foi possível entrar. Verifique email e senha.');
            } else {
                setAuthError('Erro ao criar conta. Verifique se o email já não está em uso.');
            }
        } finally {
            setAuthLoading(false);
        }
    }

    return (
        <div className="min-h-screen bg-gradient-to-b from-slate-50 via-primary-50/30 to-slate-50 text-slate-900">
            {/* Top Navbar */}
            <header className="sticky top-0 z-40 bg-white/85 backdrop-blur-md border-b border-slate-200/80 pt-safe pb-3 px-4">
                <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5">
                        <div className="bg-primary-600 p-2 rounded-xl text-white shadow-sm">
                            <img
                                src="/goat-icon.png"
                                alt="Goat Dieta"
                                className="w-6 h-6 object-contain"
                            />
                        </div>
                        <span className="text-xl font-bold bg-gradient-to-r from-primary-600 to-secondary-600 bg-clip-text text-transparent">
                            Goat Dieta
                        </span>
                    </div>

                    <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
                        <a href="#simulador" className="hover:text-primary-600 transition-colors">
                            Simulador
                        </a>
                        <a href="#recursos" className="hover:text-primary-600 transition-colors">
                            Recursos
                        </a>
                        <a href="#ios" className="hover:text-primary-600 transition-colors">
                            App iOS
                        </a>
                    </nav>

                    <div className="flex items-center gap-2">
                        {currentUser ? (
                            <Link
                                to="/"
                                className="inline-flex items-center gap-1.5 bg-primary-600 hover:bg-primary-700 text-white text-sm font-semibold px-4 py-2 rounded-xl shadow-sm transition-colors"
                            >
                                <span>Ir para o Dashboard</span>
                                <ArrowRight size={16} />
                            </Link>
                        ) : (
                            <>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setAuthTab('login');
                                        document
                                            .getElementById('acesso')
                                            ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                    }}
                                    className="text-sm font-semibold text-slate-700 hover:text-primary-700 px-3 py-2 rounded-xl hover:bg-slate-100 transition-colors"
                                >
                                    Entrar
                                </button>
                                <button
                                    type="button"
                                    onClick={switchToSignupAndFocus}
                                    className="text-sm font-semibold bg-primary-600 hover:bg-primary-700 text-white px-4 py-2 rounded-xl shadow-sm transition-colors"
                                >
                                    Criar Conta
                                </button>
                            </>
                        )}
                    </div>
                </div>
            </header>

            <main className="max-w-7xl mx-auto px-4 py-10 md:py-16 space-y-20">
                {/* Hero + Integrated Auth Area */}
                <section className="grid lg:grid-cols-12 gap-10 items-center">
                    <div className="lg:col-span-7 space-y-6">
                        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-secondary-50 border border-secondary-200 text-secondary-700 text-xs font-semibold">
                            <Sparkles size={14} />
                            <span>Emagrecimento sustentável • Web, iPhone (PWA) &amp; iOS Nativo</span>
                        </div>

                        <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-slate-900 leading-[1.1]">
                            Perca peso com{' '}
                            <span className="bg-gradient-to-r from-primary-600 to-secondary-600 bg-clip-text text-transparent">
                                ciência real
                            </span>{' '}
                            e um Coach IA que acompanha cada grama.
                        </h1>

                        <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
                            Feito para jornadas reais de longo prazo (como perder 20 kg sem
                            passar fome): cálculo validado no peso-alvo, média móvel de 7 dias,
                            banco semanal para eventos e o <strong>Goat Coach IA</strong> lendo
                            suas metas em tempo real.
                        </p>

                        <div className="flex flex-wrap gap-3">
                            <a
                                href="#simulador"
                                className="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold px-6 py-3.5 rounded-xl shadow-lg transition-all active:scale-[0.98]"
                            >
                                <Calculator size={18} />
                                <span>Simular minhas calorias</span>
                            </a>
                            <a
                                href="#ios"
                                className="inline-flex items-center gap-2 bg-white hover:bg-slate-100 text-slate-800 font-semibold px-5 py-3.5 rounded-xl border border-slate-200 shadow-sm transition-colors"
                            >
                                <Smartphone size={18} className="text-primary-600" />
                                <span>Usar no iPhone (iOS)</span>
                            </a>
                        </div>

                        <div className="grid grid-cols-3 gap-3 pt-2 max-w-lg">
                            {[
                                { label: 'Fórmulas', value: 'Mifflin / Katch' },
                                { label: 'Alimentos', value: 'Tabela TACO' },
                                { label: 'Coach IA', value: 'Ações 1-clique' },
                            ].map((stat) => (
                                <div
                                    key={stat.label}
                                    className="glass-panel rounded-2xl p-3 border border-slate-200/70"
                                >
                                    <p className="text-[11px] font-medium text-slate-500">
                                        {stat.label}
                                    </p>
                                    <p className="text-xs sm:text-sm font-bold text-slate-900 mt-0.5">
                                        {stat.value}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Integrated Login / Signup Card */}
                    <div id="acesso" className="lg:col-span-5">
                        <div className="glass-card rounded-3xl p-6 sm:p-8 border border-white/60 shadow-2xl">
                            {currentUser ? (
                                <div className="text-center space-y-5 py-4">
                                    <div className="inline-flex bg-emerald-100 text-emerald-700 p-4 rounded-2xl">
                                        <CheckCircle2 size={32} />
                                    </div>
                                    <div className="space-y-1">
                                        <h2 className="text-2xl font-bold text-slate-900">
                                            Sessão ativa!
                                        </h2>
                                        <p className="text-sm text-slate-500">
                                            Logado como{' '}
                                            <strong className="text-slate-700">
                                                {currentUser.email}
                                            </strong>
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => navigate('/')}
                                        className="w-full flex items-center justify-center gap-2 bg-primary-600 hover:bg-primary-700 text-white font-semibold py-3.5 rounded-xl shadow-lg shadow-primary-200 transition-all"
                                    >
                                        <span>Abrir Meu Painel</span>
                                        <ArrowRight size={18} />
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-6">
                                    <div className="flex p-1 bg-slate-100 rounded-2xl">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setAuthTab('login');
                                                setAuthError('');
                                            }}
                                            className={clsx(
                                                'flex-1 py-2.5 text-sm font-semibold rounded-xl transition-all',
                                                authTab === 'login'
                                                    ? 'bg-white text-slate-900 shadow-sm'
                                                    : 'text-slate-500 hover:text-slate-800'
                                            )}
                                        >
                                            Entrar
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setAuthTab('signup');
                                                setAuthError('');
                                            }}
                                            className={clsx(
                                                'flex-1 py-2.5 text-sm font-semibold rounded-xl transition-all',
                                                authTab === 'signup'
                                                    ? 'bg-white text-slate-900 shadow-sm'
                                                    : 'text-slate-500 hover:text-slate-800'
                                            )}
                                        >
                                            Criar Conta
                                        </button>
                                    </div>

                                    <div>
                                        <h2 className="text-xl font-bold text-slate-900">
                                            {authTab === 'login'
                                                ? 'Acesse sua dieta'
                                                : 'Comece sua jornada'}
                                        </h2>
                                        <p className="text-xs text-slate-500 mt-1">
                                            {authTab === 'login'
                                                ? 'Seus dados sincronizam entre navegador e iPhone.'
                                                : 'Crie sua conta gratuita para salvar metas, pesagens e cardápios.'}
                                        </p>
                                    </div>

                                    {authError && (
                                        <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-xl flex items-center gap-2 text-xs font-medium">
                                            <AlertCircle size={16} className="flex-shrink-0" />
                                            <span>{authError}</span>
                                        </div>
                                    )}

                                    <form onSubmit={handleAuthSubmit} className="space-y-4">
                                        <div>
                                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                                                Email
                                            </label>
                                            <input
                                                type="email"
                                                required
                                                value={email}
                                                onChange={(e) => setEmail(e.target.value)}
                                                placeholder="voce@email.com"
                                                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-white focus:ring-2 focus:ring-primary-500 outline-none text-sm"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                                                Senha
                                            </label>
                                            <input
                                                type="password"
                                                required
                                                value={password}
                                                onChange={(e) => setPassword(e.target.value)}
                                                placeholder="••••••••"
                                                className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-white focus:ring-2 focus:ring-primary-500 outline-none text-sm"
                                            />
                                        </div>

                                        {authTab === 'signup' && (
                                            <div>
                                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                                    Confirmar Senha
                                                </label>
                                                <input
                                                    type="password"
                                                    required
                                                    value={confirmPassword}
                                                    onChange={(e) =>
                                                        setConfirmPassword(e.target.value)
                                                    }
                                                    placeholder="••••••••"
                                                    className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-white focus:ring-2 focus:ring-primary-500 outline-none text-sm"
                                                />
                                            </div>
                                        )}

                                        <button
                                            type="submit"
                                            disabled={authLoading}
                                            className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-primary-600 to-secondary-600 hover:from-primary-700 hover:to-secondary-700 text-white font-semibold py-3.5 rounded-xl shadow-lg shadow-primary-200 transition-all active:scale-[0.98] disabled:opacity-60"
                                        >
                                            {authLoading ? (
                                                <Loader2 size={18} className="animate-spin" />
                                            ) : null}
                                            <span>
                                                {authTab === 'login'
                                                    ? 'Entrar no Sistema'
                                                    : 'Criar Conta Grátis'}
                                            </span>
                                        </button>
                                    </form>
                                </div>
                            )}
                        </div>
                    </div>
                </section>

                {/* Interactive Nutrition Calculator Preview */}
                <section id="simulador" className="glass-card rounded-3xl p-6 sm:p-10 space-y-8">
                    <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                        <div>
                            <span className="text-xs font-bold uppercase tracking-wider text-primary-600">
                                Simulador Interativo
                            </span>
                            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 mt-1">
                                Calcule sua meta real agora (sem cadastro)
                            </h2>
                            <p className="text-sm text-slate-500 mt-1">
                                Usa o mesmo motor validado do app (inclusive conversão automática de
                                metros para cm).
                            </p>
                        </div>
                    </div>

                    <div className="grid lg:grid-cols-12 gap-8 items-start">
                        {/* Simulator Inputs */}
                        <div className="lg:col-span-6 grid grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Peso Atual (kg)
                                </label>
                                <input
                                    type="number"
                                    step="0.1"
                                    name="weight"
                                    value={sim.weight}
                                    onChange={handleSimChange}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:ring-2 focus:ring-primary-500"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Peso Alvo (kg)
                                </label>
                                <input
                                    type="number"
                                    step="0.1"
                                    name="targetWeight"
                                    value={sim.targetWeight}
                                    onChange={handleSimChange}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:ring-2 focus:ring-primary-500"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Altura (cm)
                                </label>
                                <input
                                    type="number"
                                    step="any"
                                    name="height"
                                    value={sim.height}
                                    onChange={handleSimChange}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:ring-2 focus:ring-primary-500"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Idade
                                </label>
                                <input
                                    type="number"
                                    name="age"
                                    value={sim.age}
                                    onChange={handleSimChange}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:ring-2 focus:ring-primary-500"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Gênero
                                </label>
                                <select
                                    name="gender"
                                    value={sim.gender}
                                    onChange={handleSimChange}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:ring-2 focus:ring-primary-500"
                                >
                                    <option value="male">Masculino</option>
                                    <option value="female">Feminino</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Objetivo
                                </label>
                                <select
                                    name="goalType"
                                    value={sim.goalType}
                                    onChange={handleSimChange}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:ring-2 focus:ring-primary-500"
                                >
                                    <option value="cut">Emagrecer (-20%)</option>
                                    <option value="maintain">Manter Peso</option>
                                    <option value="bulk">Ganhar Massa (+300)</option>
                                </select>
                            </div>
                            <div className="col-span-2">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                    Nível de Atividade
                                </label>
                                <select
                                    name="activityLevel"
                                    value={sim.activityLevel}
                                    onChange={handleSimChange}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm outline-none focus:ring-2 focus:ring-primary-500"
                                >
                                    <option value="1.2">Sedentário (x1.2)</option>
                                    <option value="1.375">Levemente Ativo (x1.375)</option>
                                    <option value="1.55">Moderadamente Ativo (x1.55)</option>
                                    <option value="1.725">Muito Ativo (x1.725)</option>
                                    <option value="1.9">Super Ativo (x1.9)</option>
                                </select>
                            </div>
                        </div>

                        {/* Simulator Output */}
                        <div className="lg:col-span-6 bg-slate-900 text-white rounded-2xl p-6 space-y-5">
                            {simResult ? (
                                <>
                                    <div className="flex items-center justify-between border-b border-white/10 pb-4">
                                        <div>
                                            <p className="text-xs text-slate-400">
                                                Meta Diária Recomendada
                                            </p>
                                            <p className="text-4xl font-black text-primary-400 mt-0.5">
                                                {simResult.calRes.targetCalories}{' '}
                                                <span className="text-base font-medium text-slate-300">
                                                    kcal/dia
                                                </span>
                                            </p>
                                        </div>
                                        <div className="text-right text-xs text-slate-300 space-y-1">
                                            <p>
                                                TMB: <strong>{simResult.bmrRes.bmr} kcal</strong>
                                            </p>
                                            <p>
                                                TDEE: <strong>{simResult.calRes.tdee} kcal</strong>
                                            </p>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
                                        <div className="bg-white/5 rounded-xl p-3">
                                            <p className="text-[11px] text-blue-300 font-semibold">
                                                Proteína
                                            </p>
                                            <p className="text-lg font-bold">
                                                {simResult.macroRes.protein}g
                                            </p>
                                        </div>
                                        <div className="bg-white/5 rounded-xl p-3">
                                            <p className="text-[11px] text-emerald-300 font-semibold">
                                                Carbos
                                            </p>
                                            <p className="text-lg font-bold">
                                                {simResult.macroRes.carbs}g
                                            </p>
                                        </div>
                                        <div className="bg-white/5 rounded-xl p-3">
                                            <p className="text-[11px] text-amber-300 font-semibold">
                                                Gorduras
                                            </p>
                                            <p className="text-lg font-bold">
                                                {simResult.macroRes.fat}g
                                            </p>
                                        </div>
                                        <div className="bg-white/5 rounded-xl p-3">
                                            <p className="text-[11px] text-teal-300 font-semibold">
                                                Fibras
                                            </p>
                                            <p className="text-lg font-bold">
                                                {simResult.macroRes.fiber}g
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                                        <div className="flex items-center gap-2 text-xs text-sky-300">
                                            <Droplets size={15} />
                                            <span>
                                                Meta de Água:{' '}
                                                <strong>{simResult.macroRes.waterMl} ml/dia</strong>
                                            </span>
                                        </div>

                                        {!currentUser && (
                                            <button
                                                type="button"
                                                onClick={switchToSignupAndFocus}
                                                className="inline-flex items-center gap-1.5 text-xs font-bold bg-primary-500 hover:bg-primary-400 text-slate-950 px-4 py-2 rounded-xl transition-colors"
                                            >
                                                <span>Salvar metas criando conta</span>
                                                <ArrowRight size={14} />
                                            </button>
                                        )}
                                    </div>
                                </>
                            ) : (
                                <p className="text-sm text-slate-400 py-8 text-center">
                                    Preencha peso, altura e idade para visualizar sua simulação.
                                </p>
                            )}
                        </div>
                    </div>
                </section>

                {/* Features Grid */}
                <section id="recursos" className="space-y-8">
                    <div className="text-center max-w-2xl mx-auto space-y-2">
                        <span className="text-xs font-bold uppercase tracking-wider text-secondary-600">
                            Tudo em um só lugar
                        </span>
                        <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
                            Projetado para manter consistência mês após mês
                        </h2>
                    </div>

                    <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {FEATURES.map((feat) => {
                            const Icon = feat.icon;
                            return (
                                <div
                                    key={feat.title}
                                    className="glass-card rounded-2xl p-6 space-y-3 hover:border-primary-200 transition-all"
                                >
                                    <div
                                        className={clsx(
                                            'w-11 h-11 rounded-xl flex items-center justify-center',
                                            feat.color
                                        )}
                                    >
                                        <Icon size={22} />
                                    </div>
                                    <h3 className="font-bold text-slate-900">{feat.title}</h3>
                                    <p className="text-sm text-slate-600 leading-relaxed">
                                        {feat.description}
                                    </p>
                                </div>
                            );
                        })}
                    </div>
                </section>

                {/* iOS App Section */}
                <section
                    id="ios"
                    className="glass-card rounded-3xl p-6 sm:p-10 grid md:grid-cols-2 gap-8 items-center"
                >
                    <div className="space-y-4">
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900 text-white text-xs font-semibold">
                            <Apple size={14} />
                            <span>Pronto para iPhone (iOS)</span>
                        </div>
                        <h2 className="text-2xl sm:text-3xl font-bold text-slate-900">
                            Use no iPhone hoje mesmo ou compile para a App Store
                        </h2>
                        <p className="text-sm text-slate-600 leading-relaxed">
                            O Goat Dieta conta com <strong>PWA otimizado para Safari</strong>{' '}
                            (tela cheia, ícone na tela inicial e suporte a <em>safe areas</em> do
                            notch/Dynamic Island) e também com projeto nativo{' '}
                            <strong>Capacitor iOS</strong> preparado para Xcode, TestFlight e futuro
                            Android.
                        </p>
                    </div>

                    <div className="space-y-3">
                        <div className="bg-white rounded-2xl p-4 border border-slate-200 space-y-2">
                            <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                                <Smartphone size={16} className="text-primary-600" />
                                Instalar no iPhone agora (via Safari):
                            </h3>
                            <ol className="text-xs text-slate-600 space-y-1.5 list-decimal pl-4">
                                <li>
                                    Abra o site no Safari e toque em{' '}
                                    <span className="inline-flex items-center gap-1 font-semibold text-slate-800 align-middle">
                                        <Share size={12} /> Compartilhar
                                    </span>
                                </li>
                                <li>
                                    Toque em{' '}
                                    <span className="inline-flex items-center gap-1 font-semibold text-slate-800 align-middle">
                                        <PlusSquare size={12} /> Adicionar à Tela de Início
                                    </span>
                                </li>
                            </ol>
                        </div>

                        <div className="bg-slate-900 text-slate-200 rounded-2xl p-4 space-y-1.5">
                            <p className="text-xs font-bold text-white flex items-center gap-1.5">
                                <ShieldCheck size={15} className="text-emerald-400" />
                                Projeto Nativo iOS (Capacitor + Xcode)
                            </p>
                            <p className="text-xs text-slate-400">
                                Bundle <code className="text-primary-300">com.goatdieta.app</code>{' '}
                                configurado em <code className="text-primary-300">ios/App</code> com
                                permissões de câmera para foto de pratos e rótulos.
                            </p>
                        </div>
                    </div>
                </section>
            </main>

            <footer className="border-t border-slate-200 bg-white/60 py-8 px-4 pb-safe">
                <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 font-semibold text-slate-700">
                        <Utensils size={14} className="text-primary-600" />
                        <span>Goat Dieta • Nutrição Inteligente</span>
                        <span className="text-slate-300">•</span>
                        <span className="font-normal text-slate-500">
                            Feito por{' '}
                            <a
                                href="https://luite.is-a.dev/"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-primary-600 hover:text-primary-700 underline decoration-primary-300 underline-offset-2"
                            >
                                Luite
                            </a>
                        </span>
                    </div>
                    <p className="text-center sm:text-right">
                        Ferramenta de apoio nutricional. Para condições clínicas específicas,
                        acompanhe com nutricionista e médico.
                    </p>
                </div>
            </footer>
        </div>
    );
}
