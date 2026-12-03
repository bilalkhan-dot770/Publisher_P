import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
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
  const [backupNotice, setBackupNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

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
              Connected Affiliate Sheets &amp; CSV Imports
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Manage all your network and region spreadsheets. Transfer all
              synced sheets &amp; email logs between domains (e.g. AI Studio to
              Cloudflare) with Backup Export / Import.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onExportBackup && (
              <button
                type="button"
                onClick={() => {
                  onExportBackup();
                  setBackupNotice({
                    type: 'ok',
                    text: `Exported backup JSON with ${sheets.length} sheet(s). Open your Cloudflare site and click "Import Backup (.json)" to restore everything instantly.`,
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
                    {sheet.url && (
                      <a
                        href={sheet.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-blue-700 hover:underline"
                      >
                        Open Sheet
                        <ExternalLink className="w-3 h-3" />
                      </a>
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
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700">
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
