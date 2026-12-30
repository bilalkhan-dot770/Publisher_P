import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Download,
  ListChecks,
  Mail,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import {
  LinkedSheet,
  OutreachRecord,
  OutreachStatus,
  PublisherInsight,
} from '../types/affiliate';
import { compareNullableNumber, parseDateToTimestamp } from '../utils/dateFormat';

interface OutreachLogViewProps {
  sheets: LinkedSheet[];
  publishers: PublisherInsight[];
  outreachMap: Record<string, OutreachRecord>;
  customEmails?: Record<string, string>;
  onSaveOutreach: (uid: string, record: OutreachRecord) => void;
  onSaveOutreachBatch: (records: Record<string, OutreachRecord>) => void;
  onDeleteOutreach: (uid: string) => void;
  onInspectPublisher: (pub: PublisherInsight) => void;
  onOpenOutreachDrawer: (pub: PublisherInsight) => void;
}

const STATUS_LABELS: Record<OutreachStatus, string> = {
  sent: 'Email Sent',
  follow_up: 'Follow-Up Needed',
  replied: 'Replied',
  resolved: 'Boosted / Resolved',
};

function normalizePubId(raw?: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const stripped = s.replace(/^0+/, '');
  return (stripped || s).toLowerCase();
}

function parsePastedIdList(raw: string): {
  ids: string[];
  duplicateCount: number;
  ignoredCount: number;
} {
  const headerIgnore = new Set([
    'id',
    'cid',
    'pid',
    'sid',
    'publisherid',
    'publisher id',
    'partnerid',
    'partner id',
    'mediapartnerid',
    'media partner id',
    'pub id',
    'affiliate id',
    'account id',
  ]);

  const segments = raw.split(/[\r\n,;\t]+/);
  const seen = new Set<string>();
  const ids: string[] = [];
  let duplicateCount = 0;
  let ignoredCount = 0;

  for (const seg of segments) {
    const trimmed = seg.trim();
    if (!trimmed) continue;

    const lower = trimmed.toLowerCase();
    if (
      trimmed === '-' ||
      trimmed === '--' ||
      trimmed === '—' ||
      lower === 'n/a' ||
      lower === 'na' ||
      lower === 'none' ||
      lower === 'null' ||
      lower.startsWith('not in ') ||
      headerIgnore.has(lower)
    ) {
      ignoredCount++;
      continue;
    }

    // If a line contains multiple space-separated IDs (each having digits or compact token), split them
    const spaceParts = trimmed.split(/\s+/).filter(Boolean);
    const tokens =
      spaceParts.length > 1 && spaceParts.every((p) => /\d/.test(p))
        ? spaceParts
        : spaceParts.length === 1
          ? spaceParts
          : [];

    if (tokens.length === 0) {
      ignoredCount++;
      continue;
    }

    for (const tok of tokens) {
      const clean = tok.trim();
      const norm = normalizePubId(clean);
      if (!norm || headerIgnore.has(clean.toLowerCase())) {
        ignoredCount++;
        continue;
      }
      if (seen.has(norm)) {
        duplicateCount++;
        continue;
      }
      seen.add(norm);
      ids.push(clean);
    }
  }

  return { ids, duplicateCount, ignoredCount };
}

interface MatchedCandidate {
  uid: string;
  sheetId: string;
  sheetName: string;
  publisherName: string;
  publisherId: string;
  email?: string;
  network: string;
  region: string;
  segmentAtContact: OutreachRecord['segmentAtContact'];
  livePub?: PublisherInsight;
}

export const OutreachLogView: React.FC<OutreachLogViewProps> = ({
  sheets,
  publishers,
  outreachMap,
  customEmails = {},
  onSaveOutreach,
  onSaveOutreachBatch,
  onDeleteOutreach,
  onInspectPublisher,
  onOpenOutreachDrawer,
}) => {
  const todayIso = new Date().toISOString().slice(0, 10);

  const [entryMode, setEntryMode] = useState<'single' | 'bulk'>('single');

  // Single mode state
  const [pubSearch, setPubSearch] = useState('');
  const [selectedUid, setSelectedUid] = useState<string>('');
  const [emailedDate, setEmailedDate] = useState<string>(todayIso);
  const [followUpDate, setFollowUpDate] = useState<string>('');
  const [status, setStatus] = useState<OutreachStatus>('sent');
  const [note, setNote] = useState<string>('');
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  // Bulk mode state
  const defaultSheetId = useMemo(() => {
    const withPubs = sheets.find(
      (s) =>
        s.publisherRows.length > 0 || (s.directoryPublishers?.length || 0) > 0
    );
    return withPubs?.id || sheets[0]?.id || 'all';
  }, [sheets]);

  const [bulkSheetId, setBulkSheetId] = useState<string>(defaultSheetId);
  const [bulkIdsInput, setBulkIdsInput] = useState<string>('');
  const [loadedQuery, setLoadedQuery] = useState<{
    sheetId: string;
    ids: string[];
    duplicateCount: number;
    ignoredCount: number;
  } | null>(null);
  const [selectedBulkUids, setSelectedBulkUids] = useState<Set<string>>(
    () => new Set()
  );

  // History filter state
  const [logSearch, setLogSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<OutreachStatus | 'all'>('all');

  const publisherByUid = useMemo(() => {
    const map = new Map<string, PublisherInsight>();
    for (const p of publishers) {
      map.set(p.uid, p);
    }
    return map;
  }, [publishers]);

  // Build per-sheet lookup by normalized publisherId covering analyzed insights + directoryPublishers + raw rows
  const { idIndexBySheet, sheetIdCounts } = useMemo(() => {
    const bySheet = new Map<string, Map<string, MatchedCandidate>>();
    const countMap = new Map<string, number>();

    for (const s of sheets) {
      bySheet.set(s.id, new Map<string, MatchedCandidate>());
    }

    // 1. Primary: PublisherInsight objects
    for (const p of publishers) {
      const idKey = normalizePubId(p.publisherId);
      if (!idKey) continue;
      let m = bySheet.get(p.sheetId);
      if (!m) {
        m = new Map<string, MatchedCandidate>();
        bySheet.set(p.sheetId, m);
      }
      if (!m.has(idKey)) {
        m.set(idKey, {
          uid: p.uid,
          sheetId: p.sheetId,
          sheetName: p.sheetName,
          publisherName: p.publisherName,
          publisherId: p.publisherId!,
          email: customEmails[p.uid] || p.email,
          network: p.network,
          region: p.region,
          segmentAtContact: p.segment,
          livePub: p,
        });
      }
    }

    // 2. Secondary: directoryPublishers (captures $0-sales / Publisher Trend / All Partners entries too)
    for (const s of sheets) {
      const m = bySheet.get(s.id) || new Map<string, MatchedCandidate>();
      for (const dir of s.directoryPublishers || []) {
        const idKey = normalizePubId(dir.publisherId);
        if (!idKey || m.has(idKey)) continue;
        const normName = dir.publisherName
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim();
        const uid = `${s.id}::dir::${dir.publisherId || normName}`;
        m.set(idKey, {
          uid,
          sheetId: s.id,
          sheetName: s.name,
          publisherName: dir.publisherName,
          publisherId: dir.publisherId!,
          email: customEmails[uid] || dir.email,
          network: s.network,
          region: s.region,
          segmentAtContact: 'new',
        });
      }
      bySheet.set(s.id, m);
      countMap.set(s.id, m.size);
    }

    return { idIndexBySheet: bySheet, sheetIdCounts: countMap };
  }, [sheets, publishers, customEmails]);

  const effectiveBulkSheetId =
    bulkSheetId === 'all' || sheets.some((s) => s.id === bulkSheetId)
      ? bulkSheetId
      : defaultSheetId;

  const liveParsedInput = useMemo(
    () => parsePastedIdList(bulkIdsInput),
    [bulkIdsInput]
  );

  // Compute matched & unmatched lists for the currently loaded query
  const loadedMatches = useMemo(() => {
    if (!loadedQuery) return null;
    const matched: MatchedCandidate[] = [];
    const unmatched: string[] = [];
    const seenUids = new Set<string>();

    const targetSheetIds =
      loadedQuery.sheetId === 'all'
        ? sheets.map((s) => s.id)
        : [loadedQuery.sheetId];

    for (const rawId of loadedQuery.ids) {
      const idKey = normalizePubId(rawId);
      let foundAny = false;
      for (const sId of targetSheetIds) {
        const candidate = idIndexBySheet.get(sId)?.get(idKey);
        if (candidate) {
          foundAny = true;
          if (!seenUids.has(candidate.uid)) {
            seenUids.add(candidate.uid);
            matched.push(candidate);
          }
        }
      }
      if (!foundAny) {
        unmatched.push(rawId);
      }
    }

    return {
      matched,
      unmatched,
      duplicateCount: loadedQuery.duplicateCount,
      ignoredCount: loadedQuery.ignoredCount,
    };
  }, [loadedQuery, sheets, idIndexBySheet]);

  const runLoadMatches = (overrideSheetId?: string) => {
    const parsed = parsePastedIdList(bulkIdsInput);
    const targetSheetId = overrideSheetId ?? effectiveBulkSheetId;
    setLoadedQuery({
      sheetId: targetSheetId,
      ...parsed,
    });

    const targetSheetIds =
      targetSheetId === 'all' ? sheets.map((s) => s.id) : [targetSheetId];
    const nextSelected = new Set<string>();
    for (const rawId of parsed.ids) {
      const idKey = normalizePubId(rawId);
      for (const sId of targetSheetIds) {
        const candidate = idIndexBySheet.get(sId)?.get(idKey);
        if (candidate && !outreachMap[candidate.uid]) {
          nextSelected.add(candidate.uid);
        }
      }
    }
    // If all matched items are already in log, pre-select them so user can update or inspect cleanly
    if (nextSelected.size === 0) {
      for (const rawId of parsed.ids) {
        const idKey = normalizePubId(rawId);
        for (const sId of targetSheetIds) {
          const candidate = idIndexBySheet.get(sId)?.get(idKey);
          if (candidate) nextSelected.add(candidate.uid);
        }
      }
    }
    setSelectedBulkUids(nextSelected);
  };

  const handleBulkSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!loadedMatches) return;

    const toSave = loadedMatches.matched.filter((m) =>
      selectedBulkUids.has(m.uid)
    );
    if (toSave.length === 0) return;

    const batch: Record<string, OutreachRecord> = {};
    const contactedAt = emailedDate
      ? new Date(`${emailedDate}T12:00:00`).toISOString()
      : new Date().toISOString();

    for (const item of toSave) {
      batch[item.uid] = {
        contactedAt,
        emailedDate: emailedDate || todayIso,
        followUpDate: followUpDate || undefined,
        status,
        note: note.trim(),
        segmentAtContact: item.segmentAtContact,
        publisherName: item.publisherName,
        publisherId: item.publisherId,
        email: item.email,
        network: item.network,
        region: item.region,
      };
    }

    onSaveOutreachBatch(batch);

    const sheetLabel =
      effectiveBulkSheetId === 'all'
        ? 'All Sheets'
        : sheets.find((s) => s.id === effectiveBulkSheetId)?.name ||
          'selected sheet';

    setSavedBanner(
      `Added ${toSave.length} publisher${toSave.length === 1 ? '' : 's'} (${sheetLabel}) on ${emailedDate || todayIso}`
    );
    setTimeout(() => setSavedBanner(null), 5000);
    setBulkIdsInput('');
    setLoadedQuery(null);
    setSelectedBulkUids(new Set());
    setNote('');
    setFollowUpDate('');
  };

  // Filter picker list so user can quickly locate any of 900+ publishers by name, ID, or email
  const pickerCandidates = useMemo(() => {
    const q = pubSearch.trim().toLowerCase();
    const sorted = [...publishers].sort((a, b) =>
      a.publisherName.localeCompare(b.publisherName)
    );
    if (!q) return sorted.slice(0, 250);
    return sorted
      .filter(
        (p) =>
          p.publisherName.toLowerCase().includes(q) ||
          (p.publisherId && p.publisherId.toLowerCase().includes(q)) ||
          (p.email && p.email.toLowerCase().includes(q)) ||
          p.network.toLowerCase().includes(q) ||
          p.region.toLowerCase().includes(q)
      )
      .slice(0, 250);
  }, [publishers, pubSearch]);

  const effectiveSelectedUid =
    selectedUid && publisherByUid.has(selectedUid)
      ? selectedUid
      : pickerCandidates[0]?.uid || '';

  const selectedPub = effectiveSelectedUid
    ? publisherByUid.get(effectiveSelectedUid)
    : undefined;

  const handleLogEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPub) return;

    onSaveOutreach(selectedPub.uid, {
      contactedAt: emailedDate
        ? new Date(`${emailedDate}T12:00:00`).toISOString()
        : new Date().toISOString(),
      emailedDate: emailedDate || todayIso,
      followUpDate: followUpDate || undefined,
      status,
      note: note.trim(),
      segmentAtContact: selectedPub.segment,
      publisherName: selectedPub.publisherName,
      publisherId: selectedPub.publisherId,
      email: customEmails[selectedPub.uid] || selectedPub.email,
      network: selectedPub.network,
      region: selectedPub.region,
    });

    setNote('');
    setFollowUpDate('');
    setSavedBanner(`Logged email to ${selectedPub.publisherName} on ${emailedDate}`);
    setTimeout(() => setSavedBanner(null), 4000);
  };

  const entries = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return Object.entries(outreachMap)
      .map(([uid, rec]) => {
        const livePub = publisherByUid.get(uid);
        const effDate = rec.emailedDate || rec.contactedAt.slice(0, 10);
        const effStatus: OutreachStatus = rec.status || 'sent';
        const name = livePub?.publisherName || rec.publisherName || 'Unknown Publisher';
        const pubId = livePub?.publisherId || rec.publisherId || '';
        const email = customEmails[uid] || livePub?.email || rec.email || '';
        const network = livePub?.network || rec.network || '';
        const region = livePub?.region || rec.region || '';

        return {
          uid,
          rec,
          livePub,
          effDate,
          effStatus,
          name,
          pubId,
          email,
          network,
          region,
          isOverdue:
            Boolean(rec.followUpDate) &&
            rec.followUpDate! <= todayIso &&
            effStatus !== 'replied' &&
            effStatus !== 'resolved',
        };
      })
      .filter((item) => {
        if (statusFilter !== 'all' && item.effStatus !== statusFilter) {
          return false;
        }
        if (!q) return true;
        return (
          item.name.toLowerCase().includes(q) ||
          item.pubId.toLowerCase().includes(q) ||
          item.email.toLowerCase().includes(q) ||
          item.network.toLowerCase().includes(q) ||
          item.region.toLowerCase().includes(q) ||
          item.rec.note.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const cmp = compareNullableNumber(
          parseDateToTimestamp(a.effDate),
          parseDateToTimestamp(b.effDate),
          'desc'
        );
        if (cmp !== 0) return cmp;
        return a.name.localeCompare(b.name);
      });
  }, [outreachMap, publisherByUid, customEmails, logSearch, statusFilter, todayIso]);

  const counts = useMemo(() => {
    const all = Object.values(outreachMap);
    const followUpsDue = all.filter(
      (r) =>
        r.followUpDate &&
        r.followUpDate <= todayIso &&
        r.status !== 'replied' &&
        r.status !== 'resolved'
    ).length;
    const replied = all.filter((r) => r.status === 'replied').length;
    const followUp = all.filter((r) => r.status === 'follow_up').length;
    return {
      total: all.length,
      followUpsDue,
      replied,
      followUp,
    };
  }, [outreachMap, todayIso]);

  const handleExportCsv = () => {
    const headers = [
      'Publisher Name',
      'Publisher ID',
      'Network',
      'Region',
      'Email Address',
      'Email Sent Date',
      'Follow-Up Date',
      'Status',
      'Segment When Emailed',
      'Notes',
    ];
    const rows = entries.map((e) => [
      e.name,
      e.pubId,
      e.network,
      e.region,
      e.email,
      e.effDate,
      e.rec.followUpDate || '',
      STATUS_LABELS[e.effStatus],
      e.rec.segmentAtContact,
      e.rec.note,
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `publisher-email-log-${todayIso}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedBulkCount = loadedMatches
    ? loadedMatches.matched.filter((m) => selectedBulkUids.has(m.uid)).length
    : 0;
  const alreadyLoggedInMatchesCount = loadedMatches
    ? loadedMatches.matched.filter((m) => Boolean(outreachMap[m.uid])).length
    : 0;

  return (
    <div className="space-y-6">
      {/* Top KPI Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Total Publishers Emailed
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {counts.total}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Follow-Ups Due / Overdue
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
            {counts.followUpsDue}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Marked Follow-Up Needed
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {counts.followUp}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-medium text-slate-500">
            Replies Logged
          </div>
          <div className="mt-1.5 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {counts.replied}
          </div>
        </div>
      </div>

      {/* Log New Email Form (Single or Bulk IDs) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Email History &amp; Follow-Ups
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Keep track of partners you already contacted. Add one partner at a
              time, or paste a list of IDs to save many at once.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {savedBanner && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                {savedBanner}
              </span>
            )}

            <div
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
              role="tablist"
              aria-label="Email logging mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={entryMode === 'single'}
                onClick={() => setEntryMode('single')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  entryMode === 'single'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                Single Publisher
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={entryMode === 'bulk'}
                onClick={() => setEntryMode('bulk')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  entryMode === 'bulk'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Bulk Add by IDs
              </button>
            </div>
          </div>
        </div>

        {entryMode === 'single' ? (
          <form onSubmit={handleLogEmail} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
              <div className="md:col-span-3 space-y-1">
                <span className="text-slate-600 block font-medium">
                  Find Publisher
                </span>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={pubSearch}
                    onChange={(e) => setPubSearch(e.target.value)}
                    placeholder="Type name, ID, or email..."
                    className="w-full h-9 pl-8 pr-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="md:col-span-4 space-y-1">
                <span className="text-slate-600 block font-medium">
                  Select Publisher ({pickerCandidates.length})
                </span>
                <select
                  value={effectiveSelectedUid}
                  onChange={(e) => setSelectedUid(e.target.value)}
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                >
                  {pickerCandidates.length === 0 ? (
                    <option value="">No publishers match search</option>
                  ) : (
                    pickerCandidates.map((p) => (
                      <option key={p.uid} value={p.uid}>
                        {p.publisherName}
                        {p.publisherId ? ` (ID ${p.publisherId})` : ''} ·{' '}
                        {p.network} {p.region}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <label className="md:col-span-2 space-y-1">
                <span className="text-slate-600 block font-medium">
                  Email Sent Date
                </span>
                <input
                  type="date"
                  value={emailedDate}
                  onChange={(e) => setEmailedDate(e.target.value)}
                  required
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </label>

              <label className="md:col-span-3 space-y-1">
                <span className="text-slate-600 block font-medium">
                  Follow-Up Date (optional)
                </span>
                <input
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end">
              <label className="md:col-span-3 space-y-1">
                <span className="text-slate-600 block font-medium">Status</span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as OutreachStatus)}
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                >
                  <option value="sent">Email Sent</option>
                  <option value="follow_up">Follow-Up Needed</option>
                  <option value="replied">Replied</option>
                  <option value="resolved">Boosted / Resolved</option>
                </select>
              </label>

              <label className="md:col-span-6 space-y-1">
                <span className="text-slate-600 block font-medium">
                  Notes / Offer Sent
                </span>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="e.g. Sent recovery email + 15% exclusive promo code, check back next week"
                  className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </label>

              <div className="md:col-span-3 flex items-center gap-2">
                <button
                  type="submit"
                  disabled={!selectedPub}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-4 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Save Email Record
                </button>
              </div>
            </div>
          </form>
        ) : (
          <form onSubmit={handleBulkSave} className="space-y-4">
            {/* Step 1 & Step 2 */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
              <div className="lg:col-span-4 space-y-1.5">
                <label className="text-slate-700 block font-medium">
                  1. Select Sheet / Tracker
                </label>
                <select
                  value={effectiveBulkSheetId}
                  onChange={(e) => {
                    const nextSheet = e.target.value;
                    setBulkSheetId(nextSheet);
                    if (loadedQuery && bulkIdsInput.trim()) {
                      runLoadMatches(nextSheet);
                    }
                  }}
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                >
                  {sheets.map((s) => {
                    const idCount = sheetIdCounts.get(s.id) || 0;
                    return (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.network} {s.region} · {idCount} IDs)
                      </option>
                    );
                  })}
                  {sheets.length > 1 && (
                    <option value="all">
                      All Connected Sheets ({sheets.length} trackers)
                    </option>
                  )}
                </select>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Pick the tracker sheet first so IDs match the exact network
                  and region.
                </p>
              </div>

              <div className="lg:col-span-8 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="bulk-publisher-ids"
                    className="text-slate-700 font-medium"
                  >
                    2. Paste Publisher / Partner IDs (one per line, comma, or
                    space separated)
                  </label>
                  <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {liveParsedInput.ids.length} unique ID
                    {liveParsedInput.ids.length === 1 ? '' : 's'} detected
                    {liveParsedInput.duplicateCount > 0
                      ? ` · ${liveParsedInput.duplicateCount} duplicates skipped`
                      : ''}
                  </span>
                </div>

                <textarea
                  id="bulk-publisher-ids"
                  rows={4}
                  value={bulkIdsInput}
                  onChange={(e) => setBulkIdsInput(e.target.value)}
                  placeholder={`Paste PublisherID column directly from Google Sheets / Excel, e.g.\n4093372\n2179451\n4453907\n4824151`}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums text-xs text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600 resize-y"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Matches both monthly sales tabs and directory tabs (e.g.
                    Publisher Trend, Partner Details, All Partners).
                  </span>
                  <div className="flex items-center gap-2">
                    {(bulkIdsInput || loadedQuery) && (
                      <button
                        type="button"
                        onClick={() => {
                          setBulkIdsInput('');
                          setLoadedQuery(null);
                          setSelectedBulkUids(new Set());
                        }}
                        className="h-8 px-3 text-xs font-medium text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={liveParsedInput.ids.length === 0}
                      onClick={() => runLoadMatches()}
                      className="inline-flex items-center gap-1.5 h-8 px-3.5 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <ListChecks className="w-3.5 h-3.5" />
                      Load Matched Publishers ({liveParsedInput.ids.length})
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Step 3: Loaded Preview & Batch Fields */}
            {loadedMatches && (
              <div className="pt-4 border-t border-slate-200 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-semibold text-slate-900">
                      3. Loaded Publishers Preview
                    </span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-medium text-emerald-700 font-mono tabular-nums">
                      {loadedMatches.matched.length} matched
                    </span>
                    {alreadyLoggedInMatchesCount > 0 && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-amber-700 font-mono tabular-nums">
                          {alreadyLoggedInMatchesCount} already in log
                        </span>
                      </>
                    )}
                    {loadedMatches.unmatched.length > 0 && (
                      <>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-red-700 font-mono tabular-nums">
                          {loadedMatches.unmatched.length} not found
                        </span>
                      </>
                    )}
                  </div>

                  {loadedMatches.matched.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span className="text-slate-500 font-mono tabular-nums">
                        {selectedBulkCount} of {loadedMatches.matched.length}{' '}
                        selected
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedBulkUids(
                            new Set(loadedMatches.matched.map((m) => m.uid))
                          )
                        }
                        className="text-blue-700 hover:underline font-medium cursor-pointer whitespace-nowrap"
                      >
                        Select all
                      </button>
                      {alreadyLoggedInMatchesCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedBulkUids(
                              new Set(
                                loadedMatches.matched
                                  .filter((m) => !outreachMap[m.uid])
                                  .map((m) => m.uid)
                              )
                            )
                          }
                          className="text-blue-700 hover:underline font-medium cursor-pointer whitespace-nowrap"
                        >
                          Select only new
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedBulkUids(new Set())}
                        className="text-slate-600 hover:underline font-medium cursor-pointer whitespace-nowrap"
                      >
                        Deselect all
                      </button>
                    </div>
                  )}
                </div>

                {loadedMatches.unmatched.length > 0 && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-medium">
                        {loadedMatches.unmatched.length} ID
                        {loadedMatches.unmatched.length === 1 ? '' : 's'} not
                        found in selected sheet:
                      </span>{' '}
                      <span className="font-mono tabular-nums">
                        {loadedMatches.unmatched.slice(0, 30).join(', ')}
                        {loadedMatches.unmatched.length > 30
                          ? ` (+${loadedMatches.unmatched.length - 30} more)`
                          : ''}
                      </span>
                    </div>
                  </div>
                )}

                {loadedMatches.matched.length > 0 ? (
                  <>
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <div className="max-h-64 overflow-y-auto">
                        <table className="w-full text-left border-collapse">
                          <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                            <tr>
                              <th className="py-2 px-3 w-9">
                                <input
                                  type="checkbox"
                                  aria-label="Toggle all matched publishers"
                                  checked={
                                    selectedBulkCount > 0 &&
                                    selectedBulkCount ===
                                      loadedMatches.matched.length
                                  }
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedBulkUids(
                                        new Set(
                                          loadedMatches.matched.map(
                                            (m) => m.uid
                                          )
                                        )
                                      );
                                    } else {
                                      setSelectedBulkUids(new Set());
                                    }
                                  }}
                                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                                />
                              </th>
                              <th className="py-2 px-3">Publisher Name</th>
                              <th className="py-2 px-3">Publisher ID</th>
                              <th className="py-2 px-3">Network &amp; Region</th>
                              <th className="py-2 px-3">Log Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-xs">
                            {loadedMatches.matched.map((item) => {
                              const existingRec = outreachMap[item.uid];
                              const checked = selectedBulkUids.has(item.uid);
                              return (
                                <tr
                                  key={item.uid}
                                  onClick={() => {
                                    setSelectedBulkUids((prev) => {
                                      const next = new Set(prev);
                                      if (next.has(item.uid)) {
                                        next.delete(item.uid);
                                      } else {
                                        next.add(item.uid);
                                      }
                                      return next;
                                    });
                                  }}
                                  className={`cursor-pointer transition-colors ${
                                    checked
                                      ? 'bg-blue-50/40 hover:bg-blue-50/70'
                                      : 'hover:bg-slate-50'
                                  }`}
                                >
                                  <td
                                    className="py-2 px-3"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        setSelectedBulkUids((prev) => {
                                          const next = new Set(prev);
                                          if (e.target.checked) {
                                            next.add(item.uid);
                                          } else {
                                            next.delete(item.uid);
                                          }
                                          return next;
                                        });
                                      }}
                                      className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                                    />
                                  </td>
                                  <td className="py-2 px-3">
                                    <div className="font-medium text-slate-900">
                                      {item.publisherName}
                                    </div>
                                    {item.email && (
                                      <div className="text-[11px] text-slate-500">
                                        {item.email}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                    {item.publisherId}
                                  </td>
                                  <td className="py-2 px-3 whitespace-nowrap text-slate-700">
                                    {item.network} {item.region}
                                  </td>
                                  <td className="py-2 px-3 whitespace-nowrap">
                                    {existingRec ? (
                                      <span className="text-amber-700 font-medium font-mono tabular-nums">
                                        Logged{' '}
                                        {existingRec.emailedDate ||
                                          existingRec.contactedAt.slice(0, 10)}
                                      </span>
                                    ) : (
                                      <span className="text-emerald-700 font-medium">
                                        Ready to add
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs items-end">
                      <label className="md:col-span-2 space-y-1">
                        <span className="text-slate-600 block font-medium">
                          Email Sent Date
                        </span>
                        <input
                          type="date"
                          value={emailedDate}
                          onChange={(e) => setEmailedDate(e.target.value)}
                          required
                          className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                        />
                      </label>

                      <label className="md:col-span-2 space-y-1">
                        <span className="text-slate-600 block font-medium">
                          Follow-Up (optional)
                        </span>
                        <input
                          type="date"
                          value={followUpDate}
                          onChange={(e) => setFollowUpDate(e.target.value)}
                          className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono tabular-nums text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                        />
                      </label>

                      <label className="md:col-span-2 space-y-1">
                        <span className="text-slate-600 block font-medium">
                          Status
                        </span>
                        <select
                          value={status}
                          onChange={(e) =>
                            setStatus(e.target.value as OutreachStatus)
                          }
                          className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                        >
                          <option value="sent">Email Sent</option>
                          <option value="follow_up">Follow-Up Needed</option>
                          <option value="replied">Replied</option>
                          <option value="resolved">Boosted / Resolved</option>
                        </select>
                      </label>

                      <label className="md:col-span-3 space-y-1">
                        <span className="text-slate-600 block font-medium">
                          Notes / Offer Sent (applies to all)
                        </span>
                        <input
                          type="text"
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="e.g. CJ US recovery batch + 15% offer"
                          className="w-full h-9 px-3 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                        />
                      </label>

                      <div className="md:col-span-3 flex items-center">
                        <button
                          type="submit"
                          disabled={selectedBulkCount === 0}
                          className="w-full inline-flex items-center justify-center gap-1.5 h-9 px-4 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add {selectedBulkCount} Publisher
                          {selectedBulkCount === 1 ? '' : 's'} to Log
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-500 py-2">
                    None of the pasted IDs matched this sheet. Try selecting a
                    different tracker sheet or choosing{' '}
                    <strong>All Connected Sheets</strong> above.
                  </p>
                )}
              </div>
            )}
          </form>
        )}
      </div>

      {/* Saved Outreach History Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Emailed Publishers &amp; Follow-Up History
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Update status inline, open full publisher stats, or launch a
              follow-up email draft
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search logged emails..."
                className="h-8 pl-8 pr-3 w-48 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <select
              aria-label="Filter email log by status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as OutreachStatus | 'all')
              }
              className="h-8 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-800 cursor-pointer"
            >
              <option value="all">All Statuses</option>
              <option value="sent">Email Sent</option>
              <option value="follow_up">Follow-Up Needed</option>
              <option value="replied">Replied</option>
              <option value="resolved">Boosted / Resolved</option>
            </select>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={entries.length === 0}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                <th className="py-2.5 px-4">Publisher Name</th>
                <th className="py-2.5 px-3">Publisher ID</th>
                <th className="py-2.5 px-3">Network &amp; Region</th>
                <th className="py-2.5 px-3">Email Date</th>
                <th className="py-2.5 px-3">Follow-Up Date</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Notes</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {entries.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-12 text-center text-sm text-slate-500"
                  >
                    No emailed publishers logged yet. Use the form above or
                    click <strong>Analyze / Email</strong> on any publisher to
                    record outreach.
                  </td>
                </tr>
              ) : (
                entries.map((item) => (
                  <tr
                    key={item.uid}
                    className="hover:bg-slate-50 transition-colors"
                  >
                    <td className="py-3 px-4 max-w-[220px]">
                      {item.livePub ? (
                        <button
                          type="button"
                          onClick={() => onInspectPublisher(item.livePub!)}
                          className="font-medium text-slate-900 hover:text-blue-700 hover:underline truncate block max-w-full text-left cursor-pointer"
                        >
                          {item.name}
                        </button>
                      ) : (
                        <div className="font-medium text-slate-900 truncate">
                          {item.name}
                        </div>
                      )}
                      {item.email && (
                        <div className="text-[11px] text-slate-500 truncate">
                          {item.email}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {item.pubId || '—'}
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap text-slate-700 font-medium">
                      {item.network} {item.region}
                    </td>

                    <td className="py-3 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {item.effDate}
                      </span>
                    </td>

                    <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                      {item.rec.followUpDate ? (
                        <span
                          className={
                            item.isOverdue
                              ? 'text-amber-700 font-semibold'
                              : 'text-slate-700'
                          }
                        >
                          {item.rec.followUpDate}
                          {item.isOverdue ? ' (Due)' : ''}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td className="py-3 px-3 whitespace-nowrap">
                      <select
                        value={item.effStatus}
                        onChange={(e) =>
                          onSaveOutreach(item.uid, {
                            ...item.rec,
                            status: e.target.value as OutreachStatus,
                          })
                        }
                        className={`h-7 px-2 text-[11px] font-medium rounded-md border cursor-pointer ${
                          item.effStatus === 'replied' ||
                          item.effStatus === 'resolved'
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                            : item.effStatus === 'follow_up'
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        <option value="sent">Email Sent</option>
                        <option value="follow_up">Follow-Up Needed</option>
                        <option value="replied">Replied</option>
                        <option value="resolved">Boosted / Resolved</option>
                      </select>
                    </td>

                    <td className="py-3 px-3 max-w-[260px] text-slate-600">
                      <div className="truncate" title={item.rec.note}>
                        {item.rec.note || '—'}
                      </div>
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {item.livePub && (
                          <button
                            type="button"
                            onClick={() => onOpenOutreachDrawer(item.livePub!)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <Mail className="w-3 h-3" />
                            Follow-up
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteOutreach(item.uid)}
                          title="Remove log entry"
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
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
  );
};
