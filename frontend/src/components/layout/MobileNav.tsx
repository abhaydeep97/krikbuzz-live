import { BarChart3, MessageSquare, Radio, Sparkles, Trophy } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';

const MOBILE_ITEMS = [
  { key: 'live', label: 'Live', icon: Radio, path: '/match/demo' },
  { key: 'scorecard', label: 'Scorecard', icon: BarChart3, path: '/match/demo?tab=scorecard' },
  { key: 'predictions', label: 'Predict', icon: Trophy, path: '/match/demo?tab=predictions' },
  { key: 'chat', label: 'Chat', icon: MessageSquare, path: '/match/demo?tab=chat' },
  { key: 'ai', label: 'AI', icon: Sparkles, path: '/match/demo?tab=ai' },
];

export function MobileNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const activeTab = params.get('tab') || (location.pathname.startsWith('/match') ? 'live' : '');

  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-bg-secondary/95 backdrop-blur-sm lg:hidden"
    >
      <div className="mx-auto grid max-w-lg grid-cols-5">
        {MOBILE_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => navigate(item.path)}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                active ? 'text-accent-green' : 'text-text-muted'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
