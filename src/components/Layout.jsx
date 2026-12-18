import React from 'react';
import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { LayoutDashboard, Utensils, MessageSquare, User, LogOut, CalendarDays, TrendingDown } from 'lucide-react';
import clsx from 'clsx';

export default function Layout() {
    const { currentUser, logout } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    async function handleLogout() {
        try {
            await logout();
            navigate('/login');
        } catch (error) {
            console.error("Failed to log out", error);
        }
    }

    if (!currentUser) return <Outlet />;

    const navItems = [
        { path: '/', icon: LayoutDashboard, label: 'Dashboard', shortLabel: 'Início' },
        { path: '/log', icon: Utensils, label: 'Alimentação', shortLabel: 'Diário' },
        { path: '/progress', icon: TrendingDown, label: 'Evolução', shortLabel: 'Evolução' },
        { path: '/mealplan', icon: CalendarDays, label: 'Cardápio', shortLabel: 'Cardápio' },
        { path: '/assistant', icon: MessageSquare, label: 'Assistente IA', shortLabel: 'IA' },
        { path: '/settings', icon: User, label: 'Perfil', shortLabel: 'Perfil' },
    ];

    return (
        <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
            {/* Compact Top Header (Mobile) */}
            <header className="md:hidden sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-slate-200 px-4 pb-3 pt-safe flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                    <div className="bg-primary-600 p-1.5 rounded-xl text-white">
                        <img src="/goat-icon.png" alt="Goat Dieta" className="w-5 h-5 object-contain" />
                    </div>
                    <span className="text-lg font-bold bg-gradient-to-r from-primary-600 to-secondary-600 bg-clip-text text-transparent">
                        Goat Dieta
                    </span>
                </div>
                <button
                    onClick={handleLogout}
                    aria-label="Sair"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-slate-600 hover:bg-slate-100 hover:text-red-600 transition-colors text-sm font-medium"
                >
                    <LogOut size={16} />
                    <span>Sair</span>
                </button>
            </header>

            {/* Sidebar (Desktop) */}
            <nav className="hidden md:flex bg-white border-r border-slate-200 w-64 flex-shrink-0 z-50 flex-col">
                <div className="h-full flex flex-col">
                    <div className="p-6 flex items-center gap-3">
                        <div className="bg-primary-600 p-2 rounded-xl text-white">
                            <img src="/goat-icon.png" alt="Goat Dieta" className="w-6 h-6 object-contain" />
                        </div>
                        <span className="text-xl font-bold bg-gradient-to-r from-primary-600 to-secondary-600 bg-clip-text text-transparent">
                            Goat Dieta
                        </span>
                    </div>

                    <div className="flex-1 px-4 space-y-1 overflow-y-auto">
                        {navItems.map((item) => {
                            const Icon = item.icon;
                            const isActive = location.pathname === item.path;
                            return (
                                <Link
                                    key={item.path}
                                    to={item.path}
                                    className={clsx(
                                        "flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 font-medium",
                                        isActive
                                            ? "bg-primary-50 text-primary-700 shadow-sm"
                                            : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                                    )}
                                >
                                    <Icon size={20} />
                                    {item.label}
                                </Link>
                            );
                        })}
                    </div>

                    <div className="p-4 border-t border-slate-100 space-y-2">
                        <button
                            onClick={handleLogout}
                            className="flex items-center gap-3 px-4 py-3 w-full rounded-xl text-slate-600 hover:bg-slate-50 hover:text-red-600 transition-colors font-medium"
                        >
                            <LogOut size={20} />
                            Sair
                        </button>
                        <p className="px-4 text-[11px] text-slate-400">
                            Feito por{' '}
                            <a
                                href="https://luite.is-a.dev/"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-primary-600 hover:text-primary-700 hover:underline"
                            >
                                Luite
                            </a>
                        </p>
                    </div>
                </div>
            </nav>

            {/* Main Content */}
            <main className="flex-1 overflow-y-auto md:h-screen pb-20 md:pb-0">
                <div className="p-4 md:p-8 max-w-7xl mx-auto">
                    <Outlet />
                </div>
            </main>

            {/* Fixed Bottom Navigation (Mobile) */}
            <nav className="md:hidden fixed bottom-0 inset-x-0 z-50 bg-white/95 backdrop-blur-md border-t border-slate-200 px-1 pt-1.5 pb-safe">
                <div className="grid grid-cols-6 gap-1">
                    {navItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = location.pathname === item.path;
                        return (
                            <Link
                                key={item.path}
                                to={item.path}
                                className={clsx(
                                    "flex flex-col items-center justify-center py-1.5 px-1 rounded-xl transition-colors text-[11px] font-medium",
                                    isActive
                                        ? "text-primary-700 bg-primary-50"
                                        : "text-slate-500 hover:text-slate-900"
                                )}
                            >
                                <Icon size={18} />
                                <span className="mt-0.5 truncate max-w-full">{item.shortLabel}</span>
                            </Link>
                        );
                    })}
                </div>
            </nav>
        </div>
    );
}
