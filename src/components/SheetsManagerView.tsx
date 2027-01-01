import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { LinkedSheet } from '../types/affiliate';
import { formatCurrency, formatInt } from '../utils/analyzer';

interface SheetsManagerViewProps {
  sheets: LinkedSheet[];
  onSyncSheet: (sheetId: string) => void;
  onRemoveSheet: (sheetId: string) => void;
  onUpdateSheetMeta: (
    sheetId: string,
    updates: { network?: string; region?: string; currency?: string; name?: string }
  ) => void;
  onOpenAddSheet: () => void;
  onExportBackup?: () => void;
  onImportBackupFile?: (file: File) => Promise<string>;
}

const getSheetUrl = (s: LinkedSheet): string | null => {
  if (s.url && s.url.trim()) return s.url.trim();
  if (s.sourceType === 'google_sheet' && s.spreadsheetId) {
    return `https://docs.google.com/spreadsheets/d/${s.spreadsheetId}`;
  }
  return null;
};

const copyTextToClipboard = async (text: string): Promise<void> => {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fallback for iframe environments where Clipboard API is blocked
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.top = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(textarea);
  if (!ok) {
    throw new Error('Clipboard copy was blocked by the browser.');
  }
};

export const SheetsManagerView: React.FC<SheetsManagerViewProps> = ({
  sheets,
  onSyncSheet,
  onRemoveSheet,
  onUpdateSheetMeta,
  onOpenAddSheet,
  onExportBackup,
  onImportBackupFile,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [copiedSheetId, setCopiedSheetId] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const copyAllTimerRef = useRef<number | null>(null);
  const copyOneTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyAllTimerRef.current) window.clearTimeout(copyAllTimerRef.current);
      if (copyOneTimerRef.current) window.clearTimeout(copyOneTimerRef.current);
    };
  }, []);

  const sheetUrls = sheets
    .map(getSheetUrl)
    .filter((u): u is string => Boolean(u));

  const handleCopyAllLinks = async () => {
    if (sheetUrls.length === 0) return;
    try {
      await copyTextToClipboard(sheetUrls.join('\n'));
      setCopiedAll(true);
      if (copyAllTimerRef.current) window.clearTimeout(copyAllTimerRef.current);
      copyAllTimerRef.current = window.setTimeout(() => setCopiedAll(false), 2500);
      setBackupNotice({
        type: 'ok',
        text: `Copied ${sheetUrls.length} Google Sheet link(s) to clipboard — paste them anywhere or one per line into "Link New Google Sheet".`,
      });
    } catch (err) {
      setBackupNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to copy links.',
      });
    }
  };

  const handleCopySingleLink = async (sheetId: string, url: string) => {
    try {
      await copyTextToClipboard(url);
      setCopiedSheetId(sheetId);
      if (copyOneTimerRef.current) window.clearTimeout(copyOneTimerRef.current);
      copyOneTimerRef.current = window.setTimeout(
        () => setCopiedSheetId((cur) => (cur === sheetId ? null : cur)),
        2000
      );
    } catch (err) {
      setBackupNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to copy link.',
      });
    }
  };

  const handleBackupUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onImportBackupFile) return;
    try {
      const msg = await onImportBackupFile(file);
      setBackupNotice({ type: 'ok', text: msg });
    } catch (err) {
      setBackupNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to import backup.',
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              My Spreadsheets &amp; CSV Files
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Add, update, or remove your connected Google Sheets and CSV files.
              Use Backup Export / Import to move your saved sheets and email
              history to another computer.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyAllLinks}
              disabled={sheetUrls.length === 0}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
                copiedAll
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {copiedAll ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copied {sheetUrls.length} Links
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy All Links{sheetUrls.length > 0 ? ` (${sheetUrls.length})` : ''}
                </>
              )}
            </button>
            {onExportBackup && (
              <button
                type="button"
                onClick={() => {
                  onExportBackup();
                  setBackupNotice({
                    type: 'ok',
                    text: `Saved backup file with ${sheets.length} sheet(s). On another computer, click "Import Backup (.json)" to bring everything back.`,
                  });
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export Backup (.json)
              </button>
            )}
            {onImportBackupFile && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleBackupUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import Backup (.json)
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onOpenAddSheet}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Link New Google Sheet
            </button>
          </div>
        </div>
        {backupNotice && (
          <div
            className={`p-2.5 rounded-lg border text-xs ${
              backupNotice.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {backupNotice.text}
          </div>
        )}
      </div>

      <div className="space-y-3">
        {sheets.length === 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">
              No Google Sheets or CSV files connected yet
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Only the sheets you link yourself will appear here. Click &ldquo;Link New Google Sheet&rdquo; above to add your trackers.
            </p>
          </div>
        )}
        {sheets.map((sheet) => {
          const isExpanded = expandedId === sheet.id;
          const sheetUrl = getSheetUrl(sheet);
          const isCopied = copiedSheetId === sheet.id;
          const totalRev = sheet.summaryRows.reduce(
            (a, r) => a + r.totalRevenue,
            0
          );

          return (
            <div
              key={sheet.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 truncate">
                      {sheet.name}
                    </h3>
                    <span className="text-xs text-slate-500">
                      · {sheet.network} · {sheet.region} · {sheet.currency}
                    </span>
                    {sheetUrl && (
                      <span className="inline-flex items-center gap-2">
                        <a
                          href={sheetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline"
                        >
                          Open Sheet
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopySingleLink(sheet.id, sheetUrl)}
                          title="Copy this Google Sheet link"
                          className={`inline-flex items-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                            isCopied
                              ? 'text-emerald-700'
                              : 'text-slate-500 hover:text-slate-800'
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3 h-3" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              Copy
                            </>
                          )}
                        </button>
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 text-xs text-slate-500 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="font-mono tabular-nums">
                      {sheet.summaryRows.length} month(s)
                    </span>
                    <span className="font-mono tabular-nums">
                      {formatInt(sheet.publisherRows.length)} publisher row(s)
                    </span>
                    <span className="font-mono tabular-nums text-slate-700 font-medium">
                      {formatCurrency(totalRev, sheet.currency)} total revenue
                    </span>
                    <span>
                      {sheet.lastSyncedAt
                        ? `Last synced ${new Date(
                            sheet.lastSyncedAt
                          ).toLocaleString()}`
                        : 'Not synced yet'}
                    </span>
                  </div>

                  {sheet.syncStatus === 'error' && sheet.syncError && (
                    <div className="mt-2 p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                      {sheet.syncError}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {sheet.sourceType === 'google_sheet' && (
                    <button
                      type="button"
                      onClick={() => onSyncSheet(sheet.id)}
                      disabled={sheet.syncStatus === 'syncing'}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          sheet.syncStatus === 'syncing' ? 'animate-spin' : ''
                        }`}
                      />
                      {sheet.syncStatus === 'syncing' ? 'Syncing...' : 'Sync'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedId(isExpanded ? null : sheet.id)
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                  >
                    {isExpanded ? 'Hide Tabs' : `Tabs (${sheet.tabs.length})`}
                    {isExpanded ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {confirmRemoveId === sheet.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          onRemoveSheet(sheet.id);
                          setConfirmRemoveId(null);
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRemoveId(null)}
                        className="px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveId(sheet.id)}
                      title="Remove sheet from dashboard"
                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {isExpanded && (
                <div className="border-t border-slate-200 bg-slate-50 p-4 sm:p-5 space-y-4">
                  {/* Inline metadata edit */}
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="text-slate-600 block">Sheet Label</span>
                      <input
                        type="text"
                        value={sheet.name}
                        onChange={(e) =>
                          onUpdateSheetMeta(sheet.id, { name: e.target.value })
                        }
                        className="w-full h-8 px-2.5 bg-white border border-slate-200 rounded-md"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-600 block">Network</span>
                      <input
                        type="text"
                        value={sheet.network}
                        onChange={(e) =>
                          onUpdateSheetMeta(sheet.id, {
                            network: e.target.value,
                          })
                        }
                        className="w-full h-8 px-2.5 bg-white border border-slate-200 rounded-md"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-600 block">Region</span>
                      <input
                        type="text"
                        value={sheet.region}
                        onChange={(e) =>
                          onUpdateSheetMeta(sheet.id, {
                            region: e.target.value,
                          })
                        }
                        className="w-full h-8 px-2.5 bg-white border border-slate-200 rounded-md"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-600 block">Currency</span>
                      <input
                        type="text"
                        value={sheet.currency}
                        onChange={(e) =>
                          onUpdateSheetMeta(sheet.id, {
                            currency: e.target.value,
                          })
                        }
                        className="w-full h-8 px-2.5 bg-white border border-slate-200 rounded-md"
                      />
                    </label>
                  </div>

                  {/* Loaded months summary */}
                  {sheet.summaryRows.length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-lg p-3 text-xs">
                      <div className="font-semibold text-slate-700 mb-1.5">
                        Loaded Months ({sheet.summaryRows.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {sheet.summaryRows.map((m) => (
                          <span
                            key={m.monthKey}
                            className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono tabular-nums text-[11px]"
                            title={`${m.monthLabel}: ${formatCurrency(m.totalRevenue, sheet.currency)}`}
                          >
                            {m.monthLabel.replace(/^(\w{3})\w+\s+(\d{4})$/, '$1 $2')}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Detected tabs inspection table */}
                  <div>
                    <h4 className="text-xs font-semibold text-slate-700 mb-2">
                      Detected Tabs &amp; Parsed Rows
                    </h4>
                    {sheet.tabs.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Sync this sheet to inspect its tabs.
                      </p>
                    ) : (
                      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                              <th className="py-2 px-3">Tab Name</th>
                              <th className="py-2 px-3">Detected Type</th>
                              <th className="py-2 px-3">Month Mapped</th>
                              <th className="py-2 px-3 text-right">
                                Sheet Rows
                              </th>
                              <th className="py-2 px-3 text-right">
                                Rows Parsed
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {sheet.tabs.map((tab, i) => (
                              <tr key={`${tab.title}-${i}`}>
                                <td className="py-2 px-3">
                                  <div className="font-medium text-slate-900">
                                    {tab.title}
                                  </div>
                                  {tab.columnMapping && (
                                    <div className="text-[11px] text-slate-500 mt-0.5">
                                      {[
                                        tab.columnMapping.publisher
                                          ? `Pub: ${tab.columnMapping.publisher}`
                                          : '',
                                        tab.columnMapping.revenue
                                          ? `Sales: ${tab.columnMapping.revenue}`
                                          : '',
                                        tab.columnMapping.commission
                                          ? `Comm: ${tab.columnMapping.commission}`
                                          : '',
                                        tab.columnMapping.transactions
                                          ? `Orders: ${tab.columnMapping.transactions}`
                                          : '',
                                        tab.columnMapping.clicks
                                          ? `Clicks: ${tab.columnMapping.clicks}`
                                          : '',
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-slate-600">
                                  {tab.detectedType === 'summary'
                                    ? 'Monthly Summary'
                                    : tab.detectedType === 'monthly_publishers'
                                      ? 'Monthly Publisher List'
                                      : tab.detectedType === 'master_publishers'
                                        ? 'Multi-Month Publisher Table'
                                        : tab.detectedType ===
                                            'publisher_directory'
                                          ? 'Publisher Directory'
                                          : 'Analysis / Helper (Ignored)'}
                                </td>
                                <td className="py-2 px-3 text-slate-600">
                                  {tab.monthLabel || '—'}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">
                                  {formatInt(tab.rowCount)}
                                </td>
                                <td
                                  className={`py-2 px-3 text-right font-mono tabular-nums ${
                                    tab.monthLabel && tab.parsedRows === 0
                                      ? 'text-amber-700 font-semibold'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {formatInt(tab.parsedRows)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
