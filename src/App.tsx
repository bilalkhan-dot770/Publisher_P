import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { RefreshCw } from 'lucide-react';
import { ActionQueueView } from './components/ActionQueueView';
import { AddSheetModal } from './components/AddSheetModal';
import { FilterToolbar, RevenueTierFilter } from './components/FilterToolbar';
import { MonthlyTrendsView } from './components/MonthlyTrendsView';
import { OutreachDrawer } from './components/OutreachDrawer';
import { OutreachLogView } from './components/OutreachLogView';
import { OverviewView } from './components/OverviewView';
import { PublisherDetailView } from './components/PublisherDetailView';
import { SheetsManagerView } from './components/SheetsManagerView';
import { ActiveTab, TopBar } from './components/TopBar';
import { DEFAULT_FX_RATES, UsdSummaryView } from './components/UsdSummaryView';
import { getInitialAttachedSheet } from './data/initialTracker';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/googleAuth';
import {
  inferMetaFromTitle,
  syncGoogleSpreadsheet,
} from './services/sheetsApi';
import {
  CURRENT_PARSER_VERSION,
  FxRatesConfig,
  LinkedSheet,
  OutreachRecord,
  PublisherInsight,
  PublisherSegment,
  ThresholdConfig,
} from './types/affiliate';
import { analyzePublishers, DEFAULT_THRESHOLDS } from './utils/analyzer';

const STORAGE_SHEETS_KEY = 'affiliatepulse_sheets_v1';
const STORAGE_THRESHOLDS_KEY = 'affiliatepulse_thresholds_v1';
const STORAGE_OUTREACH_KEY = 'affiliatepulse_outreach_v1';
const STORAGE_EMAILS_KEY = 'affiliatepulse_emails_v1';
const STORAGE_FX_KEY = 'affiliatepulse_fx_v1';

function loadSavedSheets(): LinkedSheet[] {
  try {
    const raw = localStorage.getItem(STORAGE_SHEETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((s: LinkedSheet) => {
          let updated = s;
          if (
            s.id === 'attached-awin-11684' &&
            ((s.parserVersion || 1) < CURRENT_PARSER_VERSION ||
              s.region === 'US / Global' ||
              s.summaryRows.every((r) => r.totalRevenue === 0))
          ) {
            return getInitialAttachedSheet();
          } else if (s.region === 'Global' || s.region === 'Auto-detect') {
            const inf = inferMetaFromTitle(s.name);
            if (inf.region || inf.network || inf.currency) {
              updated = {
                ...updated,
                network:
                  s.network === 'Custom' || s.network === 'Auto-detect'
                    ? inf.network || s.network
                    : s.network,
                region: inf.region || s.region,
                currency: inf.currency || s.currency,
              };
            }
          }

          // Clean stray numeric-only publisher rows and all-zero placeholder months from cached parses
          const cleanPubs = (updated.publisherRows || []).filter(
            (r) => !/^\d+\.\d+$/.test(String(r.publisherName || '').trim())
          );
          const cleanSummary = (updated.summaryRows || []).filter(
            (r) =>
              r.totalRevenue > 0 ||
              r.totalCommission > 0 ||
              r.totalClicks > 0 ||
              r.transactions > 0 ||
              r.publishersWithSales > 0
          );

          const isOutdated = (updated.parserVersion || 1) < CURRENT_PARSER_VERSION;
          return {
            ...updated,
            summaryRows: cleanSummary,
            publisherRows: cleanPubs,
            needsResync:
              updated.needsResync ||
              (updated.sourceType === 'google_sheet' && isOutdated),
          };
        });
      }
    }
  } catch {
    // ignore storage errors
  }
  return [getInitialAttachedSheet()];
}

function loadSavedJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
  } catch {
    // ignore
  }
  return fallback;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [sheets, setSheets] = useState<LinkedSheet[]>(loadSavedSheets);
  const sheetsRef = useRef<LinkedSheet[]>(sheets);
  sheetsRef.current = sheets;

  const [thresholds, setThresholds] = useState<ThresholdConfig>(() =>
    loadSavedJson(STORAGE_THRESHOLDS_KEY, DEFAULT_THRESHOLDS)
  );
  const [outreachMap, setOutreachMap] = useState<Record<string, OutreachRecord>>(
    () => loadSavedJson(STORAGE_OUTREACH_KEY, {})
  );
  const [customEmails, setCustomEmails] = useState<Record<string, string>>(() =>
    loadSavedJson(STORAGE_EMAILS_KEY, {})
  );
  const [fxRates, setFxRates] = useState<FxRatesConfig>(() =>
    loadSavedJson(STORAGE_FX_KEY, DEFAULT_FX_RATES)
  );

  // Filters
  const [selectedNetwork, setSelectedNetwork] = useState<string>('all');
  const [selectedRegion, setSelectedRegion] = useState<string>('all');
  const [selectedSheetId, setSelectedSheetId] = useState<string>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedMediaType, setSelectedMediaType] = useState<string>('all');
  const [selectedTier, setSelectedTier] = useState<RevenueTierFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeSegment, setActiveSegment] = useState<PublisherSegment | 'all'>(
    'dropped'
  );

  // Auth & UI modals
  const [user, setUser] = useState<User | null>(null);
  const [hasGoogleToken, setHasGoogleToken] = useState<boolean>(
    Boolean(getAccessToken())
  );
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [isAddSheetOpen, setIsAddSheetOpen] = useState(false);
  const [activeOutreachPub, setActiveOutreachPub] =
    useState<PublisherInsight | null>(null);
  const [inspectedPublisherUid, setInspectedPublisherUid] = useState<
    string | null
  >(null);
  const [returnTab, setReturnTab] = useState<ActiveTab>('queue');

  useEffect(() => {
    const unsubscribe = initAuth(
      (authedUser, token) => {
        setUser(authedUser);
        setHasGoogleToken(Boolean(token));
      },
      () => {
        setHasGoogleToken(false);
      }
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SHEETS_KEY, JSON.stringify(sheets));
    } catch {
      // ignore quota errors
    }
  }, [sheets]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_THRESHOLDS_KEY, JSON.stringify(thresholds));
    } catch {
      // ignore
    }
  }, [thresholds]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_OUTREACH_KEY, JSON.stringify(outreachMap));
    } catch {
      // ignore
    }
  }, [outreachMap]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_EMAILS_KEY, JSON.stringify(customEmails));
    } catch {
      // ignore
    }
  }, [customEmails]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_FX_KEY, JSON.stringify(fxRates));
    } catch {
      // ignore
    }
  }, [fxRates]);

  const handleGoogleLogin = useCallback(async (): Promise<boolean> => {
    setIsLoggingIn(true);
    setAuthError(null);
    try {
      const res = await googleSignIn();
      if (res) {
        setUser(res.user);
        setHasGoogleToken(true);
        return true;
      }
      return false;
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or failed.'
      );
      return false;
    } finally {
      setIsLoggingIn(false);
    }
  }, []);

  const handleLogout = useCallback(async () => {
    await logout();
    setUser(null);
    setHasGoogleToken(false);
  }, []);

  const syncSheetList = useCallback(
    async (targetIds: string[], tokenOverride?: string) => {
      let token = tokenOverride || getAccessToken();
      if (!token) {
        const ok = await handleGoogleLogin();
        if (!ok) return;
        token = getAccessToken();
      }
      if (!token) return;

      setSheets((prev) =>
        prev.map((s) =>
          targetIds.includes(s.id) && s.sourceType === 'google_sheet'
            ? { ...s, syncStatus: 'syncing', syncError: undefined }
            : s
        )
      );

      for (const id of targetIds) {
        const currentSheet = sheetsRef.current.find((s) => s.id === id);
        if (!currentSheet || currentSheet.sourceType !== 'google_sheet') {
          continue;
        }
        try {
          const updated = await syncGoogleSpreadsheet(currentSheet, token);
          setSheets((prev) =>
            prev.map((s) => (s.id === id ? updated : s))
          );
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : 'Failed to sync sheet.';
          if (msg.toLowerCase().includes('session expired')) {
            clearAccessToken();
            setHasGoogleToken(false);
          }
          setSheets((prev) =>
            prev.map((s) =>
              s.id === id ? { ...s, syncStatus: 'error', syncError: msg } : s
            )
          );
        }
      }
    },
    [handleGoogleLogin]
  );

  // Auto-sync outdated Google Sheets as soon as an in-memory Google token is available
  useEffect(() => {
    if (!hasGoogleToken) return;
    const token = getAccessToken();
    if (!token) return;
    const outdatedIds = sheetsRef.current
      .filter((s) => s.sourceType === 'google_sheet' && s.needsResync)
      .map((s) => s.id);
    if (outdatedIds.length > 0) {
      syncSheetList(outdatedIds, token);
    }
  }, [hasGoogleToken, syncSheetList]);

  const handleSyncAll = useCallback(async () => {
    const googleIds = sheetsRef.current
      .filter((s) => s.sourceType === 'google_sheet')
      .map((s) => s.id);
    if (googleIds.length === 0) return;

    setIsSyncingAll(true);
    try {
      await syncSheetList(googleIds);
    } finally {
      setIsSyncingAll(false);
    }
  }, [syncSheetList]);

  const handleAddGoogleSheets = useCallback(
    async (newSheets: LinkedSheet[]) => {
      const token = getAccessToken();
      if (!token) {
        throw new Error('Please sign in with Google first.');
      }

      setSheets((prev) => [...prev, ...newSheets]);

      for (const newSheet of newSheets) {
        setSheets((prev) =>
          prev.map((s) =>
            s.id === newSheet.id ? { ...s, syncStatus: 'syncing' } : s
          )
        );
        try {
          const synced = await syncGoogleSpreadsheet(newSheet, token);
          setSheets((prev) =>
            prev.map((s) => (s.id === newSheet.id ? synced : s))
          );
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : 'Failed to sync spreadsheet.';
          if (msg.toLowerCase().includes('session expired')) {
            clearAccessToken();
            setHasGoogleToken(false);
          }
          setSheets((prev) =>
            prev.map((s) =>
              s.id === newSheet.id
                ? { ...s, syncStatus: 'error', syncError: msg }
                : s
            )
          );
        }
      }
    },
    []
  );

  const handleAddCsvSheet = useCallback((sheet: LinkedSheet) => {
    setSheets((prev) => [...prev, sheet]);
  }, []);

  const handleRemoveSheet = useCallback(
    (sheetId: string) => {
      setSheets((prev) => prev.filter((s) => s.id !== sheetId));
      if (selectedSheetId === sheetId) {
        setSelectedSheetId('all');
      }
    },
    [selectedSheetId]
  );

  const handleUpdateSheetMeta = useCallback(
    (
      sheetId: string,
      updates: {
        network?: string;
        region?: string;
        currency?: string;
        name?: string;
      }
    ) => {
      setSheets((prev) =>
        prev.map((s) => (s.id === sheetId ? { ...s, ...updates } : s))
      );
    },
    []
  );

  // Filtered sheets by network/region/tracker
  const filteredSheets = useMemo(() => {
    return sheets.filter((s) => {
      if (selectedNetwork !== 'all' && s.network !== selectedNetwork) {
        return false;
      }
      if (selectedRegion !== 'all' && s.region !== selectedRegion) {
        return false;
      }
      if (selectedSheetId !== 'all' && s.id !== selectedSheetId) {
        return false;
      }
      return true;
    });
  }, [sheets, selectedNetwork, selectedRegion, selectedSheetId]);

  const availableMonths = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of filteredSheets) {
      for (const r of s.summaryRows) {
        if (
          r.totalRevenue > 0 ||
          r.totalCommission > 0 ||
          r.totalClicks > 0 ||
          r.transactions > 0
        ) {
          map.set(r.monthKey, r.monthLabel);
        }
      }
      for (const p of s.publisherRows) {
        if (
          p.revenue > 0 ||
          p.commission > 0 ||
          p.clicks > 0 ||
          p.transactions > 0
        ) {
          map.set(p.monthKey, p.monthLabel);
        }
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([monthKey, monthLabel]) => ({ monthKey, monthLabel }));
  }, [filteredSheets]);

  useEffect(() => {
    if (
      selectedMonth !== 'all' &&
      !availableMonths.some((m) => m.monthKey === selectedMonth)
    ) {
      setSelectedMonth('all');
    }
  }, [availableMonths, selectedMonth]);

  // Analyzed publisher insights across filtered sheets & focal month
  const allInsights = useMemo(
    () => analyzePublishers(filteredSheets, thresholds, selectedMonth),
    [filteredSheets, thresholds, selectedMonth]
  );

  // Uncut full-month history across all sheets for single-publisher deep-dive
  const fullHistoryInsights = useMemo(
    () => analyzePublishers(sheets, thresholds, 'all'),
    [sheets, thresholds]
  );

  const inspectedPublisher = useMemo(() => {
    if (!inspectedPublisherUid) return null;
    return (
      fullHistoryInsights.find((p) => p.uid === inspectedPublisherUid) ||
      allInsights.find((p) => p.uid === inspectedPublisherUid) ||
      null
    );
  }, [inspectedPublisherUid, fullHistoryInsights, allInsights]);

  const availableMediaTypes = useMemo(() => {
    return Array.from(
      new Set(allInsights.map((p) => p.mediaType).filter((v): v is string => Boolean(v)))
    ).sort();
  }, [allInsights]);

  const searchedInsights = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allInsights.filter((p) => {
      if (
        selectedMediaType !== 'all' &&
        (p.mediaType || '') !== selectedMediaType
      ) {
        return false;
      }
      if (selectedTier !== 'all') {
        if (selectedTier === 'zero' && p.latestRevenue > 0) return false;
        if (
          selectedTier === 'micro' &&
          (p.latestRevenue <= 0 || p.latestRevenue > 500)
        ) {
          return false;
        }
        if (
          selectedTier === 'mid' &&
          (p.latestRevenue <= 500 || p.latestRevenue > 2000)
        ) {
          return false;
        }
        if (selectedTier === 'top' && p.latestRevenue <= 2000) return false;
      }
      if (!q) return true;
      return (
        p.publisherName.toLowerCase().includes(q) ||
        (p.publisherId && p.publisherId.toLowerCase().includes(q)) ||
        (p.email && p.email.toLowerCase().includes(q)) ||
        (p.mediaType && p.mediaType.toLowerCase().includes(q)) ||
        (p.country && p.country.toLowerCase().includes(q)) ||
        p.network.toLowerCase().includes(q) ||
        p.region.toLowerCase().includes(q)
      );
    });
  }, [allInsights, searchQuery, selectedMediaType, selectedTier]);

  const handleResetFilters = () => {
    setSelectedNetwork('all');
    setSelectedRegion('all');
    setSelectedSheetId('all');
    setSelectedMonth('all');
    setSelectedMediaType('all');
    setSelectedTier('all');
    setSearchQuery('');
  };

  const handleJumpToSegment = (seg: PublisherSegment) => {
    setActiveSegment(seg);
    setActiveTab('queue');
  };

  const handleInspectPublisher = (pub: PublisherInsight) => {
    if (activeTab !== 'publisher') {
      setReturnTab(activeTab);
    }
    setInspectedPublisherUid(pub.uid);
    setActiveTab('publisher');
  };

  const handleClosePublisherTab = () => {
    setInspectedPublisherUid(null);
    if (activeTab === 'publisher') {
      setActiveTab(returnTab === 'publisher' ? 'queue' : returnTab);
    }
  };

  const handleSelectSheetFilter = (sheetId: string) => {
    setSelectedSheetId(sheetId);
  };

  const handleSaveEmail = (uid: string, email: string) => {
    setCustomEmails((prev) => ({ ...prev, [uid]: email }));
  };

  const handleMarkContacted = (uid: string, record: OutreachRecord) => {
    setOutreachMap((prev) => ({ ...prev, [uid]: record }));
  };

  const handleDeleteOutreach = (uid: string) => {
    setOutreachMap((prev) => {
      const next = { ...prev };
      delete next[uid];
      return next;
    });
  };

  const sheetsNeedingResync = sheets.filter(
    (s) => s.sourceType === 'google_sheet' && s.needsResync
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        inspectedPublisherName={inspectedPublisher?.publisherName || null}
        onClosePublisherTab={handleClosePublisherTab}
        user={user}
        hasGoogleToken={hasGoogleToken}
        isLoggingIn={isLoggingIn}
        onGoogleLogin={handleGoogleLogin}
        onLogout={handleLogout}
        onOpenAddSheet={() => setIsAddSheetOpen(true)}
      />

      {activeTab !== 'publisher' &&
        activeTab !== 'usd' &&
        activeTab !== 'outreach' && (
          <FilterToolbar
            sheets={sheets}
            selectedNetwork={selectedNetwork}
            onChangeNetwork={setSelectedNetwork}
            selectedRegion={selectedRegion}
            onChangeRegion={setSelectedRegion}
            selectedSheetId={selectedSheetId}
            onChangeSheetId={setSelectedSheetId}
            selectedMonth={selectedMonth}
            onChangeMonth={setSelectedMonth}
            availableMonths={availableMonths}
            selectedMediaType={selectedMediaType}
            onChangeMediaType={setSelectedMediaType}
            availableMediaTypes={availableMediaTypes}
            selectedTier={selectedTier}
            onChangeTier={setSelectedTier}
            searchQuery={searchQuery}
            onChangeSearch={setSearchQuery}
            onResetFilters={handleResetFilters}
            isSyncingAll={isSyncingAll}
            onSyncAll={handleSyncAll}
            onOpenAddSheet={() => setIsAddSheetOpen(true)}
            hasGoogleToken={hasGoogleToken}
          />
        )}

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {sheetsNeedingResync.length > 0 && (
          <div className="mb-4 p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex flex-wrap items-center justify-between gap-3">
            <span>
              <strong>{sheetsNeedingResync.length} Google Sheet(s)</strong> need
              a fresh sync to apply the corrected Sales, Commission, and
              Publisher Name/ID column mapping.
            </span>
            <button
              type="button"
              onClick={handleSyncAll}
              disabled={isSyncingAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isSyncingAll ? 'animate-spin' : ''}`}
              />
              {isSyncingAll
                ? 'Syncing Sheets...'
                : hasGoogleToken
                  ? 'Re-Sync Sheets Now'
                  : 'Sign in & Re-Sync Sheets'}
            </button>
          </div>
        )}

        {authError && (
          <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center justify-between">
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => setAuthError(null)}
              className="underline font-medium ml-4 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'overview' && (
          <OverviewView
            sheets={filteredSheets}
            insights={searchedInsights}
            selectedMonth={selectedMonth}
            onChangeMonth={setSelectedMonth}
            onJumpToSegment={handleJumpToSegment}
            onSelectSheetFilter={handleSelectSheetFilter}
            onOpenOutreach={setActiveOutreachPub}
            onInspectPublisher={handleInspectPublisher}
            onOpenAddSheet={() => setIsAddSheetOpen(true)}
            hasGoogleToken={hasGoogleToken}
            onGoogleLogin={handleGoogleLogin}
          />
        )}

        {activeTab === 'usd' && (
          <UsdSummaryView
            sheets={sheets}
            fxRates={fxRates}
            onChangeFxRates={setFxRates}
          />
        )}

        {activeTab === 'queue' && (
          <ActionQueueView
            insights={searchedInsights}
            activeSegment={activeSegment}
            onChangeSegment={setActiveSegment}
            thresholds={thresholds}
            onChangeThresholds={setThresholds}
            outreachMap={outreachMap}
            onOpenOutreach={setActiveOutreachPub}
            onInspectPublisher={handleInspectPublisher}
            onOpenAddSheet={() => setIsAddSheetOpen(true)}
          />
        )}

        {activeTab === 'trends' && (
          <MonthlyTrendsView
            sheets={filteredSheets}
            selectedMonth={selectedMonth}
            onChangeMonth={setSelectedMonth}
          />
        )}

        {activeTab === 'outreach' && (
          <OutreachLogView
            publishers={fullHistoryInsights}
            outreachMap={outreachMap}
            onSaveOutreach={handleMarkContacted}
            onDeleteOutreach={handleDeleteOutreach}
            onInspectPublisher={handleInspectPublisher}
            onOpenOutreachDrawer={setActiveOutreachPub}
          />
        )}

        {activeTab === 'sheets' && (
          <SheetsManagerView
            sheets={sheets}
            onSyncSheet={(id) => syncSheetList([id])}
            onRemoveSheet={handleRemoveSheet}
            onUpdateSheetMeta={handleUpdateSheetMeta}
            onOpenAddSheet={() => setIsAddSheetOpen(true)}
          />
        )}

        {activeTab === 'publisher' && inspectedPublisher && (
          <PublisherDetailView
            publisher={inspectedPublisher}
            allPublishers={fullHistoryInsights}
            outreachRecord={outreachMap[inspectedPublisher.uid]}
            onBack={handleClosePublisherTab}
            onSelectPublisher={handleInspectPublisher}
            onOpenOutreach={setActiveOutreachPub}
          />
        )}
      </main>

      <AddSheetModal
        isOpen={isAddSheetOpen}
        onClose={() => setIsAddSheetOpen(false)}
        hasGoogleToken={hasGoogleToken}
        onGoogleLogin={handleGoogleLogin}
        onAddGoogleSheets={handleAddGoogleSheets}
        onAddCsvSheet={handleAddCsvSheet}
      />

      <OutreachDrawer
        publisher={activeOutreachPub}
        outreachRecord={
          activeOutreachPub ? outreachMap[activeOutreachPub.uid] : undefined
        }
        customEmail={
          activeOutreachPub ? customEmails[activeOutreachPub.uid] : undefined
        }
        onSaveEmail={handleSaveEmail}
        onMarkContacted={handleMarkContacted}
        onInspectPublisher={handleInspectPublisher}
        onClose={() => setActiveOutreachPub(null)}
      />
    </div>
  );
}
