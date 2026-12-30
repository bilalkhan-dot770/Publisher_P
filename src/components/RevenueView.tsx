import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowDown,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Calendar,
  ChevronDown,
  FileSpreadsheet,
  Mail,
  Minus,
  Search,
} from 'lucide-react';
import {
  FxRatesConfig,
  LinkedSheet,
  PublisherInsight,
} from '../types/affiliate';
import { formatCurrency, formatInt } from '../utils/analyzer';
import { compareNullableNumber, compareNullableString } from '../utils/dateFormat';
import { DEFAULT_FX_RATES, getRateToUsd } from './UsdSummaryView';

interface RevenueViewProps {
  sheets: LinkedSheet[];
  insights: PublisherInsight[];
  fxRates?: FxRatesConfig;
  customEmails?: Record<string, string>;
  onInspectPublisher: (pub: PublisherInsight) => void;
  onOpenOutreach: (pub: PublisherInsight) => void;
  onOpenAddSheet: () => void;
}

type RevenueTab = 'monthly' | 'sheets' | 'regions' | 'publishers';
type MonthlyViewMode = 'trend' | 'sheet_matrix';
type EntityFilter = 'all' | 'up' | 'down' | 'no_data';
type PublisherFilter =
  | 'all_active'
  | 'increased'
  | 'decreased'
  | 'new'
  | 'stopped';
type EntitySortField =
  | 'name'
  | 'compareUsd'
  | 'selectedUsd'
  | 'deltaUsd'
  | 'changePct'
  | 'pubsDown';
type PublisherSortField =
  | 'name'
  | 'compareUsd'
  | 'selectedUsd'
  | 'deltaUsd'
  | 'changePct'
  | 'mediaType';

type ChangeStatus = 'up' | 'down' | 'flat' | 'new' | 'stopped' | 'no_data';

interface SheetMonthTotals {
  monthKey: string;
  monthLabel: string;
  revenue: number;
  commission: number;
  clicks: number;
  transactions: number;
}

interface SheetComparisonRow {
  sheetId: string;
  sheetName: string;
  network: string;
  region: string;
  currency: string;
  rate: number;
  hasSelectedData: boolean;
  hasCompareData: boolean;
  selectedNative: number;
  compareNative: number;
  deltaNative: number;
  selectedUsd: number;
  compareUsd: number;
  deltaUsd: number;
  changePct: number | null;
  selectedOrders: number;
  compareOrders: number;
  selectedClicks: number;
  compareClicks: number;
  status: ChangeStatus;
  pubsIncreased: number;
  pubsDecreased: number;
  pubsNew: number;
  pubsStopped: number;
}

interface RegionComparisonRow {
  region: string;
  sheetIds: string[];
  sheetNames: string[];
  networks: string[];
  singleCurrency: string | null;
  totalSheets: number;
  sheetsWithSelectedData: number;
  sheetsWithCompareData: number;
  selectedNative: number;
  compareNative: number;
  selectedUsd: number;
  compareUsd: number;
  deltaUsd: number;
  changePct: number | null;
  selectedOrders: number;
  selectedClicks: number;
  status: ChangeStatus;
  pubsIncreased: number;
  pubsDecreased: number;
  pubsNew: number;
  pubsStopped: number;
}

interface PublisherComparisonRow {
  uid: string;
  sheetId: string;
  sheetName: string;
  network: string;
  region: string;
  currency: string;
  publisherKey: string;
  publisherName: string;
  publisherId?: string;
  mediaType?: string;
  email?: string;
  hasSelectedSheetData: boolean;
  selectedNative: number;
  compareNative: number;
  deltaNative: number;
  selectedUsd: number;
  compareUsd: number;
  deltaUsd: number;
  changePct: number | null;
  selectedOrders: number;
  compareOrders: number;
  selectedClicks: number;
  compareClicks: number;
  status: 'increased' | 'decreased' | 'new' | 'stopped' | 'flat';
  insight?: PublisherInsight;
}

interface OverallMonthRow {
  monthKey: string;
  monthLabel: string;
  totalUsd: number;
  nativeTotal: number | null;
  nativeCurrency: string | null;
  commissionUsd: number;
  clicks: number;
  orders: number;
  activeSheets: number;
  regionsCount: number;
  prevTotalUsd: number | null;
  momDeltaUsd: number | null;
  momPct: number | null;
  sheetsUp: number;
  sheetsDown: number;
  status: 'up' | 'down' | 'flat' | 'first';
}

function shortMonthLabel(label: string): string {
  return label.replace(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{4})$/, '$1 $2');
}

function formatSignedUsd(value: number): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (value > 0.004) return `+$${formatted}`;
  if (value < -0.004) return `-$${formatted}`;
  return `$0.00`;
}

function formatSignedCurrency(value: number, currency: string): string {
  if (value > 0.004) return `+${formatCurrency(value, currency)}`;
  if (value < -0.004) return `-${formatCurrency(Math.abs(value), currency)}`;
  return formatCurrency(0, currency);
}

function formatSignedPct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

function buildSheetMonthlyMap(
  sheet: LinkedSheet
): Map<string, SheetMonthTotals> {
  const map = new Map<string, SheetMonthTotals>();

  for (const r of sheet.summaryRows || []) {
    if (
      r.totalRevenue === 0 &&
      r.totalCommission === 0 &&
      r.totalClicks === 0 &&
      r.transactions === 0
    ) {
      continue;
    }
    const existing = map.get(r.monthKey);
    if (!existing) {
      map.set(r.monthKey, {
        monthKey: r.monthKey,
        monthLabel: r.monthLabel,
        revenue: r.totalRevenue,
        commission: r.totalCommission,
        clicks: r.totalClicks,
        transactions: r.transactions,
      });
    } else {
      existing.revenue += r.totalRevenue;
      existing.commission += r.totalCommission;
      existing.clicks += r.totalClicks;
      existing.transactions += r.transactions;
    }
  }

  // Fallback per month from publisherRows when summaryRows doesn't include that month
  const pubFallback = new Map<string, SheetMonthTotals>();
  for (const p of sheet.publisherRows || []) {
    if (
      p.revenue === 0 &&
      p.commission === 0 &&
      p.clicks === 0 &&
      p.transactions === 0
    ) {
      continue;
    }
    if (map.has(p.monthKey)) continue;
    const existing = pubFallback.get(p.monthKey);
    if (!existing) {
      pubFallback.set(p.monthKey, {
        monthKey: p.monthKey,
        monthLabel: p.monthLabel,
        revenue: p.revenue,
        commission: p.commission,
        clicks: p.clicks,
        transactions: p.transactions,
      });
    } else {
      existing.revenue += p.revenue;
      existing.commission += p.commission;
      existing.clicks += p.clicks;
      existing.transactions += p.transactions;
    }
  }

  for (const [k, v] of pubFallback.entries()) {
    map.set(k, v);
  }

  return map;
}

function getCurrencyNumFmt(currency: string): string {
  const c = currency.trim().toUpperCase();
  if (c === '€' || c === 'EUR') return '"€"#,##0.00';
  if (c === 'PLN' || c === 'ZŁ' || c === 'ZL') return '#,##0.00" PLN"';
  if (c === '£' || c === 'GBP') return '"£"#,##0.00';
  if (c === 'C$' || c === 'CAD') return '"C$"#,##0.00';
  return '"$"#,##0.00';
}

function getStatusLabel(status: ChangeStatus): string {
  switch (status) {
    case 'up':
      return 'Up';
    case 'down':
      return 'Down';
    case 'new':
      return 'New';
    case 'stopped':
      return 'Stopped';
    case 'flat':
      return 'Flat';
    case 'no_data':
      return 'No data';
  }
}

export const RevenueView: React.FC<RevenueViewProps> = ({
  sheets,
  insights,
  fxRates = DEFAULT_FX_RATES,
  customEmails = {},
  onInspectPublisher,
  onOpenOutreach,
  onOpenAddSheet,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<RevenueTab>('monthly');
  const [monthlyViewMode, setMonthlyViewMode] =
    useState<MonthlyViewMode>('trend');
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('');
  const [compareMonthKey, setCompareMonthKey] = useState<string>('');
  const [filterMonthKeys, setFilterMonthKeys] = useState<string[]>([]);
  const [isMonthFilterOpen, setIsMonthFilterOpen] = useState<boolean>(false);
  const monthFilterRef = useRef<HTMLDivElement>(null);
  const [selectedRegionScope, setSelectedRegionScope] = useState<string>('all');
  const [selectedSheetScope, setSelectedSheetScope] = useState<string>('all');

  const [sheetFilter, setSheetFilter] = useState<EntityFilter>('all');
  const [regionFilter, setRegionFilter] = useState<EntityFilter>('all');
  const [sheetSortField, setSheetSortField] =
    useState<EntitySortField>('deltaUsd');
  const [sheetSortDir, setSheetSortDir] = useState<'asc' | 'desc'>('asc');
  const [regionSortField, setRegionSortField] =
    useState<EntitySortField>('deltaUsd');
  const [regionSortDir, setRegionSortDir] = useState<'asc' | 'desc'>('asc');

  const [pubFilter, setPubFilter] = useState<PublisherFilter>('all_active');
  const [pubSearch, setPubSearch] = useState<string>('');
  const [pubSortField, setPubSortField] =
    useState<PublisherSortField>('deltaUsd');
  const [pubSortDir, setPubSortDir] = useState<'asc' | 'desc'>('desc');
  const [pubVisibleCount, setPubVisibleCount] = useState<number>(100);

  useEffect(() => {
    if (!isMonthFilterOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        monthFilterRef.current &&
        !monthFilterRef.current.contains(e.target as Node)
      ) {
        setIsMonthFilterOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isMonthFilterOpen]);

  // Pre-compute per-sheet monthly maps once
  const sheetMonthlyData = useMemo(() => {
    const bySheet = new Map<string, Map<string, SheetMonthTotals>>();
    const monthLabels = new Map<string, string>();
    for (const s of sheets) {
      const m = buildSheetMonthlyMap(s);
      bySheet.set(s.id, m);
      for (const [k, v] of m.entries()) {
        if (!monthLabels.has(k)) {
          monthLabels.set(k, v.monthLabel);
        }
      }
    }
    const availableMonths = Array.from(monthLabels.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([monthKey, monthLabel]) => ({ monthKey, monthLabel }));
    return { bySheet, availableMonths, monthLabels };
  }, [sheets]);

  const { availableMonths, bySheet: sheetMonthMaps, monthLabels } =
    sheetMonthlyData;

  // Global Region / Sheet scope inside Monthly Revenue (drives KPIs, bar chart, monthly table, matrix, By Sheet, By Region & Export)
  const scopedSheets = useMemo(() => {
    return sheets.filter((s) => {
      if (
        selectedRegionScope !== 'all' &&
        (s.region || 'Global') !== selectedRegionScope
      ) {
        return false;
      }
      if (selectedSheetScope !== 'all' && s.id !== selectedSheetScope) {
        return false;
      }
      return true;
    });
  }, [sheets, selectedRegionScope, selectedSheetScope]);

  const singleScopedSheet =
    scopedSheets.length === 1 ? scopedSheets[0] : null;
  const isScopeFiltered =
    selectedRegionScope !== 'all' || selectedSheetScope !== 'all';

  // Reset invalid sheet selection if parent region changed
  useEffect(() => {
    if (
      selectedSheetScope !== 'all' &&
      !sheets.some(
        (s) =>
          s.id === selectedSheetScope &&
          (selectedRegionScope === 'all' ||
            (s.region || 'Global') === selectedRegionScope)
      )
    ) {
      setSelectedSheetScope('all');
    }
  }, [sheets, selectedRegionScope, selectedSheetScope]);

  // Initialize selected & compare months cleanly
  useEffect(() => {
    if (availableMonths.length === 0) return;
    const keys = availableMonths.map((m) => m.monthKey);
    let nextSelected = selectedMonthKey;
    if (!nextSelected || !keys.includes(nextSelected)) {
      nextSelected = keys[keys.length - 1];
      setSelectedMonthKey(nextSelected);
    }
    if (!compareMonthKey || !keys.includes(compareMonthKey) || compareMonthKey === nextSelected) {
      const idx = keys.indexOf(nextSelected);
      if (idx > 0) {
        setCompareMonthKey(keys[idx - 1]);
      } else if (keys.length > 1) {
        setCompareMonthKey(keys[0]);
      } else {
        setCompareMonthKey('');
      }
    }
  }, [availableMonths, selectedMonthKey, compareMonthKey]);

  const insightByUid = useMemo(() => {
    const map = new Map<string, PublisherInsight>();
    for (const p of insights) {
      map.set(p.uid, p);
    }
    return map;
  }, [insights]);

  const selectedMonthLabel =
    monthLabels.get(selectedMonthKey) || selectedMonthKey || 'Selected';
  const compareMonthLabel =
    monthLabels.get(compareMonthKey) || compareMonthKey || 'Previous';
  const shortSelected = shortMonthLabel(selectedMonthLabel);
  const shortCompare = shortMonthLabel(compareMonthLabel);

  // Check if same month last year exists
  const yoyMonthKey = useMemo(() => {
    if (!selectedMonthKey) return null;
    const [y, m] = selectedMonthKey.split('-');
    const prevKey = `${Number(y) - 1}-${m}`;
    return monthLabels.has(prevKey) ? prevKey : null;
  }, [selectedMonthKey, monthLabels]);

  const prevMonthKey = useMemo(() => {
    if (!selectedMonthKey) return null;
    const idx = availableMonths.findIndex((m) => m.monthKey === selectedMonthKey);
    return idx > 0 ? availableMonths[idx - 1].monthKey : null;
  }, [selectedMonthKey, availableMonths]);

  const availableYears = useMemo(() => {
    return Array.from(
      new Set(availableMonths.map((m) => m.monthKey.slice(0, 4)))
    )
      .sort()
      .reverse();
  }, [availableMonths]);

  const validFilterMonthKeys = useMemo(() => {
    if (filterMonthKeys.length === 0) return [];
    const availableSet = new Set(availableMonths.map((m) => m.monthKey));
    return filterMonthKeys.filter((k) => availableSet.has(k)).sort();
  }, [filterMonthKeys, availableMonths]);

  const activeFilterMonthKeys = useMemo(() => {
    if (validFilterMonthKeys.length > 0) return validFilterMonthKeys;
    return availableMonths.map((m) => m.monthKey);
  }, [validFilterMonthKeys, availableMonths]);

  const isDateFiltered =
    validFilterMonthKeys.length > 0 &&
    validFilterMonthKeys.length < availableMonths.length;

  const monthFilterLabel = useMemo(() => {
    if (!isDateFiltered) return `All Months (${availableMonths.length})`;
    if (validFilterMonthKeys.length === 1) {
      return shortMonthLabel(
        monthLabels.get(validFilterMonthKeys[0]) || validFilterMonthKeys[0]
      );
    }
    if (validFilterMonthKeys.length <= 2) {
      return validFilterMonthKeys
        .map((k) => shortMonthLabel(monthLabels.get(k) || k))
        .join(', ');
    }
    return `${validFilterMonthKeys.length} months selected`;
  }, [isDateFiltered, availableMonths.length, validFilterMonthKeys, monthLabels]);

  const applyMonthFilterSelection = (nextKeys: string[]) => {
    const sorted = Array.from(new Set(nextKeys)).sort();
    setFilterMonthKeys(sorted);
    if (sorted.length > 0) {
      const latestPicked = sorted[sorted.length - 1];
      setSelectedMonthKey(latestPicked);
      if (sorted.length >= 2) {
        setCompareMonthKey(sorted[sorted.length - 2]);
      } else {
        const idx = availableMonths.findIndex(
          (m) => m.monthKey === latestPicked
        );
        if (idx > 0) {
          setCompareMonthKey(availableMonths[idx - 1].monthKey);
        }
      }
    }
  };

  const toggleFilterMonth = (monthKey: string) => {
    const current =
      validFilterMonthKeys.length > 0 ? [...validFilterMonthKeys] : [];
    const next = current.includes(monthKey)
      ? current.filter((k) => k !== monthKey)
      : [...current, monthKey];
    applyMonthFilterSelection(next);
  };

  // Overall Monthly totals across scopedSheets (All Sheets, Region, or a single Sheet!)
  const overallMonthlyRows = useMemo<OverallMonthRow[]>(() => {
    const rows: OverallMonthRow[] = [];
    const targetSheets = scopedSheets;
    const singleCur =
      targetSheets.length === 1 ? targetSheets[0].currency : null;
    for (let i = 0; i < availableMonths.length; i++) {
      const { monthKey, monthLabel } = availableMonths[i];
      let totalUsd = 0;
      let nativeTotal = 0;
      let commissionUsd = 0;
      let clicks = 0;
      let orders = 0;
      let activeSheets = 0;
      const regions = new Set<string>();
      let sheetsUp = 0;
      let sheetsDown = 0;

      const prevKey = i > 0 ? availableMonths[i - 1].monthKey : null;

      for (const s of targetSheets) {
        const rate = getRateToUsd(s.currency, fxRates);
        const sMap = sheetMonthMaps.get(s.id);
        const cur = sMap?.get(monthKey);
        const prev = prevKey ? sMap?.get(prevKey) : undefined;
        if (cur) {
          totalUsd += cur.revenue * rate;
          nativeTotal += cur.revenue;
          commissionUsd += cur.commission * rate;
          clicks += cur.clicks;
          orders += cur.transactions;
          activeSheets += 1;
          regions.add(s.region || 'Global');
        }
        if (cur && prev && prev.revenue > 0) {
          const diff = cur.revenue - prev.revenue;
          if (diff > 0.01) sheetsUp += 1;
          else if (diff < -0.01) sheetsDown += 1;
        }
      }

      const prevTotalUsd = i > 0 ? rows[i - 1].totalUsd : null;
      const momDeltaUsd = prevTotalUsd !== null ? totalUsd - prevTotalUsd : null;
      const momPct =
        prevTotalUsd !== null && prevTotalUsd > 0
          ? Number((((totalUsd - prevTotalUsd) / prevTotalUsd) * 100).toFixed(1))
          : null;
      const status: OverallMonthRow['status'] =
        prevTotalUsd === null
          ? 'first'
          : Math.abs(momDeltaUsd || 0) < 0.01
            ? 'flat'
            : (momDeltaUsd || 0) > 0
              ? 'up'
              : 'down';

      rows.push({
        monthKey,
        monthLabel,
        totalUsd,
        nativeTotal: singleCur ? nativeTotal : null,
        nativeCurrency: singleCur,
        commissionUsd,
        clicks,
        orders,
        activeSheets,
        regionsCount: regions.size,
        prevTotalUsd,
        momDeltaUsd,
        momPct,
        sheetsUp,
        sheetsDown,
        status,
      });
    }
    return rows;
  }, [availableMonths, scopedSheets, sheetMonthMaps, fxRates]);

  // All publisher comparisons across ALL sheets for selectedMonthKey vs compareMonthKey
  const allPublisherRows = useMemo<PublisherComparisonRow[]>(() => {
    if (!selectedMonthKey) return [];
    const results: PublisherComparisonRow[] = [];

    for (const s of sheets) {
      const sMap = sheetMonthMaps.get(s.id);
      const hasSelectedSheetData = Boolean(sMap?.has(selectedMonthKey));
      const rate = getRateToUsd(s.currency, fxRates);

      const pubAgg = new Map<
        string,
        {
          publisherKey: string;
          publisherName: string;
          publisherId?: string;
          mediaType?: string;
          email?: string;
          selRev: number;
          cmpRev: number;
          selOrd: number;
          cmpOrd: number;
          selClk: number;
          cmpClk: number;
        }
      >();

      for (const r of s.publisherRows || []) {
        if (r.monthKey !== selectedMonthKey && r.monthKey !== compareMonthKey) {
          continue;
        }
        const key = r.publisherKey || r.publisherName.trim().toLowerCase();
        const existing = pubAgg.get(key) || {
          publisherKey: key,
          publisherName: r.publisherName,
          publisherId: r.publisherId,
          mediaType: r.mediaType,
          email: r.email,
          selRev: 0,
          cmpRev: 0,
          selOrd: 0,
          cmpOrd: 0,
          selClk: 0,
          cmpClk: 0,
        };
        if (!existing.publisherId && r.publisherId) existing.publisherId = r.publisherId;
        if (!existing.mediaType && r.mediaType) existing.mediaType = r.mediaType;
        if (!existing.email && r.email) existing.email = r.email;
        if (r.monthKey === selectedMonthKey) {
          existing.selRev += r.revenue;
          existing.selOrd += r.transactions;
          existing.selClk += r.clicks;
        }
        if (r.monthKey === compareMonthKey) {
          existing.cmpRev += r.revenue;
          existing.cmpOrd += r.transactions;
          existing.cmpClk += r.clicks;
        }
        pubAgg.set(key, existing);
      }

      for (const p of pubAgg.values()) {
        if (p.selRev <= 0 && p.cmpRev <= 0) continue;
        const uid = `${s.id}::${p.publisherKey}`;
        const insight = insightByUid.get(uid);
        const deltaNative = p.selRev - p.cmpRev;
        const selectedUsd = p.selRev * rate;
        const compareUsd = p.cmpRev * rate;
        const deltaUsd = deltaNative * rate;
        const changePct =
          p.cmpRev > 0
            ? Number((((p.selRev - p.cmpRev) / p.cmpRev) * 100).toFixed(1))
            : null;

        let status: PublisherComparisonRow['status'];
        if (p.cmpRev <= 0 && p.selRev > 0) status = 'new';
        else if (p.selRev <= 0 && p.cmpRev > 0) status = 'stopped';
        else if (Math.abs(deltaNative) < 0.01) status = 'flat';
        else if (deltaNative > 0) status = 'increased';
        else status = 'decreased';

        results.push({
          uid,
          sheetId: s.id,
          sheetName: s.name,
          network: s.network,
          region: s.region,
          currency: s.currency,
          publisherKey: p.publisherKey,
          publisherName: insight?.publisherName || p.publisherName,
          publisherId: insight?.publisherId || p.publisherId,
          mediaType: insight?.mediaType || p.mediaType,
          email: customEmails[uid] || insight?.email || p.email,
          hasSelectedSheetData,
          selectedNative: p.selRev,
          compareNative: p.cmpRev,
          deltaNative,
          selectedUsd,
          compareUsd,
          deltaUsd,
          changePct,
          selectedOrders: p.selOrd,
          compareOrders: p.cmpOrd,
          selectedClicks: p.selClk,
          compareClicks: p.cmpClk,
          status,
          insight,
        });
      }
    }

    return results;
  }, [
    sheets,
    sheetMonthMaps,
    selectedMonthKey,
    compareMonthKey,
    fxRates,
    insightByUid,
    customEmails,
  ]);

  // Per-sheet comparison summary
  const sheetRows = useMemo<SheetComparisonRow[]>(() => {
    const pubCountBySheet = new Map<
      string,
      { inc: number; dec: number; neu: number; stop: number }
    >();
    for (const p of allPublisherRows) {
      if (!p.hasSelectedSheetData) continue;
      const cur = pubCountBySheet.get(p.sheetId) || {
        inc: 0,
        dec: 0,
        neu: 0,
        stop: 0,
      };
      if (p.status === 'new') {
        cur.inc += 1;
        cur.neu += 1;
      } else if (p.status === 'increased') {
        cur.inc += 1;
      } else if (p.status === 'stopped') {
        cur.dec += 1;
        cur.stop += 1;
      } else if (p.status === 'decreased') {
        cur.dec += 1;
      }
      pubCountBySheet.set(p.sheetId, cur);
    }

    return sheets.map((s) => {
      const sMap = sheetMonthMaps.get(s.id);
      const sel = sMap?.get(selectedMonthKey);
      const cmp = compareMonthKey ? sMap?.get(compareMonthKey) : undefined;
      const hasSelectedData = Boolean(sel);
      const hasCompareData = Boolean(cmp);
      const rate = getRateToUsd(s.currency, fxRates);
      const selectedNative = sel?.revenue ?? 0;
      const compareNative = cmp?.revenue ?? 0;
      const deltaNative = selectedNative - compareNative;
      const selectedUsd = selectedNative * rate;
      const compareUsd = compareNative * rate;
      const deltaUsd = selectedUsd - compareUsd;
      const changePct =
        hasSelectedData && hasCompareData && compareNative > 0
          ? Number((((selectedNative - compareNative) / compareNative) * 100).toFixed(1))
          : null;

      let status: ChangeStatus;
      if (!hasSelectedData) {
        status = 'no_data';
      } else if (!hasCompareData || compareNative <= 0) {
        status = selectedNative > 0 ? 'new' : 'flat';
      } else if (selectedNative <= 0) {
        status = 'stopped';
      } else if (Math.abs(deltaNative) < 0.01) {
        status = 'flat';
      } else if (deltaNative > 0) {
        status = 'up';
      } else {
        status = 'down';
      }

      const pc = pubCountBySheet.get(s.id) || {
        inc: 0,
        dec: 0,
        neu: 0,
        stop: 0,
      };

      return {
        sheetId: s.id,
        sheetName: s.name,
        network: s.network,
        region: s.region,
        currency: s.currency,
        rate,
        hasSelectedData,
        hasCompareData,
        selectedNative,
        compareNative,
        deltaNative,
        selectedUsd,
        compareUsd,
        deltaUsd,
        changePct,
        selectedOrders: sel?.transactions ?? 0,
        compareOrders: cmp?.transactions ?? 0,
        selectedClicks: sel?.clicks ?? 0,
        compareClicks: cmp?.clicks ?? 0,
        status,
        pubsIncreased: pc.inc,
        pubsDecreased: pc.dec,
        pubsNew: pc.neu,
        pubsStopped: pc.stop,
      };
    });
  }, [sheets, sheetMonthMaps, selectedMonthKey, compareMonthKey, fxRates, allPublisherRows]);

  // Per-region comparison summary
  const regionRows = useMemo<RegionComparisonRow[]>(() => {
    const map = new Map<
      string,
      {
        region: string;
        sheetIds: string[];
        sheetNames: string[];
        networks: Set<string>;
        currencies: Set<string>;
        sheetsWithSelectedData: number;
        sheetsWithCompareData: number;
        selectedNative: number;
        compareNative: number;
        selectedUsd: number;
        compareUsd: number;
        selectedOrders: number;
        selectedClicks: number;
        pubsIncreased: number;
        pubsDecreased: number;
        pubsNew: number;
        pubsStopped: number;
      }
    >();

    for (const s of sheetRows) {
      const reg = s.region || 'Global';
      const entry = map.get(reg) || {
        region: reg,
        sheetIds: [],
        sheetNames: [],
        networks: new Set<string>(),
        currencies: new Set<string>(),
        sheetsWithSelectedData: 0,
        sheetsWithCompareData: 0,
        selectedNative: 0,
        compareNative: 0,
        selectedUsd: 0,
        compareUsd: 0,
        selectedOrders: 0,
        selectedClicks: 0,
        pubsIncreased: 0,
        pubsDecreased: 0,
        pubsNew: 0,
        pubsStopped: 0,
      };
      entry.sheetIds.push(s.sheetId);
      entry.sheetNames.push(s.sheetName);
      entry.networks.add(s.network);
      entry.currencies.add(s.currency);
      if (s.hasSelectedData) entry.sheetsWithSelectedData += 1;
      if (s.hasCompareData) entry.sheetsWithCompareData += 1;
      entry.selectedNative += s.selectedNative;
      entry.compareNative += s.compareNative;
      entry.selectedUsd += s.selectedUsd;
      entry.compareUsd += s.compareUsd;
      entry.selectedOrders += s.selectedOrders;
      entry.selectedClicks += s.selectedClicks;
      entry.pubsIncreased += s.pubsIncreased;
      entry.pubsDecreased += s.pubsDecreased;
      entry.pubsNew += s.pubsNew;
      entry.pubsStopped += s.pubsStopped;
      map.set(reg, entry);
    }

    return Array.from(map.values()).map((r) => {
      const deltaUsd = r.selectedUsd - r.compareUsd;
      const changePct =
        r.sheetsWithSelectedData > 0 && r.compareUsd > 0
          ? Number(((deltaUsd / r.compareUsd) * 100).toFixed(1))
          : null;
      let status: ChangeStatus;
      if (r.sheetsWithSelectedData === 0) {
        status = 'no_data';
      } else if (r.compareUsd <= 0) {
        status = r.selectedUsd > 0 ? 'new' : 'flat';
      } else if (r.selectedUsd <= 0) {
        status = 'stopped';
      } else if (Math.abs(deltaUsd) < 0.01) {
        status = 'flat';
      } else if (deltaUsd > 0) {
        status = 'up';
      } else {
        status = 'down';
      }

      return {
        region: r.region,
        sheetIds: r.sheetIds,
        sheetNames: r.sheetNames,
        networks: Array.from(r.networks).sort(),
        singleCurrency: r.currencies.size === 1 ? Array.from(r.currencies)[0] : null,
        totalSheets: r.sheetIds.length,
        sheetsWithSelectedData: r.sheetsWithSelectedData,
        sheetsWithCompareData: r.sheetsWithCompareData,
        selectedNative: r.selectedNative,
        compareNative: r.compareNative,
        selectedUsd: r.selectedUsd,
        compareUsd: r.compareUsd,
        deltaUsd,
        changePct,
        selectedOrders: r.selectedOrders,
        selectedClicks: r.selectedClicks,
        status,
        pubsIncreased: r.pubsIncreased,
        pubsDecreased: r.pubsDecreased,
        pubsNew: r.pubsNew,
        pubsStopped: r.pubsStopped,
      };
    });
  }, [sheetRows]);

  // Overall KPI metrics for Selected vs Compare month
  const kpiSummary = useMemo(() => {
    let selectedUsd = 0;
    let compareUsd = 0;
    let sheetsUp = 0;
    let sheetsDown = 0;
    let sheetsNoData = 0;
    let regionsUp = 0;
    let regionsDown = 0;
    let pubsInc = 0;
    let pubsDec = 0;
    let pubsNew = 0;
    let pubsStop = 0;

    const scopedIds = new Set(scopedSheets.map((s) => s.id));
    const scopedSheetRows = sheetRows.filter((s) => scopedIds.has(s.sheetId));
    const scopedRegionNames = new Set(
      scopedSheets.map((s) => s.region || 'Global')
    );
    const scopedRegionRows = regionRows.filter((r) =>
      scopedRegionNames.has(r.region)
    );

    for (const s of scopedSheetRows) {
      selectedUsd += s.selectedUsd;
      compareUsd += s.compareUsd;
      if (s.status === 'up' || s.status === 'new') sheetsUp += 1;
      else if (s.status === 'down' || s.status === 'stopped') sheetsDown += 1;
      else if (s.status === 'no_data') sheetsNoData += 1;
      pubsInc += s.pubsIncreased;
      pubsDec += s.pubsDecreased;
      pubsNew += s.pubsNew;
      pubsStop += s.pubsStopped;
    }

    for (const r of scopedRegionRows) {
      if (r.status === 'up' || r.status === 'new') regionsUp += 1;
      else if (r.status === 'down' || r.status === 'stopped') regionsDown += 1;
    }

    const deltaUsd = selectedUsd - compareUsd;
    const changePct =
      compareUsd > 0 ? Number(((deltaUsd / compareUsd) * 100).toFixed(1)) : null;

    return {
      selectedUsd,
      compareUsd,
      deltaUsd,
      changePct,
      sheetsUp,
      sheetsDown,
      sheetsNoData,
      regionsUp,
      regionsDown,
      pubsInc,
      pubsDec,
      pubsNew,
      pubsStop,
      activeSheetsCount: scopedSheetRows.filter((s) => s.hasSelectedData).length,
      compareSheetsCount: scopedSheetRows.filter((s) => s.hasCompareData).length,
    };
  }, [sheetRows, regionRows, scopedSheets]);

  // Sorted & filtered Sheet rows
  const filteredSheetRows = useMemo(() => {
    const scopedIds = new Set(scopedSheets.map((s) => s.id));
    const filtered = sheetRows.filter((s) => {
      if (!scopedIds.has(s.sheetId)) return false;
      if (sheetFilter === 'up') return s.status === 'up' || s.status === 'new';
      if (sheetFilter === 'down') return s.status === 'down' || s.status === 'stopped';
      if (sheetFilter === 'no_data') return s.status === 'no_data';
      return true;
    });
    const mult = sheetSortDir === 'desc' ? -1 : 1;
    return [...filtered].sort((a, b) => {
      let diff = 0;
      if (sheetSortField === 'name') {
        return compareNullableString(a.sheetName, b.sheetName, sheetSortDir);
      } else if (sheetSortField === 'compareUsd') {
        diff = a.compareUsd - b.compareUsd;
      } else if (sheetSortField === 'selectedUsd') {
        diff = a.selectedUsd - b.selectedUsd;
      } else if (sheetSortField === 'deltaUsd') {
        diff = a.deltaUsd - b.deltaUsd;
      } else if (sheetSortField === 'changePct') {
        const cmp = compareNullableNumber(a.changePct, b.changePct, sheetSortDir);
        if (cmp !== 0) return cmp;
        return b.selectedUsd - a.selectedUsd;
      } else if (sheetSortField === 'pubsDown') {
        diff = a.pubsDecreased - b.pubsDecreased;
      }
      if (diff !== 0) return diff * mult;
      return b.selectedUsd - a.selectedUsd;
    });
  }, [sheetRows, scopedSheets, sheetFilter, sheetSortField, sheetSortDir]);

  // Sorted & filtered Region rows
  const filteredRegionRows = useMemo(() => {
    const filtered = regionRows.filter((r) => {
      if (
        selectedRegionScope !== 'all' &&
        r.region !== selectedRegionScope
      ) {
        return false;
      }
      if (regionFilter === 'up') return r.status === 'up' || r.status === 'new';
      if (regionFilter === 'down') return r.status === 'down' || r.status === 'stopped';
      if (regionFilter === 'no_data') return r.status === 'no_data';
      return true;
    });
    const mult = regionSortDir === 'desc' ? -1 : 1;
    return [...filtered].sort((a, b) => {
      let diff = 0;
      if (regionSortField === 'name') {
        return compareNullableString(a.region, b.region, regionSortDir);
      } else if (regionSortField === 'compareUsd') {
        diff = a.compareUsd - b.compareUsd;
      } else if (regionSortField === 'selectedUsd') {
        diff = a.selectedUsd - b.selectedUsd;
      } else if (regionSortField === 'deltaUsd') {
        diff = a.deltaUsd - b.deltaUsd;
      } else if (regionSortField === 'changePct') {
        const cmp = compareNullableNumber(a.changePct, b.changePct, regionSortDir);
        if (cmp !== 0) return cmp;
        return b.selectedUsd - a.selectedUsd;
      } else if (regionSortField === 'pubsDown') {
        diff = a.pubsDecreased - b.pubsDecreased;
      }
      if (diff !== 0) return diff * mult;
      return b.selectedUsd - a.selectedUsd;
    });
  }, [regionRows, selectedRegionScope, regionFilter, regionSortField, regionSortDir]);

  // Scoped Publisher rows (by selected Region / Sheet + has data in selected month)
  const scopedPublisherBase = useMemo(() => {
    const q = pubSearch.trim().toLowerCase();
    return allPublisherRows.filter((p) => {
      if (selectedSheetScope !== 'all' && p.sheetId !== selectedSheetScope) {
        return false;
      }
      if (
        selectedRegionScope !== 'all' &&
        (p.region || 'Global') !== selectedRegionScope
      ) {
        return false;
      }
      if (!q) return true;
      return (
        p.publisherName.toLowerCase().includes(q) ||
        (p.publisherId && p.publisherId.toLowerCase().includes(q)) ||
        (p.mediaType && p.mediaType.toLowerCase().includes(q)) ||
        p.sheetName.toLowerCase().includes(q) ||
        p.region.toLowerCase().includes(q) ||
        p.network.toLowerCase().includes(q)
      );
    });
  }, [allPublisherRows, selectedSheetScope, selectedRegionScope, pubSearch]);

  const scopedPublisherCounts = useMemo(() => {
    let increased = 0;
    let decreased = 0;
    let newlyActive = 0;
    let stopped = 0;
    let selectedUsd = 0;
    let compareUsd = 0;
    let selectedNative = 0;
    let compareNative = 0;
    const currencies = new Set<string>();

    for (const p of scopedPublisherBase) {
      if (p.hasSelectedSheetData) {
        selectedUsd += p.selectedUsd;
        selectedNative += p.selectedNative;
      }
      compareUsd += p.compareUsd;
      compareNative += p.compareNative;
      currencies.add(p.currency);

      if (p.status === 'new') {
        newlyActive += 1;
        increased += 1;
      } else if (p.status === 'increased') {
        increased += 1;
      } else if (p.status === 'stopped') {
        stopped += 1;
        decreased += 1;
      } else if (p.status === 'decreased') {
        decreased += 1;
      }
    }

    return {
      allActive: scopedPublisherBase.length,
      increased,
      decreased,
      newlyActive,
      stopped,
      selectedUsd,
      compareUsd,
      deltaUsd: selectedUsd - compareUsd,
      changePct:
        compareUsd > 0
          ? Number((((selectedUsd - compareUsd) / compareUsd) * 100).toFixed(1))
          : null,
      singleCurrency: currencies.size === 1 ? Array.from(currencies)[0] : null,
      selectedNative,
      compareNative,
      deltaNative: selectedNative - compareNative,
    };
  }, [scopedPublisherBase]);

  const filteredPublisherRows = useMemo(() => {
    const filtered = scopedPublisherBase.filter((p) => {
      if (pubFilter === 'increased') {
        return p.status === 'increased' || p.status === 'new';
      }
      if (pubFilter === 'decreased') {
        return p.status === 'decreased' || p.status === 'stopped';
      }
      if (pubFilter === 'new') return p.status === 'new';
      if (pubFilter === 'stopped') return p.status === 'stopped';
      return true;
    });
    const mult = pubSortDir === 'desc' ? -1 : 1;
    return [...filtered].sort((a, b) => {
      let diff = 0;
      if (pubSortField === 'name') {
        return compareNullableString(a.publisherName, b.publisherName, pubSortDir);
      } else if (pubSortField === 'compareUsd') {
        diff = a.compareUsd - b.compareUsd;
      } else if (pubSortField === 'selectedUsd') {
        diff = a.selectedUsd - b.selectedUsd;
      } else if (pubSortField === 'deltaUsd') {
        diff = a.deltaUsd - b.deltaUsd;
      } else if (pubSortField === 'changePct') {
        const cmp = compareNullableNumber(a.changePct, b.changePct, pubSortDir);
        if (cmp !== 0) return cmp;
        return Math.abs(b.deltaUsd) - Math.abs(a.deltaUsd);
      } else if (pubSortField === 'mediaType') {
        const cmp = compareNullableString(a.mediaType, b.mediaType, pubSortDir);
        if (cmp !== 0) return cmp;
        diff = a.deltaUsd - b.deltaUsd;
      }
      if (diff !== 0) return diff * mult;
      return Math.abs(b.deltaUsd) - Math.abs(a.deltaUsd);
    });
  }, [scopedPublisherBase, pubFilter, pubSortField, pubSortDir]);

  const availableRegions = useMemo(() => {
    return Array.from(new Set(sheets.map((s) => s.region || 'Global'))).sort();
  }, [sheets]);

  const sheetsInSelectedRegion = useMemo(() => {
    if (selectedRegionScope === 'all') return sheets;
    return sheets.filter((s) => (s.region || 'Global') === selectedRegionScope);
  }, [sheets, selectedRegionScope]);

  // Notice if the scoped sheet doesn't have data for the selected month yet
  const selectedScopeMissingMonth = useMemo(() => {
    if (selectedSheetScope !== 'all') {
      const s = sheetRows.find((r) => r.sheetId === selectedSheetScope);
      return Boolean(s && !s.hasSelectedData);
    }
    if (selectedRegionScope !== 'all') {
      const r = regionRows.find((x) => x.region === selectedRegionScope);
      return Boolean(r && r.sheetsWithSelectedData === 0);
    }
    return false;
  }, [selectedSheetScope, selectedRegionScope, sheetRows, regionRows]);

  const activeScopeTitle = useMemo(() => {
    if (selectedSheetScope !== 'all') {
      const s = sheets.find((x) => x.id === selectedSheetScope);
      return s ? `${s.name} (${s.network} · ${s.region})` : 'Selected Sheet';
    }
    if (selectedRegionScope !== 'all') {
      return `Region: ${selectedRegionScope}`;
    }
    return 'All Sheets & Regions';
  }, [selectedSheetScope, selectedRegionScope, sheets]);

  const handleOpenSheetPublishers = (sheetId: string) => {
    const s = sheets.find((x) => x.id === sheetId);
    setSelectedRegionScope(s?.region || 'all');
    setSelectedSheetScope(sheetId);
    setPubFilter('all_active');
    setPubSortField('deltaUsd');
    setPubSortDir('asc');
    setPubVisibleCount(100);
    setActiveSubTab('publishers');
  };

  const handleOpenRegionPublishers = (region: string) => {
    setSelectedRegionScope(region);
    setSelectedSheetScope('all');
    setPubFilter('all_active');
    setPubSortField('deltaUsd');
    setPubSortDir('asc');
    setPubVisibleCount(100);
    setActiveSubTab('publishers');
  };

  const toggleEntitySort = (
    kind: 'sheet' | 'region',
    field: EntitySortField
  ) => {
    if (kind === 'sheet') {
      if (sheetSortField === field) {
        setSheetSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
      } else {
        setSheetSortField(field);
        setSheetSortDir(field === 'deltaUsd' ? 'asc' : 'desc');
      }
    } else {
      if (regionSortField === field) {
        setRegionSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
      } else {
        setRegionSortField(field);
        setRegionSortDir(field === 'deltaUsd' ? 'asc' : 'desc');
      }
    }
  };

  const togglePubSort = (field: PublisherSortField) => {
    setPubVisibleCount(100);
    if (pubSortField === field) {
      setPubSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setPubSortField(field);
      setPubSortDir(field === 'name' || field === 'mediaType' ? 'asc' : 'desc');
    }
  };

  const renderSortIcon = (
    activeField: string,
    field: string,
    dir: 'asc' | 'desc'
  ) => {
    if (activeField !== field) {
      return <ArrowUpDown className="w-3 h-3 text-slate-400" />;
    }
    return dir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-blue-700" />
    ) : (
      <ArrowUp className="w-3 h-3 text-blue-700" />
    );
  };

  const handleExportExcel = () => {
    const wb = XLSX.utils.book_new();
    const usdFmt = '"$"#,##0.00';
    const pctFmt = '+0.0%;-0.0%;0.0%';
    const intFmt = '#,##0';

    // Respect selected Month Filter across all sheets in the downloaded workbook
    const exportMonths = activeFilterMonthKeys.map((k) => ({
      monthKey: k,
      monthLabel: monthLabels.get(k) || k,
      shortLabel: shortMonthLabel(monthLabels.get(k) || k),
    }));
    const exportMonthSet = new Set(activeFilterMonthKeys);
    const filteredOverallForExport = overallMonthlyRows.filter((m) =>
      exportMonthSet.has(m.monthKey)
    );
    const exportMonthlyTotalUsd = filteredOverallForExport.reduce(
      (sum, m) => sum + m.totalUsd,
      0
    );
    const exportMonthlyOrders = filteredOverallForExport.reduce(
      (sum, m) => sum + m.orders,
      0
    );
    const exportMonthlyClicks = filteredOverallForExport.reduce(
      (sum, m) => sum + m.clicks,
      0
    );

    const filterLabelText = isDateFiltered
      ? exportMonths.map((m) => m.shortLabel).join(', ')
      : `All Months (${exportMonths.length})`;

    // Sheet 1: Overall Monthly (filtered to selected months + Total row)
    const mAoa: Array<Array<string | number>> = [
      ['Overall Monthly Revenue Trend (USD)'],
      [
        `Generated: ${new Date().toISOString().slice(0, 10)} | Selected Months: ${filterLabelText}`,
      ],
      [],
      [
        'Month',
        'Total Revenue (USD)',
        'Prev Month (USD)',
        'MoM Change (USD)',
        'MoM %',
        'Status',
        'Sheets Up',
        'Sheets Down',
        'Active Sheets',
        'Orders',
        'Clicks',
      ],
    ];
    for (const m of filteredOverallForExport) {
      mAoa.push([
        m.monthLabel,
        Number(m.totalUsd.toFixed(2)),
        m.prevTotalUsd !== null ? Number(m.prevTotalUsd.toFixed(2)) : '',
        m.momDeltaUsd !== null ? Number(m.momDeltaUsd.toFixed(2)) : '',
        m.momPct !== null ? Number((m.momPct / 100).toFixed(4)) : '',
        m.status === 'up'
          ? 'Up'
          : m.status === 'down'
            ? 'Down'
            : m.status === 'flat'
              ? 'Flat'
              : 'Base',
        m.sheetsUp,
        m.sheetsDown,
        m.activeSheets,
        Math.round(m.orders),
        Math.round(m.clicks),
      ]);
    }
    mAoa.push([
      `TOTAL (${filteredOverallForExport.length} mo)`,
      Number(exportMonthlyTotalUsd.toFixed(2)),
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      Math.round(exportMonthlyOrders),
      Math.round(exportMonthlyClicks),
    ]);
    const wsMonthly = XLSX.utils.aoa_to_sheet(mAoa);
    for (let r = 4; r < mAoa.length; r++) {
      const f = (c: number, fmt: string) => {
        const cell = wsMonthly[XLSX.utils.encode_cell({ r, c })];
        if (cell && cell.t === 'n') cell.z = fmt;
      };
      f(1, usdFmt);
      f(2, usdFmt);
      f(3, usdFmt);
      f(4, pctFmt);
      f(6, intFmt);
      f(7, intFmt);
      f(8, intFmt);
      f(9, intFmt);
      f(10, intFmt);
    }
    wsMonthly['!cols'] = [
      { wch: 18 },
      { wch: 20 },
      { wch: 18 },
      { wch: 18 },
      { wch: 11 },
      { wch: 10 },
      { wch: 11 },
      { wch: 12 },
      { wch: 13 },
      { wch: 12 },
      { wch: 12 },
    ];
    XLSX.utils.book_append_sheet(wb, wsMonthly, 'Overall Monthly');

    // Sheet 1b: Sheet Monthly Matrix (USD across selected months)
    const smHeaders = [
      'Sheet',
      'Network',
      'Region',
      'Currency',
      ...exportMonths.map((m) => `${m.shortLabel} (USD)`),
      'Total (USD)',
    ];
    const smAoa: Array<Array<string | number>> = [
      [`Sheet-Wise Monthly Revenue (USD) — ${filterLabelText}`],
      [],
      smHeaders,
    ];
    const smColTotals = new Array<number>(exportMonths.length).fill(0);
    let smGrandTotal = 0;
    for (const s of scopedSheets) {
      const rate = getRateToUsd(s.currency, fxRates);
      const sMap = sheetMonthMaps.get(s.id);
      let rowTotal = 0;
      const vals = exportMonths.map((m, i) => {
        const v = (sMap?.get(m.monthKey)?.revenue ?? 0) * rate;
        smColTotals[i] += v;
        rowTotal += v;
        return Number(v.toFixed(2));
      });
      smGrandTotal += rowTotal;
      smAoa.push([
        s.name,
        s.network,
        s.region,
        s.currency,
        ...vals,
        Number(rowTotal.toFixed(2)),
      ]);
    }
    smAoa.push([
      `TOTAL (${scopedSheets.length} sheets)`,
      '',
      '',
      'USD',
      ...smColTotals.map((v) => Number(v.toFixed(2))),
      Number(smGrandTotal.toFixed(2)),
    ]);
    const wsSheetMatrix = XLSX.utils.aoa_to_sheet(smAoa);
    for (let r = 3; r < smAoa.length; r++) {
      for (let c = 4; c < smHeaders.length; c++) {
        const cell = wsSheetMatrix[XLSX.utils.encode_cell({ r, c })];
        if (cell && cell.t === 'n') cell.z = usdFmt;
      }
    }
    wsSheetMatrix['!cols'] = [
      { wch: 28 },
      { wch: 13 },
      { wch: 9 },
      { wch: 9 },
      ...exportMonths.map(() => ({ wch: 14 })),
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(wb, wsSheetMatrix, 'Sheet Monthly');

    // Sheet 1c: Region Monthly Matrix (USD across selected months)
    const rmHeaders = [
      'Region',
      'Sheets',
      ...exportMonths.map((m) => `${m.shortLabel} (USD)`),
      'Total (USD)',
    ];
    const rmAoa: Array<Array<string | number>> = [
      [`Region-Wise Monthly Revenue (USD) — ${filterLabelText}`],
      [],
      rmHeaders,
    ];
    const regionNames = Array.from(
      new Set(sheets.map((s) => s.region || 'Global'))
    ).sort();
    const rmColTotals = new Array<number>(exportMonths.length).fill(0);
    let rmGrandTotal = 0;
    for (const reg of regionNames) {
      const regSheets = sheets.filter((s) => (s.region || 'Global') === reg);
      let rowTotal = 0;
      const vals = exportMonths.map((m, i) => {
        const v = regSheets.reduce((sum, s) => {
          const rate = getRateToUsd(s.currency, fxRates);
          return sum + (sheetMonthMaps.get(s.id)?.get(m.monthKey)?.revenue ?? 0) * rate;
        }, 0);
        rmColTotals[i] += v;
        rowTotal += v;
        return Number(v.toFixed(2));
      });
      rmGrandTotal += rowTotal;
      rmAoa.push([
        reg,
        regSheets.length,
        ...vals,
        Number(rowTotal.toFixed(2)),
      ]);
    }
    rmAoa.push([
      `TOTAL (${regionNames.length} regions)`,
      sheets.length,
      ...rmColTotals.map((v) => Number(v.toFixed(2))),
      Number(rmGrandTotal.toFixed(2)),
    ]);
    const wsRegionMatrix = XLSX.utils.aoa_to_sheet(rmAoa);
    for (let r = 3; r < rmAoa.length; r++) {
      const cCnt = wsRegionMatrix[XLSX.utils.encode_cell({ r, c: 1 })];
      if (cCnt && cCnt.t === 'n') cCnt.z = intFmt;
      for (let c = 2; c < rmHeaders.length; c++) {
        const cell = wsRegionMatrix[XLSX.utils.encode_cell({ r, c })];
        if (cell && cell.t === 'n') cell.z = usdFmt;
      }
    }
    wsRegionMatrix['!cols'] = [
      { wch: 12 },
      { wch: 9 },
      ...exportMonths.map(() => ({ wch: 14 })),
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(wb, wsRegionMatrix, 'Region Monthly');

    // Sheet 2: By Sheet
    const sAoa: Array<Array<string | number>> = [
      [`Sheet-Wise Revenue Comparison — ${selectedMonthLabel} vs ${compareMonthLabel}`],
      [],
      [
        'Sheet',
        'Network',
        'Region',
        'Currency',
        `${shortCompare} (USD)`,
        `${shortSelected} (USD)`,
        'Change (USD)',
        'Change %',
        'Status',
        `${shortCompare} (Native)`,
        `${shortSelected} (Native)`,
        'Publishers Up',
        'Publishers Down',
        'New Active',
        'Stopped ($0)',
      ],
    ];
    for (const s of filteredSheetRows) {
      sAoa.push([
        s.sheetName,
        s.network,
        s.region,
        s.currency,
        Number(s.compareUsd.toFixed(2)),
        Number(s.selectedUsd.toFixed(2)),
        Number(s.deltaUsd.toFixed(2)),
        s.changePct !== null ? Number((s.changePct / 100).toFixed(4)) : '',
        getStatusLabel(s.status),
        Number(s.compareNative.toFixed(2)),
        Number(s.selectedNative.toFixed(2)),
        s.pubsIncreased,
        s.pubsDecreased,
        s.pubsNew,
        s.pubsStopped,
      ]);
    }
    const wsSheet = XLSX.utils.aoa_to_sheet(sAoa);
    for (let r = 3; r < sAoa.length; r++) {
      const sRow = filteredSheetRows[r - 3];
      const natFmt = sRow ? getCurrencyNumFmt(sRow.currency) : usdFmt;
      const f = (c: number, fmt: string) => {
        const cell = wsSheet[XLSX.utils.encode_cell({ r, c })];
        if (cell && cell.t === 'n') cell.z = fmt;
      };
      f(4, usdFmt);
      f(5, usdFmt);
      f(6, usdFmt);
      f(7, pctFmt);
      f(9, natFmt);
      f(10, natFmt);
      f(11, intFmt);
      f(12, intFmt);
      f(13, intFmt);
      f(14, intFmt);
    }
    wsSheet['!cols'] = [
      { wch: 28 },
      { wch: 13 },
      { wch: 9 },
      { wch: 9 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 11 },
      { wch: 10 },
      { wch: 16 },
      { wch: 16 },
      { wch: 13 },
      { wch: 15 },
      { wch: 11 },
      { wch: 12 },
    ];
    XLSX.utils.book_append_sheet(wb, wsSheet, 'By Sheet');

    // Sheet 3: By Region
    const rAoa: Array<Array<string | number>> = [
      [`Region-Wise Revenue Comparison — ${selectedMonthLabel} vs ${compareMonthLabel}`],
      [],
      [
        'Region',
        'Networks',
        'Sheets Synced',
        `${shortCompare} (USD)`,
        `${shortSelected} (USD)`,
        'Change (USD)',
        'Change %',
        'Status',
        'Publishers Up',
        'Publishers Down',
        'New Active',
        'Stopped ($0)',
      ],
    ];
    for (const reg of filteredRegionRows) {
      rAoa.push([
        reg.region,
        reg.networks.join(', '),
        `${reg.sheetsWithSelectedData}/${reg.totalSheets}`,
        Number(reg.compareUsd.toFixed(2)),
        Number(reg.selectedUsd.toFixed(2)),
        Number(reg.deltaUsd.toFixed(2)),
        reg.changePct !== null ? Number((reg.changePct / 100).toFixed(4)) : '',
        getStatusLabel(reg.status),
        reg.pubsIncreased,
        reg.pubsDecreased,
        reg.pubsNew,
        reg.pubsStopped,
      ]);
    }
    const wsReg = XLSX.utils.aoa_to_sheet(rAoa);
    for (let r = 3; r < rAoa.length; r++) {
      const f = (c: number, fmt: string) => {
        const cell = wsReg[XLSX.utils.encode_cell({ r, c })];
        if (cell && cell.t === 'n') cell.z = fmt;
      };
      f(3, usdFmt);
      f(4, usdFmt);
      f(5, usdFmt);
      f(6, pctFmt);
      f(8, intFmt);
      f(9, intFmt);
      f(10, intFmt);
      f(11, intFmt);
    }
    wsReg['!cols'] = [
      { wch: 10 },
      { wch: 22 },
      { wch: 14 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 11 },
      { wch: 10 },
      { wch: 13 },
      { wch: 15 },
      { wch: 11 },
      { wch: 12 },
    ];
    XLSX.utils.book_append_sheet(wb, wsReg, 'By Region');

    // Sheet 4: Publishers for selected scope & filter (with selected months native sales columns)
    const pubMonthlyByUid = new Map<string, Map<string, number>>();
    if (exportMonths.length > 0) {
      for (const s of sheets) {
        for (const r of s.publisherRows || []) {
          if (!exportMonthSet.has(r.monthKey)) continue;
          const key = r.publisherKey || r.publisherName.trim().toLowerCase();
          const uid = `${s.id}::${key}`;
          let mMap = pubMonthlyByUid.get(uid);
          if (!mMap) {
            mMap = new Map<string, number>();
            pubMonthlyByUid.set(uid, mMap);
          }
          mMap.set(r.monthKey, (mMap.get(r.monthKey) || 0) + r.revenue);
        }
      }
    }

    const pHeaders = [
      'Publisher Name',
      'Publisher ID',
      'Network',
      'Region',
      'Sheet',
      'Currency',
      `${shortCompare} (Native)`,
      `${shortSelected} (Native)`,
      'Change (Native)',
      `${shortCompare} (USD)`,
      `${shortSelected} (USD)`,
      'Change (USD)',
      'Change %',
      'Status',
      `${shortSelected} Orders`,
      `${shortSelected} Clicks`,
      ...(isDateFiltered ? exportMonths.map((m) => `${m.shortLabel} Sales`) : []),
      'Email',
      'Publisher Type',
    ];
    const pAoa: Array<Array<string | number>> = [
      [
        `Publishers Revenue Change — ${activeScopeTitle} (${selectedMonthLabel} vs ${compareMonthLabel})${isDateFiltered ? ` | Months: ${filterLabelText}` : ''}`,
      ],
      [],
      pHeaders,
    ];
    for (const p of filteredPublisherRows) {
      const mMap = pubMonthlyByUid.get(p.uid);
      pAoa.push([
        p.publisherName,
        p.publisherId || '',
        p.network,
        p.region,
        p.sheetName,
        p.currency,
        Number(p.compareNative.toFixed(2)),
        Number(p.selectedNative.toFixed(2)),
        Number(p.deltaNative.toFixed(2)),
        Number(p.compareUsd.toFixed(2)),
        Number(p.selectedUsd.toFixed(2)),
        Number(p.deltaUsd.toFixed(2)),
        p.changePct !== null ? Number((p.changePct / 100).toFixed(4)) : '',
        p.status === 'new'
          ? 'New Active'
          : p.status === 'stopped'
            ? 'Stopped ($0)'
            : p.status === 'increased'
              ? 'Up'
              : p.status === 'decreased'
                ? 'Down'
                : 'Flat',
        Math.round(p.selectedOrders),
        Math.round(p.selectedClicks),
        ...(isDateFiltered
          ? exportMonths.map((m) =>
              Number((mMap?.get(m.monthKey) ?? 0).toFixed(2))
            )
          : []),
        p.email || '',
        p.mediaType || '',
      ]);
    }
    const wsPubs = XLSX.utils.aoa_to_sheet(pAoa);
    for (let r = 3; r < pAoa.length; r++) {
      const pRow = filteredPublisherRows[r - 3];
      const natFmt = pRow ? getCurrencyNumFmt(pRow.currency) : usdFmt;
      const f = (c: number, fmt: string) => {
        const cell = wsPubs[XLSX.utils.encode_cell({ r, c })];
        if (cell && cell.t === 'n') cell.z = fmt;
      };
      f(6, natFmt);
      f(7, natFmt);
      f(8, natFmt);
      f(9, usdFmt);
      f(10, usdFmt);
      f(11, usdFmt);
      f(12, pctFmt);
      f(14, intFmt);
      f(15, intFmt);
      if (isDateFiltered) {
        for (let mi = 0; mi < exportMonths.length; mi++) {
          f(16 + mi, natFmt);
        }
      }
    }
    wsPubs['!cols'] = [
      { wch: 30 },
      { wch: 14 },
      { wch: 13 },
      { wch: 9 },
      { wch: 24 },
      { wch: 9 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 11 },
      { wch: 13 },
      { wch: 12 },
      { wch: 12 },
      ...(isDateFiltered ? exportMonths.map(() => ({ wch: 14 })) : []),
      { wch: 26 },
      { wch: 22 },
    ];
    XLSX.utils.book_append_sheet(wb, wsPubs, 'Publishers');

    const exportFileName = isDateFiltered
      ? exportMonths.length === 1
        ? `revenue-tracker-${exportMonths[0].monthKey}.xlsx`
        : `revenue-tracker-${exportMonths[0].monthKey}-to-${exportMonths[exportMonths.length - 1].monthKey}.xlsx`
      : `revenue-tracker-${selectedMonthKey || 'all'}-vs-${compareMonthKey || 'prev'}.xlsx`;
    XLSX.writeFile(wb, exportFileName);
  };

  if (sheets.length === 0 || availableMonths.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
        <h2 className="text-lg font-semibold text-slate-900">
          No sheet revenue data loaded yet
        </h2>
        <p className="text-sm text-slate-600 mt-2 max-w-lg mx-auto">
          Link your Google Sheets or upload monthly CSVs to compare total,
          sheet-wise, region-wise, and publisher-wise revenue changes month by
          month.
        </p>
        <button
          type="button"
          onClick={onOpenAddSheet}
          className="mt-5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer"
        >
          Link Google Sheet
        </button>
      </div>
    );
  }

  const visibleMonthlyRows = isDateFiltered
    ? overallMonthlyRows.filter((m) => validFilterMonthKeys.includes(m.monthKey))
    : overallMonthlyRows;

  const visibleMonthlyTotals = visibleMonthlyRows.reduce(
    (acc, m) => ({
      totalUsd: acc.totalUsd + m.totalUsd,
      nativeTotal: acc.nativeTotal + (m.nativeTotal ?? 0),
      orders: acc.orders + m.orders,
      clicks: acc.clicks + m.clicks,
    }),
    { totalUsd: 0, nativeTotal: 0, orders: 0, clicks: 0 }
  );

  const maxMonthlyUsd = Math.max(
    1,
    ...visibleMonthlyRows.map((r) => r.totalUsd)
  );

  // Matrix rows for Sheet-wise Monthly Progress view
  const matrixMonthsDesc = [...visibleMonthlyRows].reverse();
  const sheetMatrixRows = scopedSheets
    .map((s) => {
      const rate = getRateToUsd(s.currency, fxRates);
      const sMap = sheetMonthMaps.get(s.id);
      const cells = matrixMonthsDesc.map((m) => {
        const fullIdx = availableMonths.findIndex(
          (am) => am.monthKey === m.monthKey
        );
        const prevKey =
          fullIdx > 0 ? availableMonths[fullIdx - 1].monthKey : null;
        const cur = sMap?.get(m.monthKey);
        const prev = prevKey ? sMap?.get(prevKey) : undefined;
        const usd = cur ? cur.revenue * rate : 0;
        const prevUsd = prev ? prev.revenue * rate : 0;
        const momPct =
          cur && prev && prev.revenue > 0
            ? ((cur.revenue - prev.revenue) / prev.revenue) * 100
            : null;
        const status: 'up' | 'down' | 'flat' | 'new' | 'none' = !cur
          ? 'none'
          : !prev || prev.revenue <= 0
            ? cur.revenue > 0
              ? 'new'
              : 'flat'
            : usd - prevUsd > 0.01
              ? 'up'
              : usd - prevUsd < -0.01
                ? 'down'
                : 'flat';
        return {
          monthKey: m.monthKey,
          hasData: Boolean(cur),
          usd,
          native: cur?.revenue ?? 0,
          momPct,
          status,
        };
      });
      const totalUsd = cells.reduce((sum, c) => sum + c.usd, 0);
      const totalNative = cells.reduce((sum, c) => sum + c.native, 0);
      const latestActive = cells.find((c) => c.hasData) || null;
      return {
        sheet: s,
        cells,
        totalUsd,
        totalNative,
        latestStatus: latestActive?.status ?? 'none',
        latestMomPct: latestActive?.momPct ?? null,
      };
    })
    .sort((a, b) => b.totalUsd - a.totalUsd);

  return (
    <div className="space-y-5">
      {/* Header & Simple Month Comparison Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            Revenue Tracker (Up / Down)
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track monthly revenue overall, by sheet, by region, and see which
            publishers went up or down.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <label className="flex items-center gap-1.5 text-slate-600">
            <span className="font-medium whitespace-nowrap">Month</span>
            <select
              aria-label="Selected month"
              value={selectedMonthKey}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedMonthKey(next);
                const idx = availableMonths.findIndex((m) => m.monthKey === next);
                if (idx > 0 && compareMonthKey === next) {
                  setCompareMonthKey(availableMonths[idx - 1].monthKey);
                }
              }}
              className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
            >
              {[...availableMonths].reverse().map((m) => (
                <option key={m.monthKey} value={m.monthKey}>
                  {m.monthLabel}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-slate-600">
            <span className="font-medium whitespace-nowrap">Compare with</span>
            <select
              aria-label="Compare month"
              value={compareMonthKey}
              onChange={(e) => setCompareMonthKey(e.target.value)}
              className="h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
            >
              {[...availableMonths]
                .reverse()
                .filter((m) => m.monthKey !== selectedMonthKey)
                .map((m) => (
                  <option key={m.monthKey} value={m.monthKey}>
                    {m.monthLabel}
                  </option>
                ))}
            </select>
          </label>

          {prevMonthKey && compareMonthKey !== prevMonthKey && (
            <button
              type="button"
              onClick={() => setCompareMonthKey(prevMonthKey)}
              className="h-9 px-2.5 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
            >
              vs Prev Mo
            </button>
          )}
          {yoyMonthKey && compareMonthKey !== yoyMonthKey && (
            <button
              type="button"
              onClick={() => setCompareMonthKey(yoyMonthKey)}
              className="h-9 px-2.5 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
            >
              vs Last Year
            </button>
          )}

          {/* Month-wise Multi-Select Date Filter */}
          <div className="relative" ref={monthFilterRef}>
            <button
              type="button"
              onClick={() => setIsMonthFilterOpen((open) => !open)}
              className={`inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                isDateFiltered
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>{monthFilterLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 opacity-70" />
            </button>

            {isMonthFilterOpen && (
              <div className="absolute right-0 mt-1.5 w-72 bg-white border border-slate-200 rounded-xl shadow-lg z-40 p-3 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">
                    Filter &amp; Export Months
                  </span>
                  {isDateFiltered && (
                    <button
                      type="button"
                      onClick={() => setFilterMonthKeys([])}
                      className="text-blue-700 font-medium hover:underline cursor-pointer"
                    >
                      All Months
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setFilterMonthKeys([])}
                    className={`px-2 py-1 rounded-md border cursor-pointer ${
                      !isDateFiltered
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    All ({availableMonths.length})
                  </button>
                  {[3, 6, 12]
                    .filter((n) => availableMonths.length >= n)
                    .map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() =>
                          applyMonthFilterSelection(
                            availableMonths.slice(-n).map((m) => m.monthKey)
                          )
                        }
                        className="px-2 py-1 rounded-md border bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 cursor-pointer"
                      >
                        Last {n}M
                      </button>
                    ))}
                  {availableYears.map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      onClick={() =>
                        applyMonthFilterSelection(
                          availableMonths
                            .filter((m) => m.monthKey.startsWith(`${yr}-`))
                            .map((m) => m.monthKey)
                        )
                      }
                      className="px-2 py-1 rounded-md border bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 cursor-pointer font-mono"
                    >
                      {yr}
                    </button>
                  ))}
                </div>

                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {[...overallMonthlyRows].reverse().map((m) => {
                    const checked =
                      validFilterMonthKeys.length > 0
                        ? validFilterMonthKeys.includes(m.monthKey)
                        : false;
                    return (
                      <label
                        key={m.monthKey}
                        className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs hover:bg-slate-50 cursor-pointer select-none"
                      >
                        <span className="flex items-center gap-2 text-slate-800">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleFilterMonth(m.monthKey)}
                            className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                          />
                          <span>{m.monthLabel}</span>
                        </span>
                        <span className="font-mono tabular-nums text-[11px] text-slate-500">
                          {formatCurrency(m.totalUsd, '$', true)}
                        </span>
                      </label>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-1 text-xs">
                  <span className="text-slate-500 font-mono tabular-nums">
                    {isDateFiltered
                      ? `${validFilterMonthKeys.length} selected`
                      : `Showing all ${availableMonths.length}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsMonthFilterOpen(false)}
                    className="px-3 py-1 bg-blue-700 hover:bg-blue-800 text-white font-medium rounded-md cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {isDateFiltered
              ? `Export ${validFilterMonthKeys.length} Mo (.xlsx)`
              : 'Export (.xlsx)'}
          </button>
        </div>

        {/* Sheet-wise & Region-wise Global Scope Filter Row */}
        <div className="w-full pt-3 mt-1 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="flex items-center gap-1.5 text-slate-600">
              <span className="font-medium whitespace-nowrap">Region</span>
              <select
                aria-label="Filter by region"
                value={selectedRegionScope}
                onChange={(e) => {
                  setSelectedRegionScope(e.target.value);
                  setSelectedSheetScope('all');
                }}
                className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
              >
                <option value="all">
                  All Regions ({availableRegions.length})
                </option>
                {availableRegions.map((reg) => (
                  <option key={reg} value={reg}>
                    {reg}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-600">
              <span className="font-medium whitespace-nowrap">Sheet</span>
              <select
                aria-label="Filter by sheet"
                value={selectedSheetScope}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedSheetScope(id);
                  if (id !== 'all') {
                    const found = sheets.find((s) => s.id === id);
                    if (found) setSelectedRegionScope(found.region || 'all');
                  }
                }}
                className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer max-w-[260px]"
              >
                <option value="all">
                  All Sheets ({sheetsInSelectedRegion.length})
                </option>
                {sheetsInSelectedRegion.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.network} {s.region} — {s.name} ({s.currency})
                  </option>
                ))}
              </select>
            </label>

            {isScopeFiltered && (
              <button
                type="button"
                onClick={() => {
                  setSelectedRegionScope('all');
                  setSelectedSheetScope('all');
                }}
                className="h-8 px-2.5 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
              >
                Show All Sheets
              </button>
            )}
          </div>

          <div className="text-[11px] text-slate-500">
            Showing:{' '}
            <strong className="text-slate-800">{activeScopeTitle}</strong>
            {singleScopedSheet && singleScopedSheet.currency !== '$' && (
              <span className="ml-1.5 text-slate-400">
                (USD + {singleScopedSheet.currency})
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Total Revenue ({shortSelected})
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatCurrency(kpiSummary.selectedUsd, '$')}
            </span>
            {kpiSummary.changePct !== null && (
              <span
                className={`inline-flex items-center gap-0.5 text-xs font-mono font-semibold tabular-nums ${
                  kpiSummary.deltaUsd > 0
                    ? 'text-emerald-700'
                    : kpiSummary.deltaUsd < 0
                      ? 'text-red-600'
                      : 'text-slate-500'
                }`}
              >
                {kpiSummary.deltaUsd > 0 ? (
                  <ArrowUpRight className="w-3.5 h-3.5" />
                ) : kpiSummary.deltaUsd < 0 ? (
                  <ArrowDownRight className="w-3.5 h-3.5" />
                ) : null}
                {formatSignedPct(kpiSummary.changePct)}
              </span>
            )}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            <span
              className={
                kpiSummary.deltaUsd > 0
                  ? 'text-emerald-700 font-medium'
                  : kpiSummary.deltaUsd < 0
                    ? 'text-red-600 font-medium'
                    : ''
              }
            >
              {formatSignedUsd(kpiSummary.deltaUsd)}
            </span>{' '}
            <span className="font-sans">
              vs {shortCompare} ({kpiSummary.activeSheetsCount}/{scopedSheets.length} sheets)
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Compare Month ({shortCompare})
          </div>
          <div className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatCurrency(kpiSummary.compareUsd, '$')}
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            {kpiSummary.compareSheetsCount} of {scopedSheets.length} sheets with data
          </div>
        </div>

        <button
          type="button"
          onClick={() => setActiveSubTab('sheets')}
          className="text-left bg-white border border-slate-200 hover:border-blue-300 rounded-xl p-5 transition-colors cursor-pointer"
        >
          <div className="text-xs font-medium text-slate-500">
            Sheets &amp; Regions Direction
          </div>
          <div className="mt-2 flex items-baseline gap-2.5 font-mono tabular-nums">
            <span className="text-2xl font-semibold text-emerald-700">
              {kpiSummary.sheetsUp} up
            </span>
            <span className="text-slate-300">/</span>
            <span className="text-2xl font-semibold text-red-600">
              {kpiSummary.sheetsDown} down
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500">
            Regions: {kpiSummary.regionsUp} up · {kpiSummary.regionsDown} down
            {kpiSummary.sheetsNoData > 0
              ? ` · ${kpiSummary.sheetsNoData} pending`
              : ''}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSelectedRegionScope('all');
            setSelectedSheetScope('all');
            setPubFilter('decreased');
            setPubSortField('deltaUsd');
            setPubSortDir('asc');
            setActiveSubTab('publishers');
          }}
          className="text-left bg-white border border-slate-200 hover:border-blue-300 rounded-xl p-5 transition-colors cursor-pointer"
        >
          <div className="text-xs font-medium text-slate-500">
            Publishers Moving ({shortSelected})
          </div>
          <div className="mt-2 flex items-baseline gap-2.5 font-mono tabular-nums">
            <span className="text-2xl font-semibold text-emerald-700">
              {formatInt(kpiSummary.pubsInc)} up
            </span>
            <span className="text-slate-300">/</span>
            <span className="text-2xl font-semibold text-red-600">
              {formatInt(kpiSummary.pubsDec)} down
            </span>
          </div>
          <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {formatInt(kpiSummary.pubsNew)} new · {formatInt(kpiSummary.pubsStop)} stopped
          </div>
        </button>
      </div>

      {/* Simple Primary Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Revenue tracker views"
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          {(
            [
              {
                id: 'monthly',
                label: 'Overall Monthly',
                count: visibleMonthlyRows.length,
              },
              { id: 'sheets', label: 'By Sheet', count: scopedSheets.length },
              {
                id: 'regions',
                label: 'By Region',
                count:
                  selectedRegionScope === 'all' ? regionRows.length : 1,
              },
              {
                id: 'publishers',
                label: 'Publishers',
                count: scopedPublisherBase.length,
              },
            ] as const
          ).map((tab) => {
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}{' '}
                <span className="font-mono tabular-nums text-slate-400 ml-1">
                  {formatInt(tab.count)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="text-xs text-slate-500 whitespace-nowrap">
          All combined totals converted to <strong className="text-slate-700">USD</strong> (native shown per sheet)
        </div>
      </div>

      {/* TAB 1: OVERALL MONTHLY */}
      {activeSubTab === 'monthly' && (
        <div className="space-y-4">
          {/* Interactive Monthly Bar Chart + Sheet-wise Matrix Toggle */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {monthlyViewMode === 'sheet_matrix'
                    ? `Sheet-Wise Monthly Progress (${isDateFiltered ? monthFilterLabel : activeScopeTitle}, USD)`
                    : `Monthly Revenue (${isScopeFiltered ? activeScopeTitle : isDateFiltered ? monthFilterLabel : 'All Connected Sheets'}, USD)`}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {monthlyViewMode === 'sheet_matrix' ? (
                    'Click any sheet name to open its full month-by-month growth chart.'
                  ) : isDateFiltered ? (
                    <>
                      Total for selected months:{' '}
                      <strong className="font-mono tabular-nums text-slate-800">
                        {formatCurrency(visibleMonthlyTotals.totalUsd, '$')}
                      </strong>{' '}
                      ·{' '}
                      <button
                        type="button"
                        onClick={() => setFilterMonthKeys([])}
                        className="text-blue-700 font-medium hover:underline cursor-pointer"
                      >
                        Show all months
                      </button>
                    </>
                  ) : (
                    "Click any month bar to inspect that month's sheet, region, and publisher breakdown."
                  )}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg text-[11px]">
                  <button
                    type="button"
                    onClick={() => setMonthlyViewMode('trend')}
                    className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      monthlyViewMode === 'trend'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Total Trend
                  </button>
                  <button
                    type="button"
                    onClick={() => setMonthlyViewMode('sheet_matrix')}
                    className={`px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      monthlyViewMode === 'sheet_matrix'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Sheet-wise Matrix ({scopedSheets.length})
                  </button>
                </div>
                {monthlyViewMode === 'trend' && (
                  <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-600">
                    <span>Selected: Blue</span>
                    <span>·</span>
                    <span className="text-emerald-700 font-medium">Up: Green</span>
                    <span>·</span>
                    <span className="text-red-600 font-medium">Down: Red</span>
                  </div>
                )}
              </div>
            </div>

            {monthlyViewMode === 'sheet_matrix' ? (
              <div className="pt-3 overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="py-2.5 px-3 sticky left-0 z-10 bg-slate-50 whitespace-nowrap min-w-[200px]">
                        Sheet / Network
                      </th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">
                        Total (USD)
                      </th>
                      <th className="py-2.5 px-3 text-center whitespace-nowrap">
                        Latest Trend
                      </th>
                      {matrixMonthsDesc.map((m) => (
                        <th
                          key={m.monthKey}
                          className={`py-2.5 px-3 text-right whitespace-nowrap font-mono ${
                            m.monthKey === selectedMonthKey
                              ? 'text-blue-700 bg-blue-50/70'
                              : ''
                          }`}
                        >
                          {shortMonthLabel(m.monthLabel).replace('20', "'")}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {sheetMatrixRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={3 + matrixMonthsDesc.length}
                          className="py-10 text-center text-sm text-slate-500"
                        >
                          No sheets match the selected filter.
                        </td>
                      </tr>
                    ) : (
                      sheetMatrixRows.map((row) => (
                        <tr
                          key={row.sheet.id}
                          className="hover:bg-slate-50 transition-colors"
                        >
                          <td className="py-2.5 px-3 sticky left-0 z-10 bg-white border-r border-slate-100">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedRegionScope(
                                  row.sheet.region || 'all'
                                );
                                setSelectedSheetScope(row.sheet.id);
                                setMonthlyViewMode('trend');
                              }}
                              className="text-left group cursor-pointer max-w-[210px] block"
                            >
                              <div className="font-semibold text-slate-900 group-hover:text-blue-700 group-hover:underline truncate">
                                {row.sheet.network} {row.sheet.region}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">
                                {row.sheet.name} · {row.sheet.currency}
                              </div>
                            </button>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            <div>{formatCurrency(row.totalUsd, '$')}</div>
                            {row.sheet.currency !== '$' && row.totalNative > 0 && (
                              <div className="text-[10px] font-normal text-slate-400">
                                {formatCurrency(
                                  row.totalNative,
                                  row.sheet.currency,
                                  true
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            {row.latestStatus === 'up' ||
                            row.latestStatus === 'new' ? (
                              <span className="inline-flex items-center gap-0.5 text-emerald-700 font-semibold font-mono text-[11px]">
                                <ArrowUpRight className="w-3.5 h-3.5" />
                                {row.latestStatus === 'new'
                                  ? 'New'
                                  : formatSignedPct(row.latestMomPct)}
                              </span>
                            ) : row.latestStatus === 'down' ? (
                              <span className="inline-flex items-center gap-0.5 text-red-600 font-semibold font-mono text-[11px]">
                                <ArrowDownRight className="w-3.5 h-3.5" />
                                {formatSignedPct(row.latestMomPct)}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          {row.cells.map((cell) => (
                            <td
                              key={cell.monthKey}
                              className={`py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                                cell.status === 'up' || cell.status === 'new'
                                  ? 'bg-emerald-50/40'
                                  : cell.status === 'down'
                                    ? 'bg-red-50/40'
                                    : ''
                              } ${
                                cell.monthKey === selectedMonthKey
                                  ? 'ring-1 ring-inset ring-blue-300'
                                  : ''
                              }`}
                            >
                              {!cell.hasData ? (
                                <span className="text-slate-300">—</span>
                              ) : (
                                <>
                                  <div className="text-slate-900 font-medium">
                                    {formatCurrency(cell.usd, '$', true)}
                                  </div>
                                  <div
                                    className={`text-[10px] ${
                                      cell.status === 'up' ||
                                      cell.status === 'new'
                                        ? 'text-emerald-700'
                                        : cell.status === 'down'
                                          ? 'text-red-600'
                                          : 'text-slate-400'
                                    }`}
                                  >
                                    {cell.status === 'new'
                                      ? 'New'
                                      : cell.momPct !== null
                                        ? formatSignedPct(cell.momPct)
                                        : 'Base'}
                                  </div>
                                </>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            ) : (

            <div className="pt-6 overflow-x-auto">
              <div className="min-w-[420px] flex items-end gap-2 h-48">
                {visibleMonthlyRows.map((m) => {
                  const fullIdx = overallMonthlyRows.findIndex(
                    (x) => x.monthKey === m.monthKey
                  );
                  const pct = Math.max(
                    4,
                    Math.round((m.totalUsd / maxMonthlyUsd) * 100)
                  );
                  const isSelected = m.monthKey === selectedMonthKey;
                  const isCompare = m.monthKey === compareMonthKey;
                  const barClass = isSelected
                    ? 'bg-blue-700 hover:bg-blue-800'
                    : m.status === 'up'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : m.status === 'down'
                        ? 'bg-red-500 hover:bg-red-600'
                        : 'bg-slate-400 hover:bg-slate-500';
                  return (
                    <button
                      key={m.monthKey}
                      type="button"
                      onClick={() => {
                        setSelectedMonthKey(m.monthKey);
                        if (fullIdx > 0) {
                          setCompareMonthKey(
                            overallMonthlyRows[fullIdx - 1].monthKey
                          );
                        }
                      }}
                      title={`${m.monthLabel}: ${formatCurrency(m.totalUsd, '$')}${m.momPct !== null ? ` (${formatSignedPct(m.momPct)} MoM)` : ''}`}
                      className="flex-1 min-w-[26px] h-full flex flex-col items-center justify-end gap-1.5 group cursor-pointer"
                    >
                      <div className="text-[10px] font-mono tabular-nums text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                        {formatCurrency(m.totalUsd, '$', true)}
                      </div>
                      <div className="w-full flex-1 flex items-end">
                        <div
                          className={`w-full rounded-t-sm transition-colors ${barClass} ${
                            isCompare ? 'ring-2 ring-slate-900/30' : ''
                          }`}
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span
                        className={`text-[10px] font-mono whitespace-nowrap ${
                          isSelected
                            ? 'text-blue-700 font-semibold'
                            : isCompare
                              ? 'text-slate-900 font-semibold'
                              : 'text-slate-500'
                        }`}
                      >
                        {shortMonthLabel(m.monthLabel).replace('20', "'")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            )}
          </div>

          {/* Monthly Table */}
          {monthlyViewMode === 'trend' && (
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4 whitespace-nowrap">Month</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      Total Revenue (USD)
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      Change vs Prev Mo
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      MoM %
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      Sheets Up / Down
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      Orders
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      Clicks
                    </th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {visibleMonthlyRows.length > 0 && (
                    <tr className="bg-slate-50/80 font-semibold text-slate-900">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        Total ({visibleMonthlyRows.length} mo)
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div>{formatCurrency(visibleMonthlyTotals.totalUsd, '$')}</div>
                        {singleScopedSheet &&
                          singleScopedSheet.currency !== '$' && (
                            <div className="text-[10px] font-normal text-slate-500">
                              {formatCurrency(
                                visibleMonthlyTotals.nativeTotal,
                                singleScopedSheet.currency
                              )}
                            </div>
                          )}
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right text-slate-400">—</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatInt(visibleMonthlyTotals.orders)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatInt(visibleMonthlyTotals.clicks)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap" />
                    </tr>
                  )}
                  {[...visibleMonthlyRows].reverse().map((m) => {
                    const isSelected = m.monthKey === selectedMonthKey;
                    const idx = overallMonthlyRows.findIndex(
                      (x) => x.monthKey === m.monthKey
                    );
                    return (
                      <tr
                        key={m.monthKey}
                        className={`transition-colors ${
                          isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                          {m.monthLabel}
                          {isSelected && (
                            <span className="ml-2 text-[11px] font-medium text-blue-700">
                              Selected
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                          <div>{formatCurrency(m.totalUsd, '$')}</div>
                          {m.nativeCurrency &&
                            m.nativeCurrency !== '$' &&
                            m.nativeTotal !== null && (
                              <div className="text-[10px] font-normal text-slate-400">
                                {formatCurrency(m.nativeTotal, m.nativeCurrency)}
                              </div>
                            )}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            m.status === 'up'
                              ? 'text-emerald-700 font-medium'
                              : m.status === 'down'
                                ? 'text-red-600 font-medium'
                                : 'text-slate-500'
                          }`}
                        >
                          {m.momDeltaUsd !== null
                            ? formatSignedUsd(m.momDeltaUsd)
                            : '—'}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            m.status === 'up'
                              ? 'text-emerald-700 font-medium'
                              : m.status === 'down'
                                ? 'text-red-600 font-medium'
                                : 'text-slate-500'
                          }`}
                        >
                          {formatSignedPct(m.momPct)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {m.status === 'up' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <ArrowUpRight className="w-3.5 h-3.5" />
                              Up
                            </span>
                          ) : m.status === 'down' ? (
                            <span className="inline-flex items-center gap-1 text-red-600 font-medium">
                              <ArrowDownRight className="w-3.5 h-3.5" />
                              Down
                            </span>
                          ) : m.status === 'flat' ? (
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <Minus className="w-3.5 h-3.5" />
                              Flat
                            </span>
                          ) : (
                            <span className="text-slate-400">Starting month</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-600">
                          {idx > 0 ? (
                            <>
                              <span className="text-emerald-700">
                                {m.sheetsUp} up
                              </span>
                              {' / '}
                              <span className="text-red-600">
                                {m.sheetsDown} down
                              </span>
                            </>
                          ) : (
                            <span>{m.activeSheets} active</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {formatInt(m.orders)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {formatInt(m.clicks)}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedMonthKey(m.monthKey);
                              if (idx > 0) {
                                setCompareMonthKey(
                                  overallMonthlyRows[idx - 1].monthKey
                                );
                              }
                              setActiveSubTab('sheets');
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                          >
                            View sheets
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          )}
        </div>
      )}

      {/* TAB 2: BY SHEET */}
      {activeSubTab === 'sheets' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'All Sheets', count: scopedSheets.length },
                  {
                    id: 'up',
                    label: 'Increased',
                    count: sheetRows.filter(
                      (s) =>
                        scopedSheets.some((sc) => sc.id === s.sheetId) &&
                        (s.status === 'up' || s.status === 'new')
                    ).length,
                  },
                  {
                    id: 'down',
                    label: 'Decreased',
                    count: sheetRows.filter(
                      (s) =>
                        scopedSheets.some((sc) => sc.id === s.sheetId) &&
                        (s.status === 'down' || s.status === 'stopped')
                    ).length,
                  },
                  {
                    id: 'no_data',
                    label: 'No Data Yet',
                    count: sheetRows.filter(
                      (s) =>
                        scopedSheets.some((sc) => sc.id === s.sheetId) &&
                        s.status === 'no_data'
                    ).length,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSheetFilter(f.id)}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    sheetFilter === f.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}{' '}
                  <span className="font-mono tabular-nums text-slate-400 ml-1">
                    {f.count}
                  </span>
                </button>
              ))}
            </div>
            <div className="text-slate-500">
              Click any sheet to see which publishers went up or down.
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleEntitySort('sheet', 'name')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                      >
                        Sheet &amp; Network
                        {renderSortIcon(sheetSortField, 'name', sheetSortDir)}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleEntitySort('sheet', 'compareUsd')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        {shortCompare}
                        {renderSortIcon(
                          sheetSortField,
                          'compareUsd',
                          sheetSortDir
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleEntitySort('sheet', 'selectedUsd')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        {shortSelected}
                        {renderSortIcon(
                          sheetSortField,
                          'selectedUsd',
                          sheetSortDir
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleEntitySort('sheet', 'deltaUsd')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        Change
                        {renderSortIcon(
                          sheetSortField,
                          'deltaUsd',
                          sheetSortDir
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleEntitySort('sheet', 'changePct')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        Change %
                        {renderSortIcon(
                          sheetSortField,
                          'changePct',
                          sheetSortDir
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleEntitySort('sheet', 'pubsDown')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        Publishers Up / Down
                        {renderSortIcon(
                          sheetSortField,
                          'pubsDown',
                          sheetSortDir
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">
                      Drilldown
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredSheetRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="py-10 text-center text-sm text-slate-500"
                      >
                        No sheets match this filter for {selectedMonthLabel}.
                      </td>
                    </tr>
                  ) : (
                    filteredSheetRows.map((s) => (
                      <tr
                        key={s.sheetId}
                        onClick={() => handleOpenSheetPublishers(s.sheetId)}
                        className="hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-4 max-w-[260px]">
                          <div className="font-semibold text-slate-900 truncate">
                            {s.sheetName}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {s.network} · {s.region} · {s.currency}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-800">
                            {s.hasCompareData
                              ? formatCurrency(s.compareUsd, '$')
                              : '—'}
                          </div>
                          {s.hasCompareData && s.currency !== '$' && (
                            <div className="text-[11px] text-slate-400">
                              {formatCurrency(s.compareNative, s.currency)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900">
                            {s.hasSelectedData
                              ? formatCurrency(s.selectedUsd, '$')
                              : '—'}
                          </div>
                          {s.hasSelectedData && s.currency !== '$' && (
                            <div className="text-[11px] text-slate-400">
                              {formatCurrency(s.selectedNative, s.currency)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {s.status === 'no_data' ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <>
                              <div
                                className={`font-semibold ${
                                  s.deltaUsd > 0.01
                                    ? 'text-emerald-700'
                                    : s.deltaUsd < -0.01
                                      ? 'text-red-600'
                                      : 'text-slate-500'
                                }`}
                              >
                                {formatSignedUsd(s.deltaUsd)}
                              </div>
                              {s.currency !== '$' && (
                                <div className="text-[11px] text-slate-400">
                                  {formatSignedCurrency(
                                    s.deltaNative,
                                    s.currency
                                  )}
                                </div>
                              )}
                            </>
                          )}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            s.status === 'up' || s.status === 'new'
                              ? 'text-emerald-700 font-semibold'
                              : s.status === 'down' || s.status === 'stopped'
                                ? 'text-red-600 font-semibold'
                                : 'text-slate-500'
                          }`}
                        >
                          {s.status === 'no_data'
                            ? '—'
                            : formatSignedPct(s.changePct)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {s.status === 'up' || s.status === 'new' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <ArrowUpRight className="w-3.5 h-3.5" />
                              {getStatusLabel(s.status)}
                            </span>
                          ) : s.status === 'down' || s.status === 'stopped' ? (
                            <span className="inline-flex items-center gap-1 text-red-600 font-medium">
                              <ArrowDownRight className="w-3.5 h-3.5" />
                              {getStatusLabel(s.status)}
                            </span>
                          ) : s.status === 'no_data' ? (
                            <span className="text-slate-400">
                              No {shortSelected} data
                            </span>
                          ) : (
                            <span className="text-slate-500">Flat</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {s.hasSelectedData ? (
                            <>
                              <span className="text-emerald-700 font-medium">
                                {s.pubsIncreased} up
                              </span>
                              <span className="text-slate-300 mx-1">/</span>
                              <span className="text-red-600 font-medium">
                                {s.pubsDecreased} down
                              </span>
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedRegionScope(s.region || 'all');
                                setSelectedSheetScope(s.sheetId);
                                setMonthlyViewMode('trend');
                                setActiveSubTab('monthly');
                              }}
                              className="text-xs font-medium text-slate-600 hover:text-blue-700 hover:underline cursor-pointer"
                            >
                              Monthly Trend
                            </button>
                            <span className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline">
                              Publishers
                              <ArrowRight className="w-3 h-3" />
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: BY REGION */}
      {activeSubTab === 'regions' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  { id: 'all', label: 'All Regions', count: regionRows.length },
                  {
                    id: 'up',
                    label: 'Increased',
                    count: regionRows.filter(
                      (r) => r.status === 'up' || r.status === 'new'
                    ).length,
                  },
                  {
                    id: 'down',
                    label: 'Decreased',
                    count: regionRows.filter(
                      (r) => r.status === 'down' || r.status === 'stopped'
                    ).length,
                  },
                  {
                    id: 'no_data',
                    label: 'No Data Yet',
                    count: regionRows.filter((r) => r.status === 'no_data')
                      .length,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRegionFilter(f.id)}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    regionFilter === f.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}{' '}
                  <span className="font-mono tabular-nums text-slate-400 ml-1">
                    {f.count}
                  </span>
                </button>
              ))}
            </div>
            <div className="text-slate-500">
              Click any region to see which publishers went up or down across its sheets.
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleEntitySort('region', 'name')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                      >
                        Region &amp; Sheets
                        {renderSortIcon(regionSortField, 'name', regionSortDir)}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleEntitySort('region', 'compareUsd')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        {shortCompare} (USD)
                        {renderSortIcon(
                          regionSortField,
                          'compareUsd',
                          regionSortDir
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          toggleEntitySort('region', 'selectedUsd')
                        }
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        {shortSelected} (USD)
                        {renderSortIcon(
                          regionSortField,
                          'selectedUsd',
                          regionSortDir
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleEntitySort('region', 'deltaUsd')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        Change (USD)
                        {renderSortIcon(
                          regionSortField,
                          'deltaUsd',
                          regionSortDir
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleEntitySort('region', 'changePct')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        Change %
                        {renderSortIcon(
                          regionSortField,
                          'changePct',
                          regionSortDir
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleEntitySort('region', 'pubsDown')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        Publishers Up / Down
                        {renderSortIcon(
                          regionSortField,
                          'pubsDown',
                          regionSortDir
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">
                      Drilldown
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredRegionRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="py-10 text-center text-sm text-slate-500"
                      >
                        No regions match this filter for {selectedMonthLabel}.
                      </td>
                    </tr>
                  ) : (
                    filteredRegionRows.map((r) => (
                      <tr
                        key={r.region}
                        onClick={() => handleOpenRegionPublishers(r.region)}
                        className="hover:bg-slate-50 transition-colors cursor-pointer"
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">
                            {r.region}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {r.networks.join(' · ')} · {r.sheetsWithSelectedData}/
                            {r.totalSheets} sheet{r.totalSheets === 1 ? '' : 's'}{' '}
                            with {shortSelected} data
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="text-slate-800">
                            {r.sheetsWithCompareData > 0
                              ? formatCurrency(r.compareUsd, '$')
                              : '—'}
                          </div>
                          {r.singleCurrency &&
                            r.singleCurrency !== '$' &&
                            r.sheetsWithCompareData > 0 && (
                              <div className="text-[11px] text-slate-400">
                                {formatCurrency(
                                  r.compareNative,
                                  r.singleCurrency
                                )}
                              </div>
                            )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900">
                            {r.sheetsWithSelectedData > 0
                              ? formatCurrency(r.selectedUsd, '$')
                              : '—'}
                          </div>
                          {r.singleCurrency &&
                            r.singleCurrency !== '$' &&
                            r.sheetsWithSelectedData > 0 && (
                              <div className="text-[11px] text-slate-400">
                                {formatCurrency(
                                  r.selectedNative,
                                  r.singleCurrency
                                )}
                              </div>
                            )}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            r.status === 'no_data'
                              ? 'text-slate-400'
                              : r.deltaUsd > 0.01
                                ? 'text-emerald-700'
                                : r.deltaUsd < -0.01
                                  ? 'text-red-600'
                                  : 'text-slate-500'
                          }`}
                        >
                          {r.status === 'no_data'
                            ? '—'
                            : formatSignedUsd(r.deltaUsd)}
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                            r.status === 'up' || r.status === 'new'
                              ? 'text-emerald-700 font-semibold'
                              : r.status === 'down' || r.status === 'stopped'
                                ? 'text-red-600 font-semibold'
                                : 'text-slate-500'
                          }`}
                        >
                          {r.status === 'no_data'
                            ? '—'
                            : formatSignedPct(r.changePct)}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          {r.status === 'up' || r.status === 'new' ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                              <ArrowUpRight className="w-3.5 h-3.5" />
                              {getStatusLabel(r.status)}
                            </span>
                          ) : r.status === 'down' || r.status === 'stopped' ? (
                            <span className="inline-flex items-center gap-1 text-red-600 font-medium">
                              <ArrowDownRight className="w-3.5 h-3.5" />
                              {getStatusLabel(r.status)}
                            </span>
                          ) : r.status === 'no_data' ? (
                            <span className="text-slate-400">
                              No {shortSelected} data
                            </span>
                          ) : (
                            <span className="text-slate-500">Flat</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                          {r.sheetsWithSelectedData > 0 ? (
                            <>
                              <span className="text-emerald-700 font-medium">
                                {r.pubsIncreased} up
                              </span>
                              <span className="text-slate-300 mx-1">/</span>
                              <span className="text-red-600 font-medium">
                                {r.pubsDecreased} down
                              </span>
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline">
                            Publishers
                            <ArrowRight className="w-3 h-3" />
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PUBLISHERS BREAKDOWN (BY SELECTED REGION OR SHEET) */}
      {activeSubTab === 'publishers' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  {(selectedSheetScope !== 'all' ||
                    selectedRegionScope !== 'all') && (
                    <button
                      type="button"
                      onClick={() =>
                        setActiveSubTab(
                          selectedSheetScope !== 'all' ? 'sheets' : 'regions'
                        )
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      Back
                    </button>
                  )}
                  <h2 className="text-sm font-semibold text-slate-900">
                    Publishers Revenue Change — {activeScopeTitle}
                  </h2>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                  {formatCurrency(scopedPublisherCounts.compareUsd, '$')}{' '}
                  ({shortCompare}) →{' '}
                  {formatCurrency(scopedPublisherCounts.selectedUsd, '$')}{' '}
                  ({shortSelected}) ·{' '}
                  <span
                    className={
                      scopedPublisherCounts.deltaUsd > 0
                        ? 'text-emerald-700 font-semibold'
                        : scopedPublisherCounts.deltaUsd < 0
                          ? 'text-red-600 font-semibold'
                          : ''
                    }
                  >
                    {formatSignedUsd(scopedPublisherCounts.deltaUsd)} (
                    {formatSignedPct(scopedPublisherCounts.changePct)})
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  aria-label="Filter publishers by region"
                  value={selectedRegionScope}
                  onChange={(e) => {
                    const nextReg = e.target.value;
                    setSelectedRegionScope(nextReg);
                    setSelectedSheetScope('all');
                    setPubVisibleCount(100);
                  }}
                  className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
                >
                  <option value="all">
                    All Regions ({availableRegions.length})
                  </option>
                  {availableRegions.map((reg) => (
                    <option key={reg} value={reg}>
                      Region: {reg}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter publishers by sheet"
                  value={selectedSheetScope}
                  onChange={(e) => {
                    setSelectedSheetScope(e.target.value);
                    setPubVisibleCount(100);
                  }}
                  className="h-8 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer max-w-[240px]"
                >
                  <option value="all">
                    All Sheets ({sheetsInSelectedRegion.length})
                  </option>
                  {sheetsInSelectedRegion.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.network} · {s.region})
                    </option>
                  ))}
                </select>

                {(selectedRegionScope !== 'all' ||
                  selectedSheetScope !== 'all' ||
                  pubSearch.trim() !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedRegionScope('all');
                      setSelectedSheetScope('all');
                      setPubSearch('');
                      setPubVisibleCount(100);
                    }}
                    className="h-8 px-2 text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100 text-xs">
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    {
                      id: 'all_active',
                      label: 'All Active',
                      count: scopedPublisherCounts.allActive,
                    },
                    {
                      id: 'increased',
                      label: 'Increased',
                      count: scopedPublisherCounts.increased,
                    },
                    {
                      id: 'decreased',
                      label: 'Decreased',
                      count: scopedPublisherCounts.decreased,
                    },
                    {
                      id: 'new',
                      label: 'New Active',
                      count: scopedPublisherCounts.newlyActive,
                    },
                    {
                      id: 'stopped',
                      label: 'Stopped ($0)',
                      count: scopedPublisherCounts.stopped,
                    },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setPubFilter(f.id);
                      setPubVisibleCount(100);
                      if (f.id === 'increased' || f.id === 'new') {
                        setPubSortField('deltaUsd');
                        setPubSortDir('desc');
                      } else if (f.id === 'decreased' || f.id === 'stopped') {
                        setPubSortField('deltaUsd');
                        setPubSortDir('asc');
                      }
                    }}
                    className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      pubFilter === f.id
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {f.label}{' '}
                    <span className="font-mono tabular-nums text-slate-400 ml-1">
                      {formatInt(f.count)}
                    </span>
                  </button>
                ))}
              </div>

              <div className="relative min-w-[220px] flex-1 sm:flex-none">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pubSearch}
                  onChange={(e) => {
                    setPubSearch(e.target.value);
                    setPubVisibleCount(100);
                  }}
                  placeholder="Search publisher, ID, type..."
                  className="w-full h-8 pl-8 pr-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          {selectedScopeMissingMonth && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900">
              This sheet/region has no data uploaded for{' '}
              <strong>{selectedMonthLabel}</strong> yet, so publishers from{' '}
              <strong>{compareMonthLabel}</strong> are shown for reference rather
              than treated as stopped.
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-2.5 px-4 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => togglePubSort('name')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                      >
                        Publisher
                        {renderSortIcon(pubSortField, 'name', pubSortDir)}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => togglePubSort('compareUsd')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        {shortCompare}
                        {renderSortIcon(pubSortField, 'compareUsd', pubSortDir)}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => togglePubSort('selectedUsd')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        {shortSelected}
                        {renderSortIcon(
                          pubSortField,
                          'selectedUsd',
                          pubSortDir
                        )}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => togglePubSort('deltaUsd')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        Change
                        {renderSortIcon(pubSortField, 'deltaUsd', pubSortDir)}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => togglePubSort('changePct')}
                        className="inline-flex items-center gap-1 ml-auto hover:text-slate-900 cursor-pointer"
                      >
                        Change %
                        {renderSortIcon(pubSortField, 'changePct', pubSortDir)}
                      </button>
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => togglePubSort('mediaType')}
                        className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                      >
                        Publisher Type
                        {renderSortIcon(pubSortField, 'mediaType', pubSortDir)}
                      </button>
                    </th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredPublisherRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="py-10 text-center text-sm text-slate-500"
                      >
                        No publishers match this filter for {selectedMonthLabel}{' '}
                        vs {compareMonthLabel}.
                      </td>
                    </tr>
                  ) : (
                    filteredPublisherRows.slice(0, pubVisibleCount).map((p) => {
                      const canInspect = Boolean(p.insight);
                      const isPositive =
                        p.status === 'increased' || p.status === 'new';
                      const isNegative =
                        p.status === 'decreased' || p.status === 'stopped';
                      return (
                        <tr
                          key={p.uid}
                          className="hover:bg-slate-50 transition-colors"
                        >
                          <td className="py-2.5 px-4 max-w-[260px]">
                            {canInspect ? (
                              <button
                                type="button"
                                onClick={() => onInspectPublisher(p.insight!)}
                                className="font-semibold text-slate-900 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer"
                              >
                                {p.publisherName}
                              </button>
                            ) : (
                              <div className="font-semibold text-slate-900 truncate">
                                {p.publisherName}
                              </div>
                            )}
                            <div className="text-[11px] text-slate-500 truncate mt-0.5">
                              {[
                                p.publisherId ? `ID ${p.publisherId}` : '',
                                `${p.network} ${p.region}`,
                                p.sheetName,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="text-slate-800">
                              {formatCurrency(p.compareNative, p.currency)}
                            </div>
                            {p.currency !== '$' && (
                              <div className="text-[11px] text-slate-400">
                                {formatCurrency(p.compareUsd, '$')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-semibold text-slate-900">
                              {p.hasSelectedSheetData
                                ? formatCurrency(p.selectedNative, p.currency)
                                : '—'}
                            </div>
                            {p.hasSelectedSheetData && p.currency !== '$' && (
                              <div className="text-[11px] text-slate-400">
                                {formatCurrency(p.selectedUsd, '$')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            {!p.hasSelectedSheetData ? (
                              <span className="text-slate-400">—</span>
                            ) : (
                              <>
                                <div
                                  className={`font-semibold ${
                                    isPositive
                                      ? 'text-emerald-700'
                                      : isNegative
                                        ? 'text-red-600'
                                        : 'text-slate-500'
                                  }`}
                                >
                                  {formatSignedCurrency(
                                    p.deltaNative,
                                    p.currency
                                  )}
                                </div>
                                {p.currency !== '$' && (
                                  <div className="text-[11px] text-slate-400">
                                    {formatSignedUsd(p.deltaUsd)}
                                  </div>
                                )}
                              </>
                            )}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                              !p.hasSelectedSheetData
                                ? 'text-slate-400'
                                : isPositive
                                  ? 'text-emerald-700 font-semibold'
                                  : isNegative
                                    ? 'text-red-600 font-semibold'
                                    : 'text-slate-500'
                            }`}
                          >
                            {!p.hasSelectedSheetData
                              ? '—'
                              : p.status === 'new'
                                ? 'New'
                                : formatSignedPct(p.changePct)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {!p.hasSelectedSheetData ? (
                              <span className="text-slate-400">
                                No {shortSelected} data
                              </span>
                            ) : p.status === 'new' ? (
                              <span className="inline-flex items-center gap-1 text-blue-700 font-medium">
                                <ArrowUpRight className="w-3.5 h-3.5" />
                                New Active
                              </span>
                            ) : p.status === 'increased' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                <ArrowUpRight className="w-3.5 h-3.5" />
                                Up
                              </span>
                            ) : p.status === 'stopped' ? (
                              <span className="inline-flex items-center gap-1 text-red-700 font-medium">
                                <ArrowDownRight className="w-3.5 h-3.5" />
                                Stopped ($0)
                              </span>
                            ) : p.status === 'decreased' ? (
                              <span className="inline-flex items-center gap-1 text-red-600 font-medium">
                                <ArrowDownRight className="w-3.5 h-3.5" />
                                Down
                              </span>
                            ) : (
                              <span className="text-slate-500">Flat</span>
                            )}
                          </td>
                          <td
                            className="py-2.5 px-3 max-w-[160px] truncate text-slate-700"
                            title={p.mediaType || 'Unspecified'}
                          >
                            {p.mediaType || (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            {p.insight ? (
                              <button
                                type="button"
                                onClick={() => onOpenOutreach(p.insight!)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md transition-colors cursor-pointer"
                              >
                                <Mail className="w-3.5 h-3.5" />
                                Email
                              </button>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {filteredPublisherRows.length > pubVisibleCount && (
              <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span className="font-mono tabular-nums">
                  Showing{' '}
                  {Math.min(pubVisibleCount, filteredPublisherRows.length)} of{' '}
                  {formatInt(filteredPublisherRows.length)} publishers
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPubVisibleCount((c) => c + 100)}
                    className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    Show next 100
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPubVisibleCount(filteredPublisherRows.length)
                    }
                    className="px-3 py-1.5 font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                  >
                    Show all ({formatInt(filteredPublisherRows.length)})
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
