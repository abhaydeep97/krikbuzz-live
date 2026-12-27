import { useState, useRef, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, LogOut, Moon, ShieldCheck, Sun, User as UserIcon } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useTheme } from '../../hooks/useTheme';
import { useMatchStore } from '../../store/matchStore';
import { getInitials } from '../../utils/cricket';
import { ConnectionBadge } from '../common/ConnectionBadge';

const NAV_LINKS = [
  { to: '/', label: 'Home', match: (p: string) => p === '/' },
  { to: '/match/demo', label: 'Live Matches', match: (p: string, t: string) => p.startsWith('/match') && (!t || t === 'live') },
  { to: '/match/demo?tab=scorecard', label: 'Scorecard', match: (p: string, t: string) => p.startsWith('/match') && t === 'scorecard' },
  { to: '/match/demo?tab=predictions', label: 'Predictions', match: (p: string, t: string) => p.startsWith('/match') && t === 'predictions' },
  { to: '/match/demo?tab=leaderboard', label: 'Leaderboard', match: (p: string, t: string) => p.startsWith('/match') && t === 'leaderboard' },
];

export function Header() {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const connectionState = useMatchStore((s) => s.connectionState);
  const navigate = useNavigate();
  const location = useLocation();
  const activeTab = new URLSearchParams(location.search).get('tab') || '';
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleLogout = () => {
    setMenuOpen(false);
    logout();
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-bg-secondary/85 backdrop-blur-md">
      <div className="kb-accent-bar opacity-80" />
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
        {/* Brand */}
        <Link to="/" className="group flex shrink-0 items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-accent-green/40 bg-gradient-to-br from-emerald-500/20 via-bg-card to-sky-500/20 shadow-[0_0_20px_-6px_rgba(34,197,94,0.5)] transition-transform group-hover:scale-105">
            <img src="/icon.svg" alt="" className="h-6 w-6" />
          </span>
          <div className="leading-tight">
            <div className="font-display text-base font-extrabold tracking-tight text-text-primary sm:text-lg">
              Krikbuzz <span className="kb-gradient-text">Live</span>
            </div>
            <div className="hidden text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted sm:block">
              Every Ball. Every Moment.
            </div>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-1 rounded-full border border-border bg-bg-card/80 p-1 lg:flex"
        >
          {NAV_LINKS.map((item) => {
            const active = item.match(location.pathname, activeTab);
            return (
              <Link
                key={item.label}
                to={item.to}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                  active
                    ? 'bg-accent-green/15 text-accent-green shadow-[inset_0_0_0_1px_rgba(34,197,94,0.35)]'
                    : 'text-text-muted hover:bg-bg-elevated hover:text-text-primary'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
          {isAdmin && (
            <Link
              to="/admin"
              className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                location.pathname === '/admin'
                  ? 'bg-accent-blue/20 text-accent-blue shadow-[inset_0_0_0_1px_rgba(56,189,248,0.4)]'
                  : 'text-accent-blue hover:bg-bg-elevated'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Admin
            </Link>
          )}
        </nav>

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          {location.pathname.startsWith('/match') && <ConnectionBadge state={connectionState} />}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-border bg-bg-card text-text-muted transition-all hover:border-border/90 hover:text-text-primary"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {isAuthenticated && user ? (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                className="flex items-center gap-2 rounded-xl border border-border bg-bg-card px-2.5 py-1.5 text-sm font-medium text-text-primary transition-all hover:border-accent-green/40 hover:bg-bg-elevated"
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-sky-400 text-[11px] font-extrabold text-slate-950">
                  {getInitials(user.name)}
                </span>
                <span className="hidden max-w-[110px] truncate text-xs font-semibold sm:inline">
                  {user.name}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  className="kb-card absolute right-0 mt-2 w-60 p-1.5 shadow-2xl"
                >
                  <div className="border-b border-border px-3 py-2.5">
                    <p className="truncate text-sm font-bold text-text-primary">{user.name}</p>
                    <p className="truncate text-xs text-text-muted">{user.email}</p>
                    <span className="mt-1.5 inline-block rounded-full border border-accent-blue/30 bg-accent-blue/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-accent-blue">
                      {user.role}
                    </span>
                  </div>
                  {isAdmin && (
                    <Link
                      to="/admin"
                      role="menuitem"
                      onClick={() => setMenuOpen(false)}
                      className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-text-primary hover:bg-bg-elevated"
                    >
                      <ShieldCheck className="h-4 w-4 text-accent-blue" />
                      Admin Console
                    </Link>
                  )}
                  <Link
                    to="/match/demo"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="mt-0.5 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-text-primary hover:bg-bg-elevated"
                  >
                    <UserIcon className="h-4 w-4 text-text-muted" />
                    Match Centre
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="mt-0.5 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-accent-red hover:bg-accent-red/10"
                  >
                    <LogOut className="h-4 w-4" />
                    Logout
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to="/login"
                className="rounded-xl border border-border bg-bg-card px-3.5 py-1.5 text-xs font-semibold text-text-primary transition-colors hover:bg-bg-elevated"
              >
                Log in
              </Link>
              <Link
                to="/signup"
                className="kb-btn-primary hidden rounded-xl px-3.5 py-1.5 text-xs font-bold sm:inline-flex"
              >
                Sign up
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
