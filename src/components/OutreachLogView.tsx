import React, { useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Download,
  Mail,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  OutreachRecord,
  OutreachStatus,
  PublisherInsight,
} from '../types/affiliate';

interface OutreachLogViewProps {
  publishers: PublisherInsight[];
  outreachMap: Record<string, OutreachRecord>;
  onSaveOutreach: (uid: string, record: OutreachRecord) => void;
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

export const OutreachLogView: React.FC<OutreachLogViewProps> = ({
  publishers,
  outreachMap,
  onSaveOutreach,
  onDeleteOutreach,
  onInspectPublisher,
  onOpenOutreachDrawer,
}) => {
  const todayIso = new Date().toISOString().slice(0, 10);

  const [pubSearch, setPubSearch] = useState('');
  const [selectedUid, setSelectedUid] = useState<string>('');
  const [emailedDate, setEmailedDate] = useState<string>(todayIso);
  const [followUpDate, setFollowUpDate] = useState<string>('');
  const [status, setStatus] = useState<OutreachStatus>('sent');
  const [note, setNote] = useState<string>('');
  const [savedBanner, setSavedBanner] = useState<string | null>(null);

  const [logSearch, setLogSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<OutreachStatus | 'all'>('all');

  const publisherByUid = useMemo(() => {
    const map = new Map<string, PublisherInsight>();
    for (const p of publishers) {
      map.set(p.uid, p);
    }
    return map;
  }, [publishers]);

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
      email: selectedPub.email,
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
        const email = livePub?.email || rec.email || '';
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
      .sort((a, b) => b.effDate.localeCompare(a.effDate));
  }, [outreachMap, publisherByUid, logSearch, statusFilter, todayIso]);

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

      {/* Log New Email Form */}
      <form
        onSubmit={handleLogEmail}
        className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Log Publisher Email &amp; Follow-Up
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select any publisher you emailed, record the date and notes, and
              track future follow-ups easily.
            </p>
          </div>
          {savedBanner && (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {savedBanner}
            </span>
          )}
        </div>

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
                    {p.publisherId ? ` (ID ${p.publisherId})` : ''} · {p.network}{' '}
                    {p.region}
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
              className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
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
              className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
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
              className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-4 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Email Record
            </button>
          </div>
        </div>
      </form>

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
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg cursor-pointer"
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
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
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
