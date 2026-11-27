import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileDown,
  Mail,
  Pause,
  Play,
  X,
} from 'lucide-react';
import { OutreachRecord } from '../types/affiliate';
import {
  buildPerformanceTableHtml,
  buildPerformanceTableText,
} from '../utils/analyzer';
import {
  buildSafeComposeUrl,
  buildThreeMonthOutreachTemplate,
  OutlookLaunchMode,
  ThreeMonthPublisherRow,
} from '../utils/threeMonthAnalysis';

interface OutlookBulkModalProps {
  isOpen: boolean;
  rows: ThreeMonthPublisherRow[];
  outlookMode: OutlookLaunchMode;
  onChangeOutlookMode: (mode: OutlookLaunchMode) => void;
  onSaveEmail: (uid: string, email: string) => void;
  onSaveOutreachBatch: (records: Record<string, OutreachRecord>) => void;
  onClose: () => void;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildHtmlEmailBody(
  row: ThreeMonthPublisherRow,
  plainBody: string,
  includeTable: boolean
): string {
  const textTable = buildPerformanceTableText(row.insight);
  const htmlTable = buildPerformanceTableHtml(row.insight);

  const toParas = (chunk: string) =>
    chunk
      .trim()
      .split(/\n{2,}/)
      .filter(Boolean)
      .map(
        (p) =>
          `<p style="margin:0 0 10px;line-height:1.5;font-family:Arial,sans-serif;font-size:13px;color:#0f172a;">${escapeHtml(
            p
          ).replace(/\n/g, '<br/>')}</p>`
      )
      .join('');

  if (textTable && plainBody.includes(textTable)) {
    const [before, after] = plainBody.split(textTable);
    return `${toParas(before)}${htmlTable}${toParas(after)}`;
  }

  const paras = toParas(plainBody);
  return includeTable && row.insight.history.length > 0
    ? `${paras}${htmlTable}`
    : paras;
}

function downloadEmlDraft(
  row: ThreeMonthPublisherRow,
  to: string,
  subject: string,
  plainBody: string,
  includeTable: boolean
) {
  const htmlContent = `<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;color:#0f172a;">${buildHtmlEmailBody(
    row,
    plainBody,
    includeTable
  )}</body></html>`;

  const eml = [
    'X-Unsent: 1',
    `To: ${to}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    '',
    htmlContent,
  ].join('\r\n');

  const safeFile = row.publisherName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

  const blob = new Blob([eml], { type: 'message/rfc822;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `outlook-draft-${safeFile || row.publisherId || 'publisher'}.eml`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

const STATUS_TEXT: Record<ThreeMonthPublisherRow['status'], string> = {
  growing: 'Sales Growing',
  dropped: 'Sales Dropped',
  clicks_only: 'Clicks Only (0 Sales)',
  zero: 'Zero Performance',
  steady: 'Steady Sales',
};

export const OutlookBulkModal: React.FC<OutlookBulkModalProps> = ({
  isOpen,
  rows,
  outlookMode,
  onChangeOutlookMode,
  onSaveEmail,
  onSaveOutreachBatch,
  onClose,
}) => {
  const [senderName, setSenderName] = useState('Bilal');
  const [promoCode, setPromoCode] = useState('');
  const [commissionBump, setCommissionBump] = useState('');
  const [includeTable, setIncludeTable] = useState(true);
  const [markInLogOnLaunch, setMarkInLogOnLaunch] = useState(true);
  const [expandedUid, setExpandedUid] = useState<string | null>(null);
  const [launchedUids, setLaunchedUids] = useState<Set<string>>(
    () => new Set()
  );
  const [isLaunchingAll, setIsLaunchingAll] = useState(false);
  const [launchProgress, setLaunchProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [loggedBanner, setLoggedBanner] = useState<string | null>(null);
  const [showPopupTip, setShowPopupTip] = useState(false);

  const stopRequestedRef = useRef(false);
  const skipAnchorClickSideEffectRef = useRef(false);
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});

  useEffect(() => {
    if (!isOpen) {
      stopRequestedRef.current = true;
      setIsLaunchingAll(false);
      setLaunchProgress(null);
      setLoggedBanner(null);
      setShowPopupTip(false);
    }
  }, [isOpen]);

  const preparedDrafts = useMemo(() => {
    return rows.map((row) => {
      const email = (row.email || '').trim();
      const draft = buildThreeMonthOutreachTemplate(row.insight, row.status, {
        senderName,
        promoCode,
        commissionBump,
        includePerformanceTable: includeTable,
      });
      const safe = buildSafeComposeUrl(
        outlookMode,
        email,
        draft.subject,
        draft.body,
        row.insight
      );
      return {
        row,
        email,
        hasValidEmail: email.includes('@'),
        subject: draft.subject,
        body: draft.body,
        composeUrl: safe.url,
        wasTrimmed: safe.wasTrimmed,
      };
    });
  }, [rows, outlookMode, senderName, promoCode, commissionBump, includeTable]);

  if (!isOpen) return null;

  const readyDrafts = preparedDrafts.filter((d) => d.hasValidEmail);
  const missingCount = preparedDrafts.length - readyDrafts.length;

  const recordInEmailLog = (items: typeof readyDrafts) => {
    if (items.length === 0) return;
    const todayIso = new Date().toISOString().slice(0, 10);
    const contactedAt = new Date(`${todayIso}T12:00:00`).toISOString();
    const batch: Record<string, OutreachRecord> = {};
    for (const d of items) {
      batch[d.row.uid] = {
        contactedAt,
        emailedDate: todayIso,
        status: 'sent',
        note: `3M Pulse (${STATUS_TEXT[d.row.status]})${
          promoCode.trim() ? ` · Code: ${promoCode.trim()}` : ''
        }${commissionBump.trim() ? ` · Boost: ${commissionBump.trim()}` : ''}`,
        segmentAtContact: d.row.insight.segment,
        publisherName: d.row.publisherName,
        publisherId: d.row.publisherId,
        email: d.email,
        network: d.row.network,
        region: d.row.region,
      };
    }
    onSaveOutreachBatch(batch);
    setLoggedBanner(
      `Saved ${items.length} publisher${items.length === 1 ? '' : 's'} to Email Log`
    );
    setTimeout(() => setLoggedBanner(null), 4000);
  };

  const handleLaunchAllOutlook = async () => {
    if (readyDrafts.length === 0) return;

    // For Chrome Outlook Web tabs, trigger anchor clicks synchronously inside the user-click gesture
    if (outlookMode !== 'mailto') {
      skipAnchorClickSideEffectRef.current = true;
      const openedNow: typeof readyDrafts = [];
      const newlyLaunched = new Set(launchedUids);

      for (const item of readyDrafts) {
        const anchor = linkRefs.current[item.row.uid];
        if (anchor) {
          anchor.click();
          openedNow.push(item);
          newlyLaunched.add(item.row.uid);
        }
      }
      skipAnchorClickSideEffectRef.current = false;
      setLaunchedUids(newlyLaunched);

      if (readyDrafts.length > 1) {
        setShowPopupTip(true);
      }
      if (markInLogOnLaunch && openedNow.length > 0) {
        recordInEmailLog(openedNow);
      }
      return;
    }

    // Desktop mailto: paced launch
    stopRequestedRef.current = false;
    skipAnchorClickSideEffectRef.current = true;
    setIsLaunchingAll(true);
    setLaunchProgress({ done: 0, total: readyDrafts.length });

    const openedNow: typeof readyDrafts = [];
    for (let i = 0; i < readyDrafts.length; i++) {
      if (stopRequestedRef.current) break;
      const item = readyDrafts[i];
      const anchor = linkRefs.current[item.row.uid];
      if (anchor) {
        anchor.click();
        openedNow.push(item);
        setLaunchedUids((prev) => {
          const next = new Set(prev);
          next.add(item.row.uid);
          return next;
        });
      }
      setLaunchProgress({ done: i + 1, total: readyDrafts.length });
      if (i < readyDrafts.length - 1 && !stopRequestedRef.current) {
        await new Promise((r) => setTimeout(r, 1100));
      }
    }

    skipAnchorClickSideEffectRef.current = false;
    setIsLaunchingAll(false);
    if (markInLogOnLaunch && openedNow.length > 0) {
      recordInEmailLog(openedNow);
    }
  };

  const handleStopLaunch = () => {
    stopRequestedRef.current = true;
    skipAnchorClickSideEffectRef.current = false;
    setIsLaunchingAll(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Bulk Outlook Draft Launcher ({preparedDrafts.length} selected)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Each publisher gets an automatic performance-based Subject, To
              Email, and Body with Monthly Sales Table ready to open in Outlook
              for review &amp; send.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bulk Outlook launcher"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Shared Template Options */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-700">
                Open Drafts In:
              </span>
              <select
                aria-label="Choose where to open Outlook drafts"
                value={outlookMode}
                onChange={(e) =>
                  onChangeOutlookMode(e.target.value as OutlookLaunchMode)
                }
                className="h-8 px-2.5 bg-white border border-slate-300 rounded-lg text-xs font-medium text-slate-900 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="outlook_office">
                  Outlook in Chrome — Work / 365 (outlook.office.com)
                </option>
                <option value="outlook_live">
                  Outlook in Chrome — Personal / Hotmail (outlook.live.com)
                </option>
                <option value="mailto">
                  Desktop Mail / Outlook App (mailto:)
                </option>
              </select>
            </div>
            <span className="text-[11px] text-slate-500">
              {outlookMode === 'mailto'
                ? 'Requires Outlook / Mail app installed on Windows'
                : 'Opens directly in Chrome browser tabs — no app download needed'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            <label className="space-y-1">
              <span className="text-slate-600 block font-medium">
                Your Sign-off Name
              </span>
              <input
                type="text"
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-600 block font-medium">
                Promo / Voucher Code (opt.)
              </span>
              <input
                type="text"
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value)}
                placeholder="e.g. PARTNER15"
                className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-600 block font-medium">
                Commission Boost (opt.)
              </span>
              <input
                type="text"
                value={commissionBump}
                onChange={(e) => setCommissionBump(e.target.value)}
                placeholder="e.g. +3% CPA"
                className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </label>

            <div className="flex flex-col gap-1.5 pb-0.5">
              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeTable}
                  onChange={(e) => setIncludeTable(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                />
                Include performance table
              </label>
              <label className="inline-flex items-center gap-2 text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={markInLogOnLaunch}
                  onChange={(e) => setMarkInLogOnLaunch(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                />
                Auto-add to Email Log
              </label>
            </div>
          </div>

          {showPopupTip && outlookMode !== 'mailto' && (
            <div className="flex items-center gap-2 text-blue-900 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
              <AlertCircle className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                If Chrome opened only 1 tab, click the{' '}
                <strong>Pop-ups blocked</strong> icon on the right side of
                Chrome&apos;s address bar and choose{' '}
                <strong>Always allow</strong> (then click again), or click{' '}
                <strong>Open Outlook</strong> per row below.
              </span>
            </div>
          )}

          {missingCount > 0 && (
            <div className="flex items-center gap-2 text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                <strong>{missingCount}</strong> selected publisher
                {missingCount === 1 ? ' is' : 's are'} missing an Email ID —
                type their email below to include them.
              </span>
            </div>
          )}
        </div>

        {/* Selected Publishers & Drafts List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {preparedDrafts.map((item) => {
            const isLaunched = launchedUids.has(item.row.uid);
            const isExpanded = expandedUid === item.row.uid;
            return (
              <div key={item.row.uid} className="px-6 py-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 text-[13px]">
                        {item.row.publisherName}
                      </span>
                      {item.row.publisherId && (
                        <span className="font-mono tabular-nums text-slate-500">
                          ID {item.row.publisherId}
                        </span>
                      )}
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-600">
                        {item.row.network} {item.row.region}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`font-medium ${
                          item.row.status === 'growing'
                            ? 'text-emerald-700'
                            : item.row.status === 'dropped'
                              ? 'text-red-700'
                              : item.row.status === 'clicks_only'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                        }`}
                      >
                        {STATUS_TEXT[item.row.status]}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 truncate mt-0.5">
                      Subject:{' '}
                      <span className="text-slate-700 font-medium">
                        {item.subject}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <input
                      type="email"
                      value={item.row.email || ''}
                      onChange={(e) =>
                        onSaveEmail(item.row.uid, e.target.value)
                      }
                      placeholder="Enter publisher email..."
                      aria-label={`Email ID for ${item.row.publisherName}`}
                      className={`h-8 w-52 px-2.5 rounded-lg border text-xs focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                        item.hasValidEmail
                          ? 'bg-slate-50 border-slate-200 text-slate-900'
                          : 'bg-amber-50 border-amber-300 text-slate-900'
                      }`}
                    />

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedUid(isExpanded ? null : item.row.uid)
                      }
                      className="h-8 px-2.5 text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      {isExpanded ? 'Hide Body' : 'Preview'}
                    </button>

                    <a
                      ref={(el) => {
                        linkRefs.current[item.row.uid] = el;
                      }}
                      href={item.hasValidEmail ? item.composeUrl : undefined}
                      target={outlookMode === 'mailto' ? undefined : '_blank'}
                      rel={
                        outlookMode === 'mailto'
                          ? undefined
                          : 'noopener noreferrer'
                      }
                      onClick={(e) => {
                        if (!item.hasValidEmail) {
                          e.preventDefault();
                          return;
                        }
                        if (skipAnchorClickSideEffectRef.current) return;
                        setLaunchedUids((prev) => {
                          const next = new Set(prev);
                          next.add(item.row.uid);
                          return next;
                        });
                        if (markInLogOnLaunch) {
                          recordInEmailLog([item]);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg whitespace-nowrap transition-colors ${
                        item.hasValidEmail
                          ? isLaunched
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100'
                            : 'bg-blue-700 text-white hover:bg-blue-800'
                          : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      {isLaunched ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Opened
                        </>
                      ) : (
                        <>
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open Outlook
                        </>
                      )}
                    </a>

                    <button
                      type="button"
                      disabled={!item.hasValidEmail}
                      onClick={() =>
                        downloadEmlDraft(
                          item.row,
                          item.email,
                          item.subject,
                          item.body,
                          includeTable
                        )
                      }
                      title="Download Outlook .eml draft with full rich HTML table"
                      className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      .eml
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <pre className="mt-2 p-3 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[11px] leading-relaxed text-slate-800 whitespace-pre-wrap overflow-x-auto">
                    {item.body}
                  </pre>
                )}
              </div>
            );
          })}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 flex flex-wrap items-center gap-3">
            <span className="font-mono tabular-nums">
              Ready: <strong>{readyDrafts.length}</strong> of{' '}
              {preparedDrafts.length} with email
            </span>
            {launchProgress && (
              <span className="font-mono tabular-nums text-blue-700 font-medium">
                Opening draft {launchProgress.done} of {launchProgress.total}...
              </span>
            )}
            {loggedBanner && (
              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {loggedBanner}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Close
            </button>

            {readyDrafts.length > 0 && !isLaunchingAll && (
              <button
                type="button"
                onClick={() => recordInEmailLog(readyDrafts)}
                className="h-9 px-3.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg cursor-pointer whitespace-nowrap"
              >
                Mark {readyDrafts.length} in Email Log
              </button>
            )}

            {isLaunchingAll ? (
              <button
                type="button"
                onClick={handleStopLaunch}
                className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Pause className="w-3.5 h-3.5" />
                Stop Launching
              </button>
            ) : (
              <button
                type="button"
                disabled={readyDrafts.length === 0}
                onClick={handleLaunchAllOutlook}
                className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                <Mail className="w-3.5 h-3.5" />
                Open All {readyDrafts.length} Drafts in Outlook
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
