export type SheetSourceType = 'google_sheet' | 'csv_import';

export interface MonthlySummaryRow {
  tabName: string;
  monthLabel: string;
  monthKey: string; // YYYY-MM for chronological sorting
  totalRevenue: number;
  totalCommission: number;
  totalClicks: number;
  transactions: number;
  publishersListed: number;
  publishersWithSales: number;
  newPublishersRevenue: number;
  oldPublishersRevenue: number;
  newPublishersWithSales: number;
  oldPublishersWithSales: number;
  newShareOfRevenue: number; // 0..100 percentage
  revenueChangePct: number | null; // percentage e.g. 34.6 or -34.7
}

export interface PublisherMonthlyRow {
  sheetId: string;
  tabName: string;
  monthLabel: string;
  monthKey: string;
  publisherKey: string;
  publisherName: string;
  publisherId?: string;
  email?: string;
  country?: string;
  mediaType?: string;
  joinDate?: string;
  revenue: number;
  commission: number;
  clicks: number;
  transactions: number;
  isNew?: boolean;
  rawStatus?: string;
}

export interface DailyPerformanceRow {
  sheetId: string;
  tabName: string;
  dateKey: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  publisherName?: string;
  publisherId?: string;
  revenue: number;
  commission: number;
  clicks: number;
  transactions: number;
}

export interface TabInspection {
  title: string;
  rowCount: number;
  detectedType:
    | 'summary'
    | 'monthly_publishers'
    | 'master_publishers'
    | 'publisher_directory'
    | 'other';
  monthLabel?: string;
  headers: string[];
  parsedRows: number;
  columnMapping?: {
    publisher?: string;
    revenue?: string;
    commission?: string;
    clicks?: string;
    transactions?: string;
  };
}

export interface DirectoryPublisher {
  publisherKey: string;
  publisherName: string;
  publisherId?: string;
  joinDate?: string;
  joiningMonthKey?: string;
  joiningMonthLabel?: string;
  email?: string;
  country?: string;
  mediaType?: string;
}

export const CURRENT_PARSER_VERSION = 7;

export interface LinkedSheet {
  id: string;
  sourceType: SheetSourceType;
  spreadsheetId?: string;
  url?: string;
  name: string;
  network: string;
  region: string;
  currency: string;
  addedAt: string;
  lastSyncedAt?: string;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  syncError?: string;
  parserVersion?: number;
  needsResync?: boolean;
  summaryRows: MonthlySummaryRow[];
  publisherRows: PublisherMonthlyRow[];
  dailyRows?: DailyPerformanceRow[];
  directoryPublishers?: DirectoryPublisher[];
  tabs: TabInspection[];
}

export type PublisherSegment =
  | 'dropped'
  | 'rising'
  | 'high_clicks'
  | 'top'
  | 'new'
  | 'consistent'
  | 'stable';

export interface PublisherConsistencyStats {
  trackedMonths: number;
  tenureMonths: number;
  activeSalesMonths: number;
  consistencyPct: number;
  sheetCoveragePct: number;
  currentSalesStreak: number;
  longestSalesStreak: number;
  avgActiveMonthlyRevenue: number;
  minActiveMonthlyRevenue: number;
  maxActiveMonthlyRevenue: number;
  firstActiveMonthKey: string;
  firstActiveMonthLabel: string;
  lastActiveMonthKey: string;
  lastActiveMonthLabel: string;
  activeLatestMo: boolean;
  activeRecent2Mo: boolean;
  stabilityGrade: 'steady' | 'consistent' | 'seasonal';
}

export interface PublisherMonthlyPoint {
  monthKey: string;
  monthLabel: string;
  revenue: number;
  commission: number;
  clicks: number;
  transactions: number;
  conversionRate: number;
  isNew?: boolean;
}

export interface PublisherInsight {
  uid: string;
  sheetId: string;
  sheetName: string;
  network: string;
  region: string;
  currency: string;
  publisherKey: string;
  publisherName: string;
  publisherId?: string;
  email?: string;
  country?: string;
  mediaType?: string;
  joinDate?: string;
  joiningMonth?: string;
  joiningMonthKey?: string;
  segment: PublisherSegment;
  secondaryFlags: PublisherSegment[];
  reasonSummary: string;
  recommendedAction: string;
  history: PublisherMonthlyPoint[];
  latestMonthKey: string;
  latestMonthLabel: string;
  latestRevenue: number;
  prevRevenue: number;
  peakRevenue: number;
  peakMonthLabel: string;
  avgPriorRevenue: number;
  totalRevenue: number;
  totalCommission: number;
  latestClicks: number;
  totalClicks: number;
  latestTransactions: number;
  totalTransactions: number;
  conversionRate: number;
  momChangePct: number | null;
  dropFromPeakPct: number | null;
  consecutiveZeroMonths: number;
  consecutiveGrowthMonths: number;
  consistency?: PublisherConsistencyStats;
}

export interface ThresholdConfig {
  dropMinPriorRevenue: number; // e.g., 200
  dropMinPct: number; // e.g., 40 (%)
  risingMinRevenue: number; // e.g., 50
  risingMaxRevenue: number; // e.g., 1500
  highClicksMinClicks: number; // e.g., 150
  highClicksMaxConversionPct: number; // e.g., 0.5 (%)
  vipMinMonthlyRevenue: number; // e.g., 2000
}

export type OutreachStatus = 'sent' | 'follow_up' | 'replied' | 'resolved';

export interface OutreachRecord {
  contactedAt: string;
  emailedDate?: string;
  followUpDate?: string;
  status?: OutreachStatus;
  note: string;
  segmentAtContact: PublisherSegment;
  publisherName?: string;
  publisherId?: string;
  email?: string;
  network?: string;
  region?: string;
}

export interface FxRatesConfig {
  EUR: number;
  PLN: number;
  GBP: number;
  CAD: number;
}

export type BonusWindowType = '30d' | '60d';
export type BonusCohortScope = 'latest_2_months' | 'latest_1_month' | 'from_month';

export interface BonusTierConfig {
  id: 'tier_1' | 'tier_2' | 'tier_3';
  name: string;
  targetSalesUsd: number;
  windowType: BonusWindowType;
  bonusReward: string;
  enabled: boolean;
}

export interface BonusProgramConfig {
  tiers: [BonusTierConfig, BonusTierConfig, BonusTierConfig];
  cohortScope: BonusCohortScope;
  earliestJoinMonthKey: string;
  awardMode: 'highest' | 'cumulative';
}

export type BonusPayoutStatus = 'pending' | 'approved' | 'paid';

export interface BonusPayoutRecord {
  status: BonusPayoutStatus;
  updatedAt: string;
  note?: string;
}

export interface BonusEmailContext {
  status: 'eligible' | 'close_to_target' | 'in_progress' | 'missed' | 'no_activity';
  joinDateDisplay: string;
  joiningMonthLabel: string;
  qualifiedTierName?: string;
  bonusRewardEarned?: string;
  qualifiedTiersNames: string[];
  windowUsedLabel: string;
  achievedSalesLocal: number;
  achievedSalesUsd: number;
  currency: string;
  nextTierName?: string;
  nextTierReward?: string;
  nextTierTargetUsd?: number;
  remainingUsd?: number;
}

