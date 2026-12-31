import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { RefreshCw } from 'lucide-react';
import { ActionQueueView } from './components/ActionQueueView';
import { AddSheetModal } from './components/AddSheetModal';
import { BonusProgramView } from './components/BonusProgramView';
import { EventsView } from './components/EventsView';
import { ExcelExportModal } from './components/ExcelExportModal';
import { FilterToolbar, RevenueTierFilter } from './components/FilterToolbar';
import { MonthlyTrendsView } from './components/MonthlyTrendsView';
import { OutreachDrawer } from './components/OutreachDrawer';
import { OutreachLogView } from './components/OutreachLogView';
import { OverviewView } from './components/OverviewView';
import { PublisherDetailView } from './components/PublisherDetailView';
import { QuickGuideModal } from './components/QuickGuideModal';
import { RevenueView } from './components/RevenueView';
import { SheetsManagerView } from './components/SheetsManagerView';
import { ThreeMonthPulseView } from './components/ThreeMonthPulseView';
import { TopBar, ActiveTab } from './components/TopBar';
import { TopRegionsView } from './components/TopRegionsView';
import { DEFAULT_FX_RATES, UsdSummaryView } from './components/UsdSummaryView';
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
  BonusEmailContext,
  BonusPayoutRecord,
  BonusPayoutStatus,
  BonusProgramConfig,
  CURRENT_PARSER_VERSION,
  FxRatesConfig,
  LinkedSheet,
  OutreachRecord,
  PublisherInsight,
  PublisherSegment,
  ThresholdConfig,
} from './types/affiliate';
import { analyzePublishers, DEFAULT_THRESHOLDS } from './utils/analyzer';
import {
  evaluateBonusProgram,
  loadBonusPayouts,
  loadBonusProgramConfig,
  saveBonusPayouts,
  saveBonusProgramConfig,
} from './utils/bonusProgram';
import { buildNewJoinedPublishers } from './utils/newPublishers';
import { ThreeMonthStatus } from './utils/threeMonthAnalysis';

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
      if (Array.isArray(parsed)) {
        return parsed
          .filter((s: LinkedSheet) => s.id !== 'attached-awin-11684')
          .map((s: LinkedSheet) => {
            let updated = s;
            if (s.region === 'Global' || s.region === 'Auto-detect') {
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

            // Ensure AWIN DE (Advertiser 11684 / German publisher sheets) always uses DE + € instead of Global + $
            const isAwinDeSheet =
              updated.network === 'AWIN' &&
              (updated.region === 'DE' ||
                ((updated.region === 'Global' || updated.region === 'Auto-detect') &&
                  (updated.name.includes('11684') ||
                    cleanPubs.filter(
                      (r) =>
                        /\bgmbh\b|\-\s*de\b|atolls\s*de|alleaktionscode/i.test(
                          r.publisherName
                        ) ||
                        r.country === 'DE' ||
                        r.country === 'Germany'
                    ).length >= 2)));
            if (isAwinDeSheet) {
              updated = {
                ...updated,
                region: 'DE',
                currency: '€',
              };
            }

            const isOutdated =
              (updated.parserVersion || 1) < CURRENT_PARSER_VERSION;
            const resolvedSyncStatus =
              updated.syncStatus === 'syncing'
                ? updated.lastSyncedAt
                  ? 'synced'
                  : 'idle'
                : updated.syncStatus;

            return {
              ...updated,
              syncStatus: resolvedSyncStatus,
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
  return [];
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
  const [isGuideOpen, setIsGuideOpen] = useState(false);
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
  const [bonusConfig, setBonusConfig] = useState<BonusProgramConfig>(() =>
    loadBonusProgramConfig()
  );
  const [bonusPayouts, setBonusPayouts] = useState<
    Record<string, BonusPayoutRecord>
  >(() => loadBonusPayouts());

  // Filters
  const [selectedNetwork, setSelectedNetwork] = useState<string>('all');
  const [selectedRegion, setSelectedRegion] = useState<string>('all');
  const [selectedSheetId, setSelectedSheetId] = useState<string>('all');
  const [selectedYear, setSelectedYear] = useState<string>('all');
  const [selectedMonths, setSelectedMonths] = useState<string[]>([]);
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
  const [isGlobalExportOpen, setIsGlobalExportOpen] = useState(false);
  const [activeOutreachPub, setActiveOutreachPub] =
    useState<PublisherInsight | null>(null);
  const [activeOutreach3MStatus, setActiveOutreach3MStatus] =
    useState<ThreeMonthStatus | null>(null);
  const [activeOutreachBonusCtx, setActiveOutreachBonusCtx] =
    useState<BonusEmailContext | null>(null);
  const [activeOutreachContextSegment, setActiveOutreachContextSegment] =
    useState<PublisherSegment | null>(null);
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

  useEffect(() => {
    saveBonusProgramConfig(bonusConfig);
  }, [bonusConfig]);

  useEffect(() => {
    saveBonusPayouts(bonusPayouts);
  }, [bonusPayouts]);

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

  // Filtered sheets by network/region only (keeps all sheets available in sheet-wise tabs)
  const networkRegionSheets = useMemo(() => {
    return sheets.filter((s) => {
      if (selectedNetwork !== 'all' && s.network !== selectedNetwork) {
        return false;
      }
      if (selectedRegion !== 'all' && s.region !== selectedRegion) {
        return false;
      }
      return true;
    });
  }, [sheets, selectedNetwork, selectedRegion]);

  // Filtered sheets by network/region/tracker
  const filteredSheets = useMemo(() => {
    if (selectedSheetId === 'all') return networkRegionSheets;
    return networkRegionSheets.filter((s) => s.id === selectedSheetId);
  }, [networkRegionSheets, selectedSheetId]);

  useEffect(() => {
    if (selectedRegion === 'all') return;
    const validRegions = new Set(
      sheets
        .filter((s) => selectedNetwork === 'all' || s.network === selectedNetwork)
        .map((s) => s.region)
    );
    if (!validRegions.has(selectedRegion)) {
      setSelectedRegion('all');
    }
  }, [sheets, selectedNetwork, selectedRegion]);

  useEffect(() => {
    if (selectedSheetId === 'all') return;
    const stillValid = networkRegionSheets.some((s) => s.id === selectedSheetId);
    if (!stillValid) {
      setSelectedSheetId('all');
    }
  }, [networkRegionSheets, selectedSheetId]);

  const allAvailableMonths = useMemo(() => {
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

  const availableYears = useMemo(() => {
    return Array.from(
      new Set(allAvailableMonths.map((m) => m.monthKey.slice(0, 4)))
    ).sort();
  }, [allAvailableMonths]);

  const availableMonths = useMemo(() => {
    if (selectedYear === 'all') return allAvailableMonths;
    return allAvailableMonths.filter((m) =>
      m.monthKey.startsWith(`${selectedYear}-`)
    );
  }, [allAvailableMonths, selectedYear]);

  useEffect(() => {
    if (
      selectedYear !== 'all' &&
      !availableYears.includes(selectedYear)
    ) {
      setSelectedYear('all');
    }
  }, [availableYears, selectedYear]);

  useEffect(() => {
    if (selectedMonths.length === 0) return;
    const valid = new Set(availableMonths.map((m) => m.monthKey));
    const filtered = selectedMonths.filter((k) => valid.has(k));
    if (filtered.length !== selectedMonths.length) {
      setSelectedMonths(filtered);
    }
  }, [availableMonths, selectedMonths]);

  const activeMonthKeys = useMemo(() => {
    if (selectedMonths.length > 0) {
      return [...selectedMonths].sort();
    }
    if (selectedYear !== 'all') {
      return availableMonths.map((m) => m.monthKey);
    }
    return [];
  }, [selectedMonths, selectedYear, availableMonths]);

  const focalMonthKey =
    activeMonthKeys.length > 0
      ? activeMonthKeys[activeMonthKeys.length - 1]
      : 'all';

  const singleSelectedMonth =
    activeMonthKeys.length === 1 ? activeMonthKeys[0] : 'all';

  const handleSelectSingleMonth = (monthKey: string) => {
    if (monthKey === 'all') {
      setSelectedMonths([]);
    } else {
      setSelectedMonths([monthKey]);
    }
  };

  // Sheets sliced to activeMonthKeys for Overview & Monthly Trends matrix
  const displayFilteredSheets = useMemo(() => {
    if (activeMonthKeys.length === 0) return filteredSheets;
    const activeSet = new Set(activeMonthKeys);
    return filteredSheets.map((s) => ({
      ...s,
      summaryRows: s.summaryRows.filter((r) => activeSet.has(r.monthKey)),
    }));
  }, [filteredSheets, activeMonthKeys]);

  // Analyzed publisher insights across filtered sheets & active months
  const allInsights = useMemo(
    () =>
      analyzePublishers(
        filteredSheets,
        thresholds,
        focalMonthKey,
        activeMonthKeys.length > 0 ? activeMonthKeys : undefined
      ),
    [filteredSheets, thresholds, focalMonthKey, activeMonthKeys]
  );

  // Uncut full-month history across all sheets for single-publisher deep-dive
  const fullHistoryInsights = useMemo(
    () => analyzePublishers(sheets, thresholds, 'all'),
    [sheets, thresholds]
  );

  // Auto-evaluate New Publisher Bonus Program across all sheets whenever sheets sync or rules change
  const bonusSummary = useMemo(
    () =>
      evaluateBonusProgram({
        sheets,
        insights: fullHistoryInsights,
        fxRates,
        config: bonusConfig,
        payouts: bonusPayouts,
      }),
    [sheets, fullHistoryInsights, fxRates, bonusConfig, bonusPayouts]
  );

  // Month-by-month New Publishers Joined across all sheets (including 0-sale directory partners),
  // honoring every active top-bar filter (network, region, sheet, year, months, type, sales size, search)
  const joinedPublishersData = useMemo(() => {
    const raw = buildNewJoinedPublishers(filteredSheets, allInsights, {
      activeMonthKeys: activeMonthKeys.length > 0 ? activeMonthKeys : undefined,
      searchQuery,
    });
    if (selectedMediaType === 'all' && selectedTier === 'all') {
      return raw;
    }
    const filteredList = raw.allJoined.filter((p) => {
      if (
        selectedMediaType !== 'all' &&
        (p.mediaType || '').trim() !== selectedMediaType
      ) {
        return false;
      }
      if (selectedTier !== 'all') {
        const rev = p.totalRevenue;
        if (selectedTier === 'zero' && rev > 0) return false;
        if (selectedTier === 'micro' && (rev <= 0 || rev > 500)) return false;
        if (selectedTier === 'mid' && (rev <= 500 || rev > 2000)) return false;
        if (selectedTier === 'top' && rev <= 2000) return false;
      }
      return true;
    });
    const groupMap = new Map<
      string,
      {
        monthKey: string;
        monthLabel: string;
        count: number;
        totalRevenue: number;
        totalClicks: number;
        publishers: typeof filteredList;
      }
    >();
    const countByMonth = new Map<string, number>();
    for (const p of filteredList) {
      countByMonth.set(
        p.joiningMonthKey,
        (countByMonth.get(p.joiningMonthKey) || 0) + 1
      );
      const grp = groupMap.get(p.joiningMonthKey) || {
        monthKey: p.joiningMonthKey,
        monthLabel: p.joiningMonthLabel,
        count: 0,
        totalRevenue: 0,
        totalClicks: 0,
        publishers: [],
      };
      grp.count += 1;
      grp.totalRevenue += p.joiningMonthRevenue;
      grp.totalClicks += p.joiningMonthClicks;
      grp.publishers.push(p);
      groupMap.set(p.joiningMonthKey, grp);
    }
    return {
      allJoined: filteredList,
      byMonth: Array.from(groupMap.values()).sort((a, b) =>
        b.monthKey.localeCompare(a.monthKey)
      ),
      countByMonth,
    };
  }, [
    filteredSheets,
    allInsights,
    activeMonthKeys,
    searchQuery,
    selectedMediaType,
    selectedTier,
  ]);

  const latestJoinSummary = useMemo(() => {
    const targetMonthKey =
      singleSelectedMonth !== 'all'
        ? singleSelectedMonth
        : focalMonthKey !== 'all'
          ? focalMonthKey
          : allAvailableMonths[allAvailableMonths.length - 1]?.monthKey ||
            joinedPublishersData.byMonth[0]?.monthKey ||
            '';
    const count = targetMonthKey
      ? joinedPublishersData.countByMonth.get(targetMonthKey) || 0
      : joinedPublishersData.allJoined.length;
    const label =
      allAvailableMonths.find((m) => m.monthKey === targetMonthKey)
        ?.monthLabel ||
      joinedPublishersData.byMonth.find((g) => g.monthKey === targetMonthKey)
        ?.monthLabel ||
      'Latest Month';
    return {
      count,
      label,
      total: joinedPublishersData.allJoined.length,
    };
  }, [
    singleSelectedMonth,
    focalMonthKey,
    allAvailableMonths,
    joinedPublishersData,
  ]);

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

  // Full multi-year insights filtered by Network / Region / Sheet / Media / Tier / Search
  // (without year/month slicing so long-term consistency spans all ~2 years of sheet history).
  const searchedFullHistoryInsights = useMemo(() => {
    const allowedSheetIds = new Set(filteredSheets.map((s) => s.id));
    const q = searchQuery.trim().toLowerCase();
    return fullHistoryInsights.filter((p) => {
      if (!allowedSheetIds.has(p.sheetId)) return false;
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
  }, [
    fullHistoryInsights,
    filteredSheets,
    searchQuery,
    selectedMediaType,
    selectedTier,
  ]);

  const consistentOverviewSummary = useMemo(() => {
    let maxTracked = 0;
    for (const p of searchedFullHistoryInsights) {
      const m = p.consistency?.trackedMonths || p.history.length;
      if (m > maxTracked) maxTracked = m;
    }
    const minReq =
      maxTracked > 0 ? Math.min(6, Math.max(3, maxTracked)) : 6;
    let total = 0;
    let twelvePlus = 0;
    for (const p of searchedFullHistoryInsights) {
      const c = p.consistency;
      if (!c) continue;
      if (
        c.activeSalesMonths >= minReq &&
        c.consistencyPct >= 75 &&
        c.activeRecent2Mo
      ) {
        total++;
        if (c.activeSalesMonths >= 12) {
          twelvePlus++;
        }
      }
    }
    return { total, twelvePlus };
  }, [searchedFullHistoryInsights]);

  const handleResetFilters = () => {
    setSelectedNetwork('all');
    setSelectedRegion('all');
    setSelectedSheetId('all');
    setSelectedYear('all');
    setSelectedMonths([]);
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

  const handleMarkContactedBatch = useCallback(
    (records: Record<string, OutreachRecord>) => {
      setOutreachMap((prev) => ({ ...prev, ...records }));
    },
    []
  );

  const handleDeleteOutreach = (uid: string) => {
    setOutreachMap((prev) => {
      const next = { ...prev };
      delete next[uid];
      return next;
    });
  };

  const handleUpdateBonusPayout = useCallback(
    (payoutKey: string, status: BonusPayoutStatus) => {
      setBonusPayouts((prev) => ({
        ...prev,
        [payoutKey]: {
          status,
          updatedAt: new Date().toISOString().slice(0, 10),
        },
      }));
    },
    []
  );

  const handleOpenStandardOutreach = useCallback(
    (pub: PublisherInsight, contextSegment?: PublisherSegment) => {
      setActiveOutreach3MStatus(null);
      setActiveOutreachBonusCtx(null);
      setActiveOutreachContextSegment(contextSegment ?? null);
      setActiveOutreachPub(pub);
    },
    []
  );

  const handleExportBackup = useCallback(() => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      sheets,
      outreachMap,
      customEmails,
      thresholds,
      fxRates,
      bonusConfig,
      bonusPayouts,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `affiliatepulse-backup-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [sheets, outreachMap, customEmails, thresholds, fxRates, bonusConfig, bonusPayouts]);

  const handleImportBackupFile = useCallback(
    async (file: File): Promise<string> => {
      const text = await file.text();
      let parsed: {
        sheets?: LinkedSheet[];
        outreachMap?: Record<string, OutreachRecord>;
        customEmails?: Record<string, string>;
        thresholds?: ThresholdConfig;
        fxRates?: FxRatesConfig;
        bonusConfig?: BonusProgramConfig;
        bonusPayouts?: Record<string, BonusPayoutRecord>;
      };
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('Invalid backup JSON file.');
      }
      if (!parsed || !Array.isArray(parsed.sheets) || parsed.sheets.length === 0) {
        throw new Error('This backup file does not contain any tracker sheets.');
      }
      setSheets(parsed.sheets);
      if (parsed.outreachMap && typeof parsed.outreachMap === 'object') {
        setOutreachMap(parsed.outreachMap);
      }
      if (parsed.customEmails && typeof parsed.customEmails === 'object') {
        setCustomEmails(parsed.customEmails);
      }
      if (parsed.thresholds && typeof parsed.thresholds === 'object') {
        setThresholds(parsed.thresholds);
      }
      if (parsed.fxRates && typeof parsed.fxRates === 'object') {
        setFxRates(parsed.fxRates);
      }
      if (parsed.bonusConfig && typeof parsed.bonusConfig === 'object') {
        setBonusConfig(parsed.bonusConfig);
      }
      if (parsed.bonusPayouts && typeof parsed.bonusPayouts === 'object') {
        setBonusPayouts(parsed.bonusPayouts);
      }
      const outreachCount = parsed.outreachMap
        ? Object.keys(parsed.outreachMap).length
        : 0;
      setAuthError(null);
      return `Restored ${parsed.sheets.length} sheet(s) and ${outreachCount} outreach log(s).`;
    },
    []
  );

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
        onOpenGuide={() => setIsGuideOpen(true)}
      />

      {activeTab !== 'publisher' &&
        activeTab !== 'revenue' &&
        activeTab !== 'usd' &&
        activeTab !== 'bonuses' &&
        activeTab !== 'outreach' && (
          <FilterToolbar
            sheets={sheets}
            selectedNetwork={selectedNetwork}
            onChangeNetwork={setSelectedNetwork}
            selectedRegion={selectedRegion}
            onChangeRegion={setSelectedRegion}
            selectedSheetId={selectedSheetId}
            onChangeSheetId={setSelectedSheetId}
            selectedYear={selectedYear}
            onChangeYear={(yr) => {
              setSelectedYear(yr);
              setSelectedMonths([]);
            }}
            availableYears={availableYears}
            selectedMonths={selectedMonths}
            onChangeMonths={setSelectedMonths}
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
            onOpenExport={
              fullHistoryInsights.length > 0
                ? () => setIsGlobalExportOpen(true)
                : undefined
            }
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
            sheets={displayFilteredSheets}
            insights={searchedInsights}
            selectedMonth={singleSelectedMonth}
            onChangeMonth={handleSelectSingleMonth}
            onJumpToSegment={handleJumpToSegment}
            onSelectSheetFilter={handleSelectSheetFilter}
            onOpenOutreach={handleOpenStandardOutreach}
            onInspectPublisher={handleInspectPublisher}
            onOpenAddSheet={() => setIsAddSheetOpen(true)}
            hasGoogleToken={hasGoogleToken}
            onGoogleLogin={handleGoogleLogin}
            onImportBackupFile={handleImportBackupFile}
            newJoinedCountLatest={latestJoinSummary.count}
            newJoinedMonthLabel={latestJoinSummary.label}
            newJoinedTotal={latestJoinSummary.total}
            bonusEligibleCount={bonusSummary.eligibleCount}
            bonusPendingCount={bonusSummary.pendingPayoutCount}
            bonusCloseCount={bonusSummary.closeToTargetCount}
            onOpenBonuses={() => setActiveTab('bonuses')}
            consistentCount={consistentOverviewSummary.total}
            consistent12PlusCount={consistentOverviewSummary.twelvePlus}
            onOpenConsistent={() => handleJumpToSegment('consistent')}
            onOpenGuide={() => setIsGuideOpen(true)}
            fxRates={fxRates}
            customEmails={customEmails}
          />
        )}

        {activeTab === 'revenue' && (
          <RevenueView
            sheets={sheets}
            insights={fullHistoryInsights}
            fxRates={fxRates}
            customEmails={customEmails}
            onInspectPublisher={handleInspectPublisher}
            onOpenOutreach={handleOpenStandardOutreach}
            onOpenAddSheet={() => setIsAddSheetOpen(true)}
          />
        )}

        {activeTab === 'usd' && (
          <UsdSummaryView
            sheets={sheets}
            fxRates={fxRates}
            onChangeFxRates={setFxRates}
          />
        )}

        {activeTab === 'regions' && (
          <TopRegionsView
            sheets={displayFilteredSheets}
            insights={searchedInsights}
            fxRates={fxRates}
            joinedPublishersData={joinedPublishersData}
            customEmails={customEmails}
            outreachMap={outreachMap}
            selectedRegionFilter={selectedRegion}
            onResetRegionFilter={() => setSelectedRegion('all')}
            onInspectPublisher={handleInspectPublisher}
            onOpenOutreach={handleOpenStandardOutreach}
          />
        )}

        {activeTab === 'queue' && (
          <ActionQueueView
            insights={searchedInsights}
            consistentInsights={searchedFullHistoryInsights}
            allNetworkInsights={fullHistoryInsights}
            fxRates={fxRates}
            joinedPublishersData={joinedPublishersData}
            availableMonths={allAvailableMonths}
            activeMonthKeys={activeMonthKeys}
            selectedNetwork={selectedNetwork}
            selectedRegion={selectedRegion}
            selectedSheetId={selectedSheetId}
            selectedMediaType={selectedMediaType}
            selectedTier={selectedTier}
            searchQuery={searchQuery}
            availableMediaTypes={availableMediaTypes}
            activeSegment={activeSegment}
            onChangeSegment={setActiveSegment}
            thresholds={thresholds}
            onChangeThresholds={setThresholds}
            outreachMap={outreachMap}
            customEmails={customEmails}
            onOpenOutreach={handleOpenStandardOutreach}
            onInspectPublisher={handleInspectPublisher}
            onOpenAddSheet={() => setIsAddSheetOpen(true)}
          />
        )}

        {activeTab === 'trends' && (
          <MonthlyTrendsView
            sheets={displayFilteredSheets}
            allYearSheets={filteredSheets}
            selectedMonth={singleSelectedMonth}
            onChangeMonth={handleSelectSingleMonth}
            joinedPublishersData={joinedPublishersData}
            customEmails={customEmails}
            fxRates={fxRates}
          />
        )}

        {activeTab === 'events' && (
          <EventsView
            sheets={filteredSheets}
            insights={fullHistoryInsights}
            fxRates={fxRates}
            onInspectPublisher={handleInspectPublisher}
            onOpenOutreach={handleOpenStandardOutreach}
            globalFilters={{ network: selectedNetwork, region: selectedRegion, sheetId: selectedSheetId, year: selectedYear, months: selectedMonths, sheetNames: sheets }}
            onClearGlobalFilters={() => { setSelectedNetwork('all'); setSelectedRegion('all'); setSelectedSheetId('all'); setSelectedYear('all'); setSelectedMonths([]); }}
          />
        )}

        {activeTab === 'bonuses' && (
          <BonusProgramView
            sheets={sheets}
            summary={bonusSummary}
            config={bonusConfig}
            onChangeConfig={setBonusConfig}
            onUpdatePayoutStatus={handleUpdateBonusPayout}
            outreachMap={outreachMap}
            customEmails={customEmails}
            onOpenOutreach={(pub, bonusCtx) => {
              setActiveOutreach3MStatus(null);
              setActiveOutreachContextSegment(null);
              setActiveOutreachBonusCtx(bonusCtx);
              setActiveOutreachPub(pub);
            }}
            onInspectPublisher={handleInspectPublisher}
            onSyncAll={handleSyncAll}
            isSyncingAll={isSyncingAll}
            onOpenAddSheet={() => setIsAddSheetOpen(true)}
          />
        )}

        {activeTab === 'outreach' && (
          <OutreachLogView
            sheets={sheets}
            publishers={fullHistoryInsights}
            outreachMap={outreachMap}
            customEmails={customEmails}
            onSaveOutreach={handleMarkContacted}
            onSaveOutreachBatch={handleMarkContactedBatch}
            onDeleteOutreach={handleDeleteOutreach}
            onInspectPublisher={handleInspectPublisher}
            onOpenOutreachDrawer={handleOpenStandardOutreach}
          />
        )}

        {activeTab === 'pulse3m' && (
          <ThreeMonthPulseView
            sheets={networkRegionSheets}
            insights={fullHistoryInsights}
            customEmails={customEmails}
            outreachMap={outreachMap}
            selectedSheetId={selectedSheetId}
            onChangeSheetId={setSelectedSheetId}
            globalSearchQuery={searchQuery}
            selectedMediaType={selectedMediaType}
            selectedTier={selectedTier}
            onInspectPublisher={handleInspectPublisher}
            onOpenOutreach={(pub, st) => {
              setActiveOutreachBonusCtx(null);
              setActiveOutreachContextSegment(null);
              setActiveOutreach3MStatus(st);
              setActiveOutreachPub(pub);
            }}
            onSaveEmail={handleSaveEmail}
            onSaveOutreachBatch={handleMarkContactedBatch}
          />
        )}

        {activeTab === 'sheets' && (
          <SheetsManagerView
            sheets={sheets}
            onSyncSheet={(id) => syncSheetList([id])}
            onRemoveSheet={handleRemoveSheet}
            onUpdateSheetMeta={handleUpdateSheetMeta}
            onOpenAddSheet={() => setIsAddSheetOpen(true)}
            onExportBackup={handleExportBackup}
            onImportBackupFile={handleImportBackupFile}
          />
        )}

        {activeTab === 'publisher' && inspectedPublisher && (
          <PublisherDetailView
            publisher={inspectedPublisher}
            allPublishers={fullHistoryInsights}
            outreachRecord={outreachMap[inspectedPublisher.uid]}
            customEmail={customEmails[inspectedPublisher.uid]}
            onBack={handleClosePublisherTab}
            onSelectPublisher={handleInspectPublisher}
            onOpenOutreach={handleOpenStandardOutreach}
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
        threeMonthStatus={activeOutreach3MStatus}
        bonusContext={activeOutreachBonusCtx}
        contextSegment={activeOutreachContextSegment}
        outreachRecord={
          activeOutreachPub ? outreachMap[activeOutreachPub.uid] : undefined
        }
        customEmail={
          activeOutreachPub ? customEmails[activeOutreachPub.uid] : undefined
        }
        onSaveEmail={handleSaveEmail}
        onMarkContacted={handleMarkContacted}
        onInspectPublisher={handleInspectPublisher}
        onClose={() => {
          setActiveOutreachPub(null);
          setActiveOutreach3MStatus(null);
          setActiveOutreachBonusCtx(null);
          setActiveOutreachContextSegment(null);
        }}
      />

      <ExcelExportModal
        isOpen={isGlobalExportOpen}
        onClose={() => setIsGlobalExportOpen(false)}
        allPublishers={fullHistoryInsights}
        availableMonths={allAvailableMonths}
        activeMonthKeys={activeMonthKeys}
        activeNetwork={selectedNetwork}
        activeRegion={selectedRegion}
        activeSheetId={selectedSheetId}
        activeMediaType={selectedMediaType}
        activeTier={selectedTier}
        activeSearchQuery={searchQuery}
        availableMediaTypes={availableMediaTypes}
        outreachMap={outreachMap}
        customEmails={customEmails}
        defaultSegment={
          activeTab === 'queue' &&
          (activeSegment === 'dropped' ||
            activeSegment === 'high_clicks' ||
            activeSegment === 'top' ||
            activeSegment === 'rising' ||
            activeSegment === 'consistent' ||
            activeSegment === 'all')
            ? activeSegment
            : 'all'
        }
      />

      <QuickGuideModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
      />
    </div>
  );
}
