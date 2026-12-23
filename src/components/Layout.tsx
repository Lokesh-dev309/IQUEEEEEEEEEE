import { useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Briefcase,
  ClipboardList,
  Compass,
  CreditCard,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Sun,
  Tag,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { isProfileSubscribed } from '../lib/types';

export function VettedDeskIcon({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-xl bg-[#1D4ED8] text-white shadow-xs ring-1 ring-blue-500/20 shrink-0 ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className="h-4 w-4"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M5 7l7 11 7-11" />
        <path d="M9.5 7L12 11l2.5-4" strokeOpacity="0.65" />
      </svg>
    </span>
  );
}

export function PublicHeader() {
  const { user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  const navLinks = [
    {
      to: '/#roles',
      label: 'Open Roles',
      icon: Briefcase,
      active: location.pathname === '/' && location.hash === '#roles',
    },
    {
      to: '/#how-it-works',
      label: 'How it Works',
      icon: Compass,
      active: location.pathname === '/' && location.hash === '#how-it-works',
    },
    {
      to: '/#pricing',
      label: 'Pricing',
      icon: Tag,
      active: location.pathname === '/' && location.hash === '#pricing',
    },
    {
      to: user ? (user.role === 'admin' ? '/admin' : '/feed') : '/login',
      label: user ? 'Open Portal' : 'Sign in',
      icon: user ? LayoutDashboard : LogIn,
      active: location.pathname === '/login',
    },
  ];

  return (
    <header className="sticky top-0 z-30 px-4 sm:px-6 pt-3 sm:pt-4 pointer-events-none">
      <div className="pointer-events-auto mx-auto max-w-6xl">
        <div className="flex h-15 items-center justify-between gap-4 rounded-full border border-slate-200/90 dark:border-slate-700/70 bg-white/85 dark:bg-slate-900/80 backdrop-blur-xl px-3 sm:px-4 shadow-[0_10px_32px_-8px_rgba(15,23,42,0.12)] dark:shadow-[0_14px_36px_-10px_rgba(0,0,0,0.55)] transition-all duration-300">
          <Link
            to="/"
            onClick={() => setMenuOpen(false)}
            className="inline-flex items-center gap-2.5 pl-1 pr-2 py-1 rounded-full font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity"
          >
            <VettedDeskIcon className="h-8 w-8 rounded-full" />
            <span>VettedDesk</span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-1 rounded-full bg-slate-100/85 dark:bg-slate-800/70 p-1 text-xs sm:text-[13px] font-medium text-slate-600 dark:text-slate-300"
          >
            {navLinks.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 transition-all duration-200 whitespace-nowrap shrink-0 ${
                    item.active
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'hover:bg-white/80 dark:hover:bg-slate-700/70 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/80 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors shrink-0"
            >
              {theme === 'light' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
            <Link
              to={user ? (user.role === 'admin' ? '/admin' : '/feed') : '/signup'}
              className="hidden sm:inline-flex items-center justify-center rounded-full bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0"
            >
              {user ? 'Go to Dashboard' : 'Create account'}
            </Link>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={menuOpen}
              className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 dark:border-slate-700/70 bg-slate-50/80 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition-colors shrink-0"
            >
              {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav
            aria-label="Mobile navigation"
            className="md:hidden mt-2 rounded-2xl border border-slate-200/90 dark:border-slate-700/70 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl p-2 shadow-[0_14px_36px_-10px_rgba(15,23,42,0.18)] dark:shadow-[0_14px_36px_-10px_rgba(0,0,0,0.6)] flex flex-col gap-1"
          >
            {navLinks.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.label}
                  to={item.to}
                  onClick={() => setMenuOpen(false)}
                  className={`flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                    item.active
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <Icon className="h-4 w-4 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
            <Link
              to={user ? (user.role === 'admin' ? '/admin' : '/feed') : '/signup'}
              onClick={() => setMenuOpen(false)}
              className="mt-1 sm:hidden flex items-center justify-center rounded-xl bg-[#1D4ED8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1E40AF] transition-colors"
            >
              {user ? 'Go to Dashboard' : 'Create account'}
            </Link>
          </nav>
        )}
      </div>
    </header>
  );
}

interface NavItem {
  to: string;
  label: string;
  icon: typeof Briefcase;
  matchExact?: boolean;
}

const studentNav: NavItem[] = [
  { to: '/feed', label: 'Internship Feed', icon: Briefcase },
  { to: '/applications', label: 'Applications', icon: ClipboardList },
  { to: '/profile', label: 'Profile & Resume', icon: User },
  { to: '/subscribe', label: 'Subscription', icon: CreditCard },
];

const adminNav: NavItem[] = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, matchExact: true },
  { to: '/admin/jobs', label: 'Jobs & Pipeline', icon: Briefcase },
  { to: '/admin/candidates', label: 'Candidates', icon: Users },
  { to: '/admin/subscriptions', label: 'UPI Payments', icon: Wallet },
];

export function WorkspaceShell({
  breadcrumb,
  actions,
  children,
}: {
  breadcrumb: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isAdmin = user?.role === 'admin';
  const navItems = isAdmin ? adminNav : studentNav;
  const subscribed = isProfileSubscribed(user);

  const isActive = (item: NavItem) => {
    if (item.matchExact) return location.pathname === item.to;
    return location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
  };

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex h-16 items-center justify-between px-5 border-b border-slate-200 dark:border-slate-800">
          <Link
            to={isAdmin ? '/admin' : '/feed'}
            className="inline-flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
          >
            <VettedDeskIcon className="h-7 w-7 rounded-lg" />
            <span>VettedDesk</span>
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="p-3 flex flex-col gap-1" aria-label="Workspace navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-slate-200 dark:border-slate-800 p-4 flex flex-col gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
            {user?.full_name}
          </p>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {isAdmin ? 'Agency Admin' : subscribed ? 'Active Member' : 'Free Account'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            {theme === 'light' ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            {theme === 'light' ? 'Dark' : 'Light'}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8F9FB] dark:bg-[#0B0F19]">
      <aside className="hidden lg:block w-60 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-50 w-64 max-w-[82vw] h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur px-4 sm:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden rounded-lg p-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <Menu className="h-4 w-4" />
            </button>
            <p className="truncate text-sm font-medium text-slate-600 dark:text-slate-300">
              {breadcrumb}
            </p>
          </div>
          {actions && <div className="flex items-center gap-2.5 shrink-0">{actions}</div>}
        </header>

        <main className="flex-1 px-4 sm:px-8 py-8 max-w-6xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
