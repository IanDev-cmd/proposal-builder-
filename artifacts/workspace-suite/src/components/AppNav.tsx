import { Link, useLocation } from 'wouter';
import { Home, Users, ClipboardList, Bookmark, FileText, MessageSquare, Settings } from 'lucide-react';
import { HOME_PATH, isHomeDashboardPath } from '@/lib/homeLanding';
import { isSavedQuoteReviewPath } from '@/lib/savedQuotesStore';
import { emitFreshQuoteBuilder } from '@/lib/quoteBuilderSession';
import { SyncStatusBadge } from '@/components/SyncStatusBadge';

const NAV_ITEMS = [
  { href: HOME_PATH,        label: 'Home',          icon: Home           },
  { href: '/leads',         label: 'Leads',         icon: Users          },
  { href: '/quote-builder', label: 'Quote Builder', icon: ClipboardList  },
  { href: '/saved-quotes',  label: 'Saved Quotes',  icon: Bookmark       },
  { href: '/proposal-doc',  label: 'Proposal Doc',  icon: FileText       },
  { href: '/feedback',      label: 'Feedback',      icon: MessageSquare  },
] as const;

export function AppNav() {
  const [location] = useLocation();
  if (isSavedQuoteReviewPath(location)) return null;

  return (
    <header className="sticky top-0 z-50 border-b border-white/15 bg-transparent" style={{ textShadow: '0 1px 8px rgba(0,0,0,0.45)' }}>
      <div className="relative flex h-16 items-center px-6">
        <div className="flex items-center gap-2 shrink-0">
          <span className="flex h-8 w-8 items-center justify-center bg-[#FF5A45] text-sm font-bold text-white">
            N
          </span>
          <span className="text-[15px] font-semibold text-white">Nexus</span>
        </div>

        <nav className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const isActive =
              href === HOME_PATH
                ? isHomeDashboardPath(location)
                : href === '/saved-quotes'
                  ? location.startsWith('/saved-quotes')
                  : location === href;
            return (
              <Link
                key={href}
                href={href}
                onClick={() => {
                  if (href === '/quote-builder') emitFreshQuoteBuilder();
                }}
                className={`flex items-center gap-2 whitespace-nowrap px-4 py-2 text-[13px] font-medium transition-colors ${
                  isActive
                    ? 'bg-[#FF5A45] text-white'
                    : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center">
          <SyncStatusBadge />
          <Link
            href="/settings"
            aria-label="Settings"
            title="Settings"
            data-testid="nav-settings"
            className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              location === '/settings' || location.startsWith('/settings/')
                ? 'bg-[#FF5A45] text-white'
                : 'text-white/80 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Settings className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </header>
  );
}

export default AppNav;
