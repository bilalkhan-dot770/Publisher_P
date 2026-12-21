import React from 'react';
import { User } from 'firebase/auth';
import { LogOut, Plus, X } from 'lucide-react';

export type ActiveTab =
  | 'overview'
  | 'revenue'
  | 'usd'
  | 'regions'
  | 'queue'
  | 'trends'
  | 'events'
  | 'bonuses'
  | 'outreach'
  | 'pulse3m'
  | 'sheets'
  | 'publisher';

interface TopBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  inspectedPublisherName?: string | null;
  onClosePublisherTab?: () => void;
  user: User | null;
  hasGoogleToken: boolean;
  isLoggingIn: boolean;
  onGoogleLogin: () => void;
  onLogout: () => void;
  onOpenAddSheet: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  inspectedPublisherName,
  onClosePublisherTab,
  user,
  hasGoogleToken,
  isLoggingIn,
  onGoogleLogin,
  onLogout,
  onOpenAddSheet,
}) => {
  const navItems: { id: ActiveTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'revenue', label: 'Revenue' },
    { id: 'usd', label: 'USD Sales' },
    { id: 'regions', label: 'Top Regions' },
    { id: 'queue', label: 'Action Queue' },
    { id: 'trends', label: 'Monthly Trends' },
    { id: 'events', label: 'Events' },
    { id: 'bonuses', label: 'Bonus Program' },
    { id: 'outreach', label: 'Email Log' },
    { id: 'pulse3m', label: '3M Pulse' },
    { id: 'sheets', label: 'Connected Sheets' },
  ];

  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 lg:gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('overview')}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
        >
          AffiliatePulse
        </button>

        {/* Zone 2: Concise single-line nav links */}
        <nav
          aria-label="Primary"
          className="hidden md:flex items-center gap-3 xl:gap-5 text-[13px] xl:text-sm font-medium overflow-x-auto"
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'border-blue-700 text-slate-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          {inspectedPublisherName && (
            <div
              className={`inline-flex items-center gap-1.5 py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'publisher'
                  ? 'border-blue-700 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectTab('publisher')}
                className="max-w-[160px] truncate cursor-pointer"
                title={inspectedPublisherName}
              >
                {inspectedPublisherName}
              </button>
              {onClosePublisherTab && (
                <button
                  type="button"
                  onClick={onClosePublisherTab}
                  aria-label="Close publisher report tab"
                  className="p-0.5 text-slate-400 hover:text-slate-800 rounded cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </nav>

        {/* Zone 3: Primary Action / Google Auth */}
        <div className="flex items-center gap-3 shrink-0">
          {!hasGoogleToken ? (
            <button
              type="button"
              onClick={onGoogleLogin}
              disabled={isLoggingIn}
              className="gsi-material-button"
            >
              <div className="gsi-material-button-state" />
              <div className="gsi-material-button-content-wrapper">
                <div className="gsi-material-button-icon">
                  <svg
                    version="1.1"
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 48 48"
                    style={{ display: 'block' }}
                  >
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                </div>
                <span className="gsi-material-button-contents">
                  {isLoggingIn ? 'Connecting...' : 'Sign in with Google'}
                </span>
              </div>
            </button>
          ) : (
            <div className="flex items-center gap-3">
              <span className="hidden lg:inline text-xs text-slate-500 max-w-[180px] truncate">
                {user?.email || 'Google Connected'}
              </span>
              <button
                type="button"
                onClick={onLogout}
                title="Sign out"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenAddSheet}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Link Google Sheet
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Nav */}
      <div className="md:hidden border-t border-slate-100 px-4 py-2 flex items-center gap-2 overflow-x-auto">
        {navItems.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          );
        })}
        {inspectedPublisherName && (
          <button
            type="button"
            onClick={() => onSelectTab('publisher')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 max-w-[160px] truncate ${
              activeTab === 'publisher'
                ? 'bg-blue-50 text-blue-700'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {inspectedPublisherName}
          </button>
        )}
      </div>
    </header>
  );
};
