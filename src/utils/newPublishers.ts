import { parseJoinDateMonth } from '../services/sheetsApi';
import { LinkedSheet, PublisherInsight } from '../types/affiliate';
import { compareNullableNumber, parseDateToTimestamp } from './dateFormat';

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

function normId(raw?: string): string {
  const s = (raw || '').trim();
  if (!s) return '';
  return (s.replace(/^0+/, '') || s).toLowerCase();
}

function normName(raw?: string): string {
  return (raw || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function nameQualityScore(name: string): number {
  const trimmed = name.trim();
  if (!trimmed) return -100;
  let score = 0;
  if (/^#(ERROR|REF|N\/A|VALUE|NAME)\b/i.test(trimmed)) score -= 50;
  // Penalize classic UTF-8 mojibake sequences like Ã§, Ãœ, ÄŒ, â€
  if (/[ÃÂÄ][\u0080-\u00FF]|â€/.test(trimmed)) score -= 20;
  if (trimmed.includes('\uFFFD')) score -= 25;
  return score;
}

function pickBetterName(existing: string, incoming: string): string {
  const sA = nameQualityScore(existing);
  const sB = nameQualityScore(incoming);
  if (sB > sA) return incoming;
  if (sA > sB) return existing;
  return existing.length >= incoming.length ? existing : incoming;
}

function pickBetterJoinDate(
  existing?: string,
  incoming?: string
): string | undefined {
  if (!existing) return incoming;
  if (!incoming) return existing;
  // Prefer 4-digit year format (e.g. 12-Nov-2026) over 2-digit year (12-Nov-26)
  const existingHas4 = /\b\d{4}\b/.test(existing);
  const incomingHas4 = /\b\d{4}\b/.test(incoming);
  if (incomingHas4 && !existingHas4) return incoming;
  if (existingHas4 && !incomingHas4) return existing;
  return existing;
}

function upsertJoined(
  seenPerSheet: Map<string, NewJoinedPublisher>,
  key: string,
  candidate: NewJoinedPublisher
): void {
  const existing = seenPerSheet.get(key);
  if (!existing) {
    seenPerSheet.set(key, candidate);
    return;
  }
  existing.publisherName = pickBetterName(
    existing.publisherName,
    candidate.publisherName
  );
  if (!existing.publisherId && candidate.publisherId) {
    existing.publisherId = candidate.publisherId;
  }
  existing.joinDate = pickBetterJoinDate(existing.joinDate, candidate.joinDate);
  if (!existing.email && candidate.email) existing.email = candidate.email;
  if (!existing.country && candidate.country) {
    existing.country = candidate.country;
  }
  if (!existing.mediaType && candidate.mediaType) {
    existing.mediaType = candidate.mediaType;
  }
  if (candidate.joiningMonthRevenue > existing.joiningMonthRevenue) {
    existing.joiningMonthRevenue = candidate.joiningMonthRevenue;
  }
  if (candidate.joiningMonthClicks > existing.joiningMonthClicks) {
    existing.joiningMonthClicks = candidate.joiningMonthClicks;
  }
  if (candidate.totalRevenue > existing.totalRevenue) {
    existing.totalRevenue = candidate.totalRevenue;
  }
  if (candidate.totalClicks > existing.totalClicks) {
    existing.totalClicks = candidate.totalClicks;
  }
  if (!existing.insight && candidate.insight) {
    existing.insight = candidate.insight;
  }
  // Keep latest valid joiningMonthKey if existing was empty
  if (!existing.joiningMonthKey && candidate.joiningMonthKey) {
    existing.joiningMonthKey = candidate.joiningMonthKey;
    existing.joiningMonthLabel = candidate.joiningMonthLabel;
  }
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
  const insightBySheetAndName = new Map<string, PublisherInsight>();
  const insightBySheetAndId = new Map<string, PublisherInsight>();
  for (const ins of insights) {
    insightBySheetAndName.set(`${ins.sheetId}::${normName(ins.publisherName)}`, ins);
    const idKey = normId(ins.publisherId);
    if (idKey) {
      insightBySheetAndId.set(`${ins.sheetId}::${idKey}`, ins);
    }
  }

  const seenPerSheet = new Map<string, NewJoinedPublisher>();

  for (const sheet of sheets) {
    const cur = sheet.currency || '$';

    // Pre-aggregate sheet publisherRows by both normalized ID and normalized name
    type MonthlyAgg = {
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
    };
    const monthlyByPub = new Map<string, MonthlyAgg>();
    const monthlyById = new Map<string, MonthlyAgg>();

    for (const r of sheet.publisherRows) {
      const nName = normName(r.publisherName);
      const idKey = normId(r.publisherId);
      const aggKey = idKey ? `id::${idKey}` : `name::${nName}`;
      const existing =
        (idKey ? monthlyById.get(idKey) : undefined) || monthlyByPub.get(nName);
      const entry: MonthlyAgg = existing || {
        totalRev: 0,
        totalClicks: 0,
        byMonth: new Map<string, { rev: number; clicks: number }>(),
        publisherName: r.publisherName,
      };
      entry.publisherName = pickBetterName(entry.publisherName, r.publisherName);
      entry.totalRev += r.revenue;
      entry.totalClicks += r.clicks;
      const mCur = entry.byMonth.get(r.monthKey) || { rev: 0, clicks: 0 };
      mCur.rev += r.revenue;
      mCur.clicks += r.clicks;
      entry.byMonth.set(r.monthKey, mCur);

      if (!entry.publisherId && r.publisherId) entry.publisherId = r.publisherId;
      entry.joinDate = pickBetterJoinDate(entry.joinDate, r.joinDate);
      if (!entry.email && r.email) entry.email = r.email;
      if (!entry.country && r.country) entry.country = r.country;
      if (!entry.mediaType && r.mediaType) entry.mediaType = r.mediaType;
      if (r.isNew && !entry.firstNewMonth) {
        entry.firstNewMonth = {
          monthKey: r.monthKey,
          monthLabel: r.monthLabel,
        };
      }
      monthlyByPub.set(aggKey, entry);
      if (nName && !monthlyByPub.has(`name::${nName}`)) {
        monthlyByPub.set(`name::${nName}`, entry);
      }
      if (idKey) monthlyById.set(idKey, entry);
    }

    // 1. Primary source: directoryPublishers (includes all publishers with Date of Joining even if 0 sales yet)
    for (const dir of sheet.directoryPublishers || []) {
      const nName = normName(dir.publisherName);
      const dirIdKey = normId(dir.publisherId);
      const act =
        (dirIdKey ? monthlyById.get(dirIdKey) : undefined) ||
        monthlyByPub.get(`name::${nName}`);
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
        insightBySheetAndName.get(`${sheet.id}::${nName}`);

      const joinMonthMetrics = act?.byMonth.get(parsedJoin.monthKey);
      // Deduplicate by publisherId inside the sheet first to avoid mojibake/encoding duplicates
      // and prevent duplicate React keys during sorting!
      const uniqueKey = pubIdKey
        ? `${sheet.id}::id::${pubIdKey}`
        : `${sheet.id}::name::${nName}`;

      upsertJoined(seenPerSheet, uniqueKey, {
        uid: ins?.uid || `${sheet.id}::dir::${pubIdKey || nName}`,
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
    for (const [aggKey, act] of monthlyByPub.entries()) {
      if (aggKey.startsWith('name::') && normId(act.publisherId)) {
        // Already tracked under id:: key
        continue;
      }
      const nName = normName(act.publisherName);
      const actIdKey = normId(act.publisherId);
      const uniqueKey = actIdKey
        ? `${sheet.id}::id::${actIdKey}`
        : `${sheet.id}::name::${nName}`;
      if (seenPerSheet.has(uniqueKey)) continue;

      const parsedJoin =
        parseJoinDateMonth(act.joinDate) || act.firstNewMonth || null;
      if (!parsedJoin) continue;

      const ins =
        (actIdKey
          ? insightBySheetAndId.get(`${sheet.id}::${actIdKey}`)
          : undefined) || insightBySheetAndName.get(`${sheet.id}::${nName}`);

      const joinMonthMetrics = act.byMonth.get(parsedJoin.monthKey);

      upsertJoined(seenPerSheet, uniqueKey, {
        uid: ins?.uid || `${sheet.id}::pub::${actIdKey || nName}`,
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

  // Guarantee unique uids across the entire returned list so React sorting never scrambles DOM rows
  const usedUids = new Set<string>();
  const dedupedList: NewJoinedPublisher[] = [];
  for (const [key, item] of seenPerSheet.entries()) {
    let uid = item.uid;
    if (usedUids.has(uid)) {
      uid = `${item.uid}::${key}`;
    }
    let suffix = 1;
    while (usedUids.has(uid)) {
      uid = `${item.uid}::${suffix++}`;
    }
    usedUids.add(uid);
    dedupedList.push(uid === item.uid ? item : { ...item, uid });
  }

  // Filter by activeMonthKeys and searchQuery
  const allJoined = dedupedList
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
        p.region.toLowerCase().includes(q) ||
        (p.mediaType && p.mediaType.toLowerCase().includes(q)) ||
        (p.country && p.country.toLowerCase().includes(q))
      );
    })
    .sort((a, b) => {
      const mCmp = b.joiningMonthKey.localeCompare(a.joiningMonthKey);
      if (mCmp !== 0) return mCmp;
      const dCmp = compareNullableNumber(
        parseDateToTimestamp(a.joinDate, a.joiningMonthKey),
        parseDateToTimestamp(b.joinDate, b.joiningMonthKey),
        'desc'
      );
      if (dCmp !== 0) return dCmp;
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
