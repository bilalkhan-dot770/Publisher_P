import { parseJoinDateMonth } from '../services/sheetsApi';
import { LinkedSheet, PublisherInsight } from '../types/affiliate';

export interface NewJoinedPublisher {
  uid: string;
  sheetId: string;
  sheetName: string;
  network: string;
  region: string;
  currency: string;
  publisherName: string;
  publisherId?: string;
  joinDate?: string;
  joiningMonthKey: string;
  joiningMonthLabel: string;
  email?: string;
  country?: string;
  mediaType?: string;
  joiningMonthRevenue: number;
  joiningMonthClicks: number;
  totalRevenue: number;
  totalClicks: number;
  insight?: PublisherInsight;
}

export interface MonthlyNewPublishersGroup {
  monthKey: string;
  monthLabel: string;
  count: number;
  totalRevenue: number;
  totalClicks: number;
  publishers: NewJoinedPublisher[];
}

export function buildNewJoinedPublishers(
  sheets: LinkedSheet[],
  insights: PublisherInsight[],
  options?: {
    activeMonthKeys?: string[];
    searchQuery?: string;
  }
): {
  allJoined: NewJoinedPublisher[];
  byMonth: MonthlyNewPublishersGroup[];
  countByMonth: Map<string, number>;
} {
  const activeSet =
    options?.activeMonthKeys && options.activeMonthKeys.length > 0
      ? new Set(options.activeMonthKeys)
      : null;
  const q = (options?.searchQuery || '').trim().toLowerCase();

  // Map insights per sheet by normalized name and normalized publisherId for quick enrichment
  const normId = (raw?: string) => {
    const s = (raw || '').trim();
    if (!s) return '';
    return (s.replace(/^0+/, '') || s).toLowerCase();
  };
  const insightBySheetAndName = new Map<string, PublisherInsight>();
  const insightBySheetAndId = new Map<string, PublisherInsight>();
  for (const ins of insights) {
    const normName = ins.publisherName.toLowerCase().replace(/\s+/g, ' ').trim();
    insightBySheetAndName.set(`${ins.sheetId}::${normName}`, ins);
    const idKey = normId(ins.publisherId);
    if (idKey) {
      insightBySheetAndId.set(`${ins.sheetId}::${idKey}`, ins);
    }
  }

  const seenPerSheet = new Map<string, NewJoinedPublisher>();

  for (const sheet of sheets) {
    const cur = sheet.currency || '$';

    // Pre-aggregate sheet publisherRows by normalized name so even directory-only sheets get sales/clicks if present
    const monthlyByPub = new Map<
      string,
      {
        totalRev: number;
        totalClicks: number;
        byMonth: Map<string, { rev: number; clicks: number }>;
        firstNewMonth?: { monthKey: string; monthLabel: string };
        publisherId?: string;
        joinDate?: string;
        email?: string;
        country?: string;
        mediaType?: string;
        publisherName: string;
      }
    >();

    for (const r of sheet.publisherRows) {
      const norm = r.publisherName.toLowerCase().replace(/\s+/g, ' ').trim();
      const entry = monthlyByPub.get(norm) || {
        totalRev: 0,
        totalClicks: 0,
        byMonth: new Map<string, { rev: number; clicks: number }>(),
        publisherName: r.publisherName,
      };
      entry.totalRev += r.revenue;
      entry.totalClicks += r.clicks;
      const mCur = entry.byMonth.get(r.monthKey) || { rev: 0, clicks: 0 };
      mCur.rev += r.revenue;
      mCur.clicks += r.clicks;
      entry.byMonth.set(r.monthKey, mCur);

      if (!entry.publisherId && r.publisherId) entry.publisherId = r.publisherId;
      if (!entry.joinDate && r.joinDate) entry.joinDate = r.joinDate;
      if (!entry.email && r.email) entry.email = r.email;
      if (!entry.country && r.country) entry.country = r.country;
      if (!entry.mediaType && r.mediaType) entry.mediaType = r.mediaType;
      if (r.isNew && !entry.firstNewMonth) {
        entry.firstNewMonth = {
          monthKey: r.monthKey,
          monthLabel: r.monthLabel,
        };
      }
      monthlyByPub.set(norm, entry);
    }

    // 1. Primary source: directoryPublishers (includes all publishers with Date of Joining even if 0 sales yet)
    for (const dir of sheet.directoryPublishers || []) {
      const norm = dir.publisherName.toLowerCase().replace(/\s+/g, ' ').trim();
      const act = monthlyByPub.get(norm);
      const parsedJoin =
        dir.joiningMonthKey && dir.joiningMonthLabel
          ? { monthKey: dir.joiningMonthKey, monthLabel: dir.joiningMonthLabel }
          : parseJoinDateMonth(dir.joinDate || act?.joinDate) ||
            act?.firstNewMonth ||
            null;

      if (!parsedJoin) continue;

      const pubId = dir.publisherId || act?.publisherId;
      const pubIdKey = normId(pubId);
      const ins =
        (pubIdKey ? insightBySheetAndId.get(`${sheet.id}::${pubIdKey}`) : undefined) ||
        insightBySheetAndName.get(`${sheet.id}::${norm}`);

      const joinMonthMetrics = act?.byMonth.get(parsedJoin.monthKey);
      const uniqueKey = `${sheet.id}::${norm}`;

      seenPerSheet.set(uniqueKey, {
        uid: ins?.uid || `${sheet.id}::dir::${pubId || norm}`,
        sheetId: sheet.id,
        sheetName: sheet.name,
        network: sheet.network,
        region: sheet.region,
        currency: cur,
        publisherName: dir.publisherName,
        publisherId: pubId,
        joinDate: dir.joinDate || act?.joinDate || parsedJoin.monthLabel,
        joiningMonthKey: parsedJoin.monthKey,
        joiningMonthLabel: parsedJoin.monthLabel,
        email: dir.email || act?.email || ins?.email,
        country: dir.country || act?.country,
        mediaType: dir.mediaType || act?.mediaType,
        joiningMonthRevenue: joinMonthMetrics?.rev ?? 0,
        joiningMonthClicks: joinMonthMetrics?.clicks ?? 0,
        totalRevenue: act?.totalRev ?? 0,
        totalClicks: act?.totalClicks ?? 0,
        insight: ins,
      });
    }

    // 2. Fallback / supplement: monthly publisherRows (covers cached sheets before re-sync or tabs with inline joinDate)
    for (const [norm, act] of monthlyByPub.entries()) {
      const uniqueKey = `${sheet.id}::${norm}`;
      if (seenPerSheet.has(uniqueKey)) continue;

      const parsedJoin =
        parseJoinDateMonth(act.joinDate) || act.firstNewMonth || null;
      if (!parsedJoin) continue;

      const actIdKey = normId(act.publisherId);
      const ins =
        (actIdKey
          ? insightBySheetAndId.get(`${sheet.id}::${actIdKey}`)
          : undefined) || insightBySheetAndName.get(`${sheet.id}::${norm}`);

      const joinMonthMetrics = act.byMonth.get(parsedJoin.monthKey);

      seenPerSheet.set(uniqueKey, {
        uid: ins?.uid || `${sheet.id}::pub::${act.publisherId || norm}`,
        sheetId: sheet.id,
        sheetName: sheet.name,
        network: sheet.network,
        region: sheet.region,
        currency: cur,
        publisherName: act.publisherName,
        publisherId: act.publisherId,
        joinDate: act.joinDate || parsedJoin.monthLabel,
        joiningMonthKey: parsedJoin.monthKey,
        joiningMonthLabel: parsedJoin.monthLabel,
        email: act.email || ins?.email,
        country: act.country,
        mediaType: act.mediaType,
        joiningMonthRevenue: joinMonthMetrics?.rev ?? 0,
        joiningMonthClicks: joinMonthMetrics?.clicks ?? 0,
        totalRevenue: act.totalRev,
        totalClicks: act.totalClicks,
        insight: ins,
      });
    }
  }

  // Filter by activeMonthKeys and searchQuery
  const allJoined = Array.from(seenPerSheet.values())
    .filter((p) => {
      if (activeSet && !activeSet.has(p.joiningMonthKey)) {
        return false;
      }
      if (!q) return true;
      return (
        p.publisherName.toLowerCase().includes(q) ||
        (p.publisherId && p.publisherId.toLowerCase().includes(q)) ||
        (p.email && p.email.toLowerCase().includes(q)) ||
        (p.joinDate && p.joinDate.toLowerCase().includes(q)) ||
        p.joiningMonthLabel.toLowerCase().includes(q) ||
        p.network.toLowerCase().includes(q) ||
        p.region.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      const mCmp = b.joiningMonthKey.localeCompare(a.joiningMonthKey);
      if (mCmp !== 0) return mCmp;
      if (b.totalRevenue !== a.totalRevenue) {
        return b.totalRevenue - a.totalRevenue;
      }
      return a.publisherName.localeCompare(b.publisherName);
    });

  const groupMap = new Map<string, MonthlyNewPublishersGroup>();
  const countByMonth = new Map<string, number>();

  for (const p of allJoined) {
    countByMonth.set(
      p.joiningMonthKey,
      (countByMonth.get(p.joiningMonthKey) || 0) + 1
    );
    const curGroup = groupMap.get(p.joiningMonthKey) || {
      monthKey: p.joiningMonthKey,
      monthLabel: p.joiningMonthLabel,
      count: 0,
      totalRevenue: 0,
      totalClicks: 0,
      publishers: [],
    };
    curGroup.count += 1;
    curGroup.totalRevenue += p.joiningMonthRevenue;
    curGroup.totalClicks += p.joiningMonthClicks;
    curGroup.publishers.push(p);
    groupMap.set(p.joiningMonthKey, curGroup);
  }

  const byMonth = Array.from(groupMap.values()).sort((a, b) =>
    b.monthKey.localeCompare(a.monthKey)
  );

  return { allJoined, byMonth, countByMonth };
}
