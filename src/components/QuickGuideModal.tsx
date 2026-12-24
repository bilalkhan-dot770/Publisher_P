import React from 'react';
import { BookOpen, X } from 'lucide-react';

interface QuickGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const GUIDE_TERMS: Array<{ term: string; meaning: string }> = [
  {
    term: 'Partner / Publisher',
    meaning:
      'A website, deal page, coupon site, or creator that shares your store link and earns a fee when customers buy.',
  },
  {
    term: 'Sales (Revenue)',
    meaning:
      'Total money shoppers spent on your store after clicking a partner link. Converted to US dollars ($) when comparing across countries.',
  },
  {
    term: 'Partner Payout (Commission)',
    meaning:
      'The fee you pay to the partner for bringing those sales.',
  },
  {
    term: 'Clicks & Orders',
    meaning:
      'Clicks = how many times shoppers clicked a partner link. Orders = how many completed purchases happened.',
  },
  {
    term: 'Buy Rate (CR %)',
    meaning:
      'Out of every 100 clicks, how many turned into a real order. Higher is better (for example, 2% means 2 orders per 100 clicks).',
  },
  {
    term: 'vs Last Month (MoM %)',
    meaning:
      'Whether sales went up (+) or down (-) compared to the month right before.',
  },
  {
    term: 'Avg Order (AOV)',
    meaning:
      'The average amount a customer spent per order (Total Sales divided by Orders).',
  },
  {
    term: 'Sales per Click (EPC)',
    meaning:
      'How much money in sales each single click brought in on average.',
  },
  {
    term: 'Return (ROAS)',
    meaning:
      'How many dollars of sales you earned for every $1 paid to partners (for example, 10x means $10 in sales for $1 paid).',
  },
  {
    term: 'Dropped / Zero',
    meaning:
      'Partners who used to bring sales before, but fell sharply or made $0 in the latest month.',
  },
  {
    term: 'High Clicks · No Sales',
    meaning:
      'Partners sending lots of visitors who are not buying — usually means a broken link, expired coupon, or wrong offer.',
  },
  {
    term: 'Bonus Window (Cohort)',
    meaning:
      'The group of newly joined partners being checked to see if they hit their starter sales target.',
  },
];

const QUICK_STEPS: Array<{ step: string; title: string; detail: string }> = [
  {
    step: '01',
    title: 'Connect your sheets',
    detail:
      'Click "Link Google Sheet" (top right) or go to More → My Sheets to connect your trackers or upload CSV files.',
  },
  {
    step: '02',
    title: 'Check what changed',
    detail:
      'Use Home for the big picture, Sales → Monthly Revenue to see what went up or down, and Partners → Need Attention to spot partners who dropped or are growing.',
  },
  {
    step: '03',
    title: 'Take action & download reports',
    detail:
      'Click Email on any partner to send a ready-made message, or use Export (.xlsx) to download a clean Excel file for your team.',
  },
];

export const QuickGuideModal: React.FC<QuickGuideModalProps> = ({
  isOpen,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-guide-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-4 h-4 text-blue-700 shrink-0" />
            <div>
              <h2
                id="quick-guide-title"
                className="text-base font-semibold text-slate-900"
              >
                Simple Guide — How to Read This App
              </h2>
              <p className="text-xs text-slate-500">
                Plain-English walkthrough and word meanings (no marketing jargon needed)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-6 text-xs">
          {/* 3 Simple Steps */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              How it works in 3 simple steps
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {QUICK_STEPS.map((item) => (
                <div
                  key={item.step}
                  className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1"
                >
                  <div className="text-[11px] font-mono font-semibold text-blue-700 tabular-nums">
                    {item.step}
                  </div>
                  <div className="text-xs font-semibold text-slate-900">
                    {item.title}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {item.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Where to go */}
          <div className="space-y-2.5 pt-2 border-t border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Where to find everything
            </h3>
            <div className="divide-y divide-slate-100 text-xs">
              <div className="py-2 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
                <span className="font-semibold text-slate-900 w-28 shrink-0">
                  Home
                </span>
                <span className="text-slate-600">
                  Big-picture totals, monthly chart, and quick buttons to jump straight to partners who need attention.
                </span>
              </div>
              <div className="py-2 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
                <span className="font-semibold text-slate-900 w-28 shrink-0">
                  Sales
                </span>
                <span className="text-slate-600">
                  See monthly revenue up/down, all countries in USD, top countries, and month-by-month growth.
                </span>
              </div>
              <div className="py-2 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
                <span className="font-semibold text-slate-900 w-28 shrink-0">
                  Partners
                </span>
                <span className="text-slate-600">
                  Find who stopped selling, who is rising fast, who sends clicks with zero sales, who is consistent long-term, and who earned a new-partner bonus.
                </span>
              </div>
              <div className="py-2 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
                <span className="font-semibold text-slate-900 w-28 shrink-0">
                  Events
                </span>
                <span className="text-slate-600">
                  Compare big shopping days (like Black Friday, Christmas, Mother&apos;s Day) across countries and years.
                </span>
              </div>
              <div className="py-2 flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3">
                <span className="font-semibold text-slate-900 w-28 shrink-0">
                  More
                </span>
                <span className="text-slate-600">
                  Check your Email History, manage My Sheets, or reopen this Simple Guide anytime.
                </span>
              </div>
            </div>
          </div>

          {/* Plain-English Glossary */}
          <div className="space-y-2.5 pt-2 border-t border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              What the numbers &amp; words mean
            </h3>
            <div className="divide-y divide-slate-100">
              {GUIDE_TERMS.map((item) => (
                <div
                  key={item.term}
                  className="py-2 flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-4"
                >
                  <span className="font-semibold text-slate-900 sm:w-44 shrink-0">
                    {item.term}
                  </span>
                  <span className="text-slate-600 leading-relaxed">
                    {item.meaning}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          <span className="text-[11px] text-slate-500">
            Tip: Hover over column names in tables for quick explanations.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
