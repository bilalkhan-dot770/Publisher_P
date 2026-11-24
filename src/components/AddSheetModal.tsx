import React, { useState } from 'react';
import { FileUp, Link2, X } from 'lucide-react';
import {
  extractSpreadsheetId,
  inferMetaFromTitle,
  parseCsvText,
  parseMonthInfo,
  parsePublisherTabRows,
  parseSummaryRows,
  synthesizeSummaryFromPublishers,
} from '../services/sheetsApi';
import {
  CURRENT_PARSER_VERSION,
  LinkedSheet,
  MonthlySummaryRow,
  PublisherMonthlyRow,
  TabInspection,
} from '../types/affiliate';

interface AddSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  hasGoogleToken: boolean;
  onGoogleLogin: () => Promise<boolean>;
  onAddGoogleSheets: (sheets: LinkedSheet[]) => Promise<void>;
  onAddCsvSheet: (sheet: LinkedSheet) => void;
}

const NETWORK_PRESETS = [
  'Auto-detect',
  'Impact',
  'CJ Affiliate',
  'AWIN',
  'Rakuten',
  'ShareASale',
  'PartnerStack',
  'TradeDoubler',
  'Webgains',
  'Other',
];

const REGION_PRESETS = [
  'Auto-detect',
  'US',
  'PL',
  'RO',
  'UK',
  'DE',
  'IT',
  'FR',
  'EU',
  'CA',
  'AU',
  'APAC',
  'Global',
];

const CURRENCIES = ['Auto', '$', '€', 'PLN', '£', 'A$', 'C$'];

export const AddSheetModal: React.FC<AddSheetModalProps> = ({
  isOpen,
  onClose,
  hasGoogleToken,
  onGoogleLogin,
  onAddGoogleSheets,
  onAddCsvSheet,
}) => {
  const [mode, setMode] = useState<'google' | 'csv'>('google');
  const [urlsText, setUrlsText] = useState('');
  const [sheetName, setSheetName] = useState('');
  const [network, setNetwork] = useState('Auto-detect');
  const [customNetwork, setCustomNetwork] = useState('');
  const [region, setRegion] = useState('Auto-detect');
  const [customRegion, setCustomRegion] = useState('');
  const [currency, setCurrency] = useState('Auto');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // CSV state
  const [csvFiles, setCsvFiles] = useState<File[]>([]);

  if (!isOpen) return null;

  const resolvedNetwork =
    network === 'Other' ? customNetwork.trim() || 'Custom' : network;
  const resolvedRegion =
    region === 'Custom' ? customRegion.trim() || 'Global' : region;

  const handleSubmitGoogle = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const lines = urlsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      setError('Paste at least one Google Sheets URL or Spreadsheet ID.');
      return;
    }

    const parsedIds: Array<{ url: string; id: string }> = [];
    for (const line of lines) {
      const id = extractSpreadsheetId(line);
      if (!id) {
        setError(`Could not find a valid Google Spreadsheet ID in: "${line}"`);
        return;
      }
      parsedIds.push({ url: line, id });
    }

    setIsSubmitting(true);
    try {
      let tokenReady = hasGoogleToken;
      if (!tokenReady) {
        tokenReady = await onGoogleLogin();
        if (!tokenReady) {
          setError(
            'Google sign-in is required to read your spreadsheets. Please sign in and try again.'
          );
          setIsSubmitting(false);
          return;
        }
      }

      const newSheets: LinkedSheet[] = parsedIds.map((item, idx) => ({
        id: `gs-${item.id}-${Date.now()}-${idx}`,
        sourceType: 'google_sheet',
        spreadsheetId: item.id,
        url: item.url.startsWith('http')
          ? item.url
          : `https://docs.google.com/spreadsheets/d/${item.id}`,
        name:
          parsedIds.length === 1 && sheetName.trim()
            ? sheetName.trim()
            : 'Untitled Sheet',
        network: resolvedNetwork,
        region: resolvedRegion,
        currency,
        addedAt: new Date().toISOString(),
        syncStatus: 'idle',
        parserVersion: CURRENT_PARSER_VERSION,
        summaryRows: [],
        publisherRows: [],
        tabs: [],
      }));

      await onAddGoogleSheets(newSheets);
      setUrlsText('');
      setSheetName('');
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to link Google Sheets.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (csvFiles.length === 0) {
      setError('Select one or more CSV/TSV files to import.');
      return;
    }

    setIsSubmitting(true);
    try {
      const sheetId = `csv-${Date.now()}`;
      let summaryRows: MonthlySummaryRow[] = [];
      let publisherRows: PublisherMonthlyRow[] = [];
      const tabs: TabInspection[] = [];

      for (const file of csvFiles) {
        const text = await file.text();
        const grid = parseCsvText(text);
        const tabTitle = file.name.replace(/\.(csv|tsv|txt)$/i, '');

        const parsedSummary = parseSummaryRows(grid);
        if (parsedSummary.rows.length > 0) {
          summaryRows = [...summaryRows, ...parsedSummary.rows];
          tabs.push({
            title: tabTitle,
            rowCount: grid.length,
            detectedType: 'summary',
            headers: grid[0] || [],
            parsedRows: parsedSummary.rows.length,
            columnMapping: parsedSummary.columnMapping,
          });
          continue;
        }

        const fallbackMonth = parseMonthInfo(tabTitle) || undefined;
        const parsedPubs = parsePublisherTabRows(
          grid,
          sheetId,
          tabTitle,
          fallbackMonth
        );
        if (parsedPubs.rows.length > 0) {
          publisherRows = [...publisherRows, ...parsedPubs.rows];
        }
        tabs.push({
          title: tabTitle,
          rowCount: grid.length,
          detectedType: parsedPubs.detectedType,
          monthLabel: fallbackMonth?.monthLabel,
          headers: parsedPubs.headers,
          parsedRows: parsedPubs.rows.length,
          columnMapping: parsedPubs.columnMapping,
        });
      }

      if (summaryRows.length === 0 && publisherRows.length > 0) {
        summaryRows = synthesizeSummaryFromPublishers(publisherRows);
      }

      if (summaryRows.length === 0 && publisherRows.length === 0) {
        setError(
          'Could not detect Summary or Publisher columns in the uploaded CSV file(s).'
        );
        setIsSubmitting(false);
        return;
      }

      const rawBaseName =
        sheetName.trim() ||
        (csvFiles.length === 1
          ? csvFiles[0].name.replace(/\.(csv|tsv|txt)$/i, '')
          : '');
      const inferred = inferMetaFromTitle(rawBaseName);

      const resolvedCsvNet =
        resolvedNetwork === 'Auto-detect'
          ? inferred.network || 'Custom'
          : resolvedNetwork;
      const resolvedCsvReg =
        resolvedRegion === 'Auto-detect'
          ? inferred.region || 'Global'
          : resolvedRegion;
      const resolvedCsvCur =
        currency === 'Auto' ? inferred.currency || '$' : currency;

      const finalName =
        rawBaseName || `${resolvedCsvNet} ${resolvedCsvReg} (${csvFiles.length} files)`;

      const newSheet: LinkedSheet = {
        id: sheetId,
        sourceType: 'csv_import',
        name: finalName,
        network: resolvedCsvNet,
        region: resolvedCsvReg,
        currency: resolvedCsvCur,
        addedAt: new Date().toISOString(),
        lastSyncedAt: new Date().toISOString(),
        syncStatus: 'synced',
        parserVersion: CURRENT_PARSER_VERSION,
        needsResync: false,
        summaryRows,
        publisherRows,
        tabs,
      };

      onAddCsvSheet(newSheet);
      setCsvFiles([]);
      setSheetName('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse CSV.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-sheet-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2
              id="add-sheet-title"
              className="text-base font-semibold text-slate-900"
            >
              Link Google Sheet or Import CSV
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Connect as many affiliate network &amp; region sheets as you need
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-4">
          <div className="inline-flex p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('google');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'google'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Link2 className="w-3.5 h-3.5" />
              Google Sheets Link(s)
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('csv');
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                mode === 'csv'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileUp className="w-3.5 h-3.5" />
              Upload CSV / TSV
            </button>
          </div>
        </div>

        <form
          onSubmit={mode === 'google' ? handleSubmitGoogle : handleSubmitCsv}
          className="p-5 space-y-4"
        >
          {/* Network, Region, Currency row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Affiliate Network
              </label>
              <select
                value={network}
                onChange={(e) => setNetwork(e.target.value)}
                className="w-full h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {NETWORK_PRESETS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              {network === 'Other' && (
                <input
                  type="text"
                  value={customNetwork}
                  onChange={(e) => setCustomNetwork(e.target.value)}
                  placeholder="Network name"
                  className="mt-1.5 w-full h-8 px-2.5 text-xs border border-slate-200 rounded-lg"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Region
              </label>
              <select
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="w-full h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {REGION_PRESETS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
                <option value="Custom">Custom...</option>
              </select>
              {region === 'Custom' && (
                <input
                  type="text"
                  value={customRegion}
                  onChange={(e) => setCustomRegion(e.target.value)}
                  placeholder="e.g. DACH, MENA"
                  className="mt-1.5 w-full h-8 px-2.5 text-xs border border-slate-200 rounded-lg"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Currency
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {mode === 'google' ? (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Google Sheets URL(s) — paste one or multiple links (one per
                  line)
                </label>
                <textarea
                  rows={4}
                  value={urlsText}
                  onChange={(e) => setUrlsText(e.target.value)}
                  placeholder={
                    'https://docs.google.com/spreadsheets/d/1AbC.../edit\nhttps://docs.google.com/spreadsheets/d/1XyZ.../edit'
                  }
                  className="w-full p-2.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  The app automatically reads the spreadsheet title, Summary
                  tab, and all monthly tabs (e.g. March 2026 – Oct 2026).
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Display Label (optional — auto-detected from sheet title if
                  blank)
                </label>
                <input
                  type="text"
                  value={sheetName}
                  onChange={(e) => setSheetName(e.target.value)}
                  placeholder="e.g. AWIN UK Advertiser 11684"
                  className="w-full h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Select CSV / TSV Export File(s)
                </label>
                <input
                  type="file"
                  accept=".csv,.tsv,.txt"
                  multiple
                  onChange={(e) =>
                    setCsvFiles(Array.from(e.target.files || []))
                  }
                  className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 file:text-slate-800 hover:file:bg-slate-200 cursor-pointer"
                />
                <p className="text-[11px] text-slate-500 mt-1.5">
                  Tip: You can select multiple monthly CSVs at once (e.g.
                  &ldquo;March 2026.csv&rdquo;, &ldquo;April 2026.csv&rdquo;) to
                  build a multi-month publisher tracker.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tracker Name (optional)
                </label>
                <input
                  type="text"
                  value={sheetName}
                  onChange={(e) => setSheetName(e.target.value)}
                  placeholder="e.g. CJ Germany Q3-Q4"
                  className="w-full h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                />
              </div>
            </>
          )}

          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {error}
            </div>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              {isSubmitting
                ? 'Importing & Syncing...'
                : mode === 'google'
                  ? hasGoogleToken
                    ? 'Link & Sync Sheet(s)'
                    : 'Sign in with Google & Sync'
                  : 'Import CSV Tracker'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
