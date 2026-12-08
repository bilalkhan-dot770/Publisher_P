import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Mail,
  X,
} from 'lucide-react';
import {
  BonusEmailContext,
  OutreachRecord,
  OutreachStatus,
  PublisherInsight,
  PublisherSegment,
} from '../types/affiliate';
import {
  buildOutreachTemplate,
  buildPerformanceTableHtml,
  buildPerformanceTableText,
  formatCurrency,
  formatInt,
} from '../utils/analyzer';
import { buildBonusOutreachTemplate } from '../utils/bonusProgram';
import {
  buildSafeComposeUrl,
  buildSafeMailtoUrl,
  buildThreeMonthOutreachTemplate,
  getSavedOutlookMode,
  ThreeMonthStatus,
} from '../utils/threeMonthAnalysis';

interface OutreachDrawerProps {
  publisher: PublisherInsight | null;
  threeMonthStatus?: ThreeMonthStatus | null;
  bonusContext?: BonusEmailContext | null;
  contextSegment?: PublisherSegment | null;
  outreachRecord?: OutreachRecord;
  customEmail?: string;
  onSaveEmail: (uid: string, email: string) => void;
  onMarkContacted: (
    uid: string,
    record: OutreachRecord
  ) => void;
  onInspectPublisher?: (pub: PublisherInsight) => void;
  onClose: () => void;
}

export const OutreachDrawer: React.FC<OutreachDrawerProps> = ({
  publisher,
  threeMonthStatus,
  bonusContext,
  contextSegment,
  outreachRecord,
  customEmail,
  onSaveEmail,
  onMarkContacted,
  onInspectPublisher,
  onClose,
}) => {
  const [recipientEmail, setRecipientEmail] = useState('');
  const [senderName, setSenderName] = useState('Bilal');
  const [promoCode, setPromoCode] = useState('');
  const [commissionBump, setCommissionBump] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [note, setNote] = useState('');
  const [emailedDate, setEmailedDate] = useState(
    () => new Date().toISOString().slice(0, 10)
  );
  const [followUpDate, setFollowUpDate] = useState('');
  const [status, setStatus] = useState<OutreachStatus>('sent');
  const [includeTable, setIncludeTable] = useState<boolean>(true);
  const [copied, setCopied] = useState(false);
  const [copiedHtml, setCopiedHtml] = useState(false);

  useEffect(() => {
    if (!publisher) return;
    const todayIso = new Date().toISOString().slice(0, 10);
    setRecipientEmail(customEmail || publisher.email || '');
    setNote(outreachRecord?.note || '');
    setEmailedDate(
      outreachRecord?.emailedDate ||
        outreachRecord?.contactedAt?.slice(0, 10) ||
        todayIso
    );
    setFollowUpDate(outreachRecord?.followUpDate || '');
    setStatus(outreachRecord?.status || 'sent');
    const draft = bonusContext
      ? buildBonusOutreachTemplate(publisher, bonusContext, {
          promoCode,
          commissionBump,
          senderName,
          includePerformanceTable: includeTable,
        })
      : threeMonthStatus
        ? buildThreeMonthOutreachTemplate(publisher, threeMonthStatus, {
            promoCode,
            commissionBump,
            senderName,
            includePerformanceTable: includeTable,
          })
        : buildOutreachTemplate(publisher, {
            promoCode,
            commissionBump,
            senderName,
            includePerformanceTable: includeTable,
            outreachContext: contextSegment || undefined,
          });
    setSubject(draft.subject);
    setBody(draft.body);
  }, [
    publisher,
    threeMonthStatus,
    bonusContext,
    contextSegment,
    customEmail,
    outreachRecord,
  ]);

  const regenerateDraft = (
    nextSender: string,
    nextPromo: string,
    nextBump: string,
    nextIncludeTable = includeTable
  ) => {
    if (!publisher) return;
    const draft = bonusContext
      ? buildBonusOutreachTemplate(publisher, bonusContext, {
          senderName: nextSender,
          promoCode: nextPromo,
          commissionBump: nextBump,
          includePerformanceTable: nextIncludeTable,
        })
      : threeMonthStatus
        ? buildThreeMonthOutreachTemplate(publisher, threeMonthStatus, {
            senderName: nextSender,
            promoCode: nextPromo,
            commissionBump: nextBump,
            includePerformanceTable: nextIncludeTable,
          })
        : buildOutreachTemplate(publisher, {
            senderName: nextSender,
            promoCode: nextPromo,
            commissionBump: nextBump,
            includePerformanceTable: nextIncludeTable,
            outreachContext: contextSegment || undefined,
          });
    setSubject(draft.subject);
    setBody(draft.body);
  };

  if (!publisher) return null;

  const handleCopy = async () => {
    const text = `Subject: ${subject}\n\n${body}`;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCopyRichBody = async () => {
    const escapeHtml = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const textTable = buildPerformanceTableText(publisher);
    const htmlTable = buildPerformanceTableHtml(publisher);

    let htmlBody = '';
    if (body.includes(textTable)) {
      const [before, after] = body.split(textTable);
      const toParas = (chunk: string) =>
        chunk
          .trim()
          .split(/\n{2,}/)
          .filter(Boolean)
          .map(
            (p) =>
              `<p style="margin:0 0 10px;line-height:1.5;font-family:Arial,sans-serif;font-size:13px;color:#0f172a;">${escapeHtml(
                p
              ).replace(/\n/g, '<br/>')}</p>`
          )
          .join('');
      htmlBody = `${toParas(before)}${htmlTable}${toParas(after)}`;
    } else {
      const paras = body
        .split(/\n{2,}/)
        .filter(Boolean)
        .map(
          (p) =>
            `<p style="margin:0 0 10px;line-height:1.5;font-family:Arial,sans-serif;font-size:13px;color:#0f172a;">${escapeHtml(
              p
            ).replace(/\n/g, '<br/>')}</p>`
        )
        .join('');
      htmlBody = includeTable && publisher.history.length > 0 ? `${paras}${htmlTable}` : paras;
    }

    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([htmlBody], { type: 'text/html' }),
            'text/plain': new Blob([body], { type: 'text/plain' }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(body);
      }
    } catch {
      await navigator.clipboard.writeText(body);
    }
    setCopiedHtml(true);
    setTimeout(() => setCopiedHtml(false), 2500);
  };

  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
    recipientEmail
  )}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  const savedMode = getSavedOutlookMode();
  const outlookWebMode =
    savedMode === 'outlook_live' ? 'outlook_live' : 'outlook_office';
  const { url: outlookWebUrl } = buildSafeComposeUrl(
    outlookWebMode,
    recipientEmail,
    subject,
    body,
    publisher
  );

  const { url: mailtoUrl } = buildSafeMailtoUrl(
    recipientEmail,
    subject,
    body,
    publisher
  );

  const maxRev = Math.max(1, ...publisher.history.map((h) => h.revenue));

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white w-full max-w-2xl h-full overflow-y-auto border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-slate-900 truncate">
              {publisher.publisherName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {[
                publisher.network,
                publisher.region,
                publisher.sheetName,
                publisher.publisherId ? `ID ${publisher.publisherId}` : '',
                publisher.mediaType || '',
                publisher.joiningMonth || publisher.joinDate
                  ? `Joined ${publisher.joiningMonth || publisher.joinDate}`
                  : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-6 flex-1">
          {/* Diagnosis Summary */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex items-start justify-between gap-3">
            <div className="space-y-1.5">
              {bonusContext ? (
                <>
                  <div className="text-xs font-semibold text-slate-900">
                    {bonusContext.status === 'eligible'
                      ? `Bonus Unlocked: ${bonusContext.qualifiedTierName} — ${bonusContext.bonusRewardEarned}`
                      : bonusContext.nextTierName
                        ? `Bonus Target: ${bonusContext.nextTierName} (${bonusContext.nextTierReward})`
                        : 'New Publisher Bonus Program'}
                  </div>
                  <p className="text-xs text-slate-600">
                    Joined {bonusContext.joinDateDisplay} · {bonusContext.windowUsedLabel} sales:{' '}
                    {formatCurrency(bonusContext.achievedSalesLocal, bonusContext.currency)}
                  </p>
                </>
              ) : (
                <>
                  <div className="text-xs font-semibold text-slate-900">
                    Why flagged: {publisher.reasonSummary}
                  </div>
                  <p className="text-xs text-slate-600">
                    Recommended next step: {publisher.recommendedAction}
                  </p>
                </>
              )}
            </div>
            {onInspectPublisher && publisher.history.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onInspectPublisher(publisher);
                  onClose();
                }}
                className="shrink-0 text-xs font-medium text-blue-700 hover:underline whitespace-nowrap cursor-pointer"
              >
                Full Report →
              </button>
            )}
          </div>

          {/* Month-by-Month History */}
          {publisher.history.length > 0 && (
          <div>
            <h3 className="text-xs font-semibold text-slate-700 mb-2.5">
              Monthly Performance History
            </h3>
            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2 px-3">Month</th>
                    <th className="py-2 px-3 w-28">Trend</th>
                    <th className="py-2 px-3 text-right">Revenue</th>
                    <th className="py-2 px-3 text-right">Clicks</th>
                    <th className="py-2 px-3 text-right">Sales</th>
                    <th className="py-2 px-3 text-right">CR %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {publisher.history.map((h) => (
                    <tr key={h.monthKey}>
                      <td className="py-2 px-3 font-medium text-slate-800 whitespace-nowrap">
                        {h.monthLabel}
                      </td>
                      <td className="py-2 px-3">
                        <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              h.revenue === 0
                                ? 'bg-slate-200'
                                : publisher.segment === 'dropped'
                                  ? 'bg-red-500'
                                  : 'bg-blue-600'
                            }`}
                            style={{
                              width: `${Math.round((h.revenue / maxRev) * 100)}%`,
                            }}
                          />
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900 font-medium">
                        {formatCurrency(h.revenue, publisher.currency)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                        {formatInt(h.clicks)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600">
                        {formatInt(h.transactions)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">
                        {h.conversionRate.toFixed(2)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          )}

          {/* Email Composer */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Outreach Email Draft
              </h3>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeTable}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setIncludeTable(checked);
                    regenerateDraft(senderName, promoCode, commissionBump, checked);
                  }}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                />
                Include Monthly Sales &amp; Performance Table
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-600 block">
                  Publisher Email (saved locally)
                </span>
                <input
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => {
                    setRecipientEmail(e.target.value);
                    onSaveEmail(publisher.uid, e.target.value);
                  }}
                  placeholder="partner@publisher.com"
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 block">Your Sign-off Name</span>
                <input
                  type="text"
                  value={senderName}
                  onChange={(e) => {
                    setSenderName(e.target.value);
                    regenerateDraft(e.target.value, promoCode, commissionBump);
                  }}
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 block">
                  Exclusive Promo Code (optional)
                </span>
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => {
                    setPromoCode(e.target.value);
                    regenerateDraft(senderName, e.target.value, commissionBump);
                  }}
                  placeholder="e.g. PARTNER15"
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 block">
                  Commission Boost Offer (optional)
                </span>
                <input
                  type="text"
                  value={commissionBump}
                  onChange={(e) => {
                    setCommissionBump(e.target.value);
                    regenerateDraft(senderName, promoCode, e.target.value);
                  }}
                  placeholder="e.g. +3% CPA or 12% flat"
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </label>
            </div>

            <div className="space-y-2 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-600 block">Subject</span>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-slate-600 block">Message</span>
                <textarea
                  rows={14}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="w-full p-3 bg-white border border-slate-200 rounded-lg font-mono text-[12px] leading-relaxed text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyRichBody}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedHtml ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Copied Rich Table!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Body (HTML Table)
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy Subject &amp; Body
                  </>
                )}
              </button>

              <a
                href={outlookWebUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                Open in Outlook (Web)
                <ExternalLink className="w-3.5 h-3.5" />
              </a>

              <a
                href={gmailUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                Open in Gmail
                <ExternalLink className="w-3.5 h-3.5" />
              </a>

              <a
                href={mailtoUrl}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Mail className="w-3.5 h-3.5" />
                Mail App
              </a>
            </div>
          </div>

          {/* Outreach Log / Mark Contacted */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-900">
                Outreach Tracking &amp; Follow-Up Log
              </span>
              {outreachRecord && (
                <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Emailed{' '}
                  {outreachRecord.emailedDate ||
                    new Date(outreachRecord.contactedAt).toLocaleDateString()}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <label className="space-y-1">
                <span className="text-slate-600 block">Email Sent Date</span>
                <input
                  type="date"
                  value={emailedDate}
                  onChange={(e) => setEmailedDate(e.target.value)}
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-900"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 block">
                  Follow-Up Date (opt.)
                </span>
                <input
                  type="date"
                  value={followUpDate}
                  onChange={(e) => setFollowUpDate(e.target.value)}
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg font-mono text-slate-900"
                />
              </label>

              <label className="space-y-1">
                <span className="text-slate-600 block">Status</span>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as OutreachStatus)}
                  className="w-full h-9 px-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 font-medium cursor-pointer"
                >
                  <option value="sent">Email Sent</option>
                  <option value="follow_up">Follow-Up Needed</option>
                  <option value="replied">Replied</option>
                  <option value="resolved">Boosted / Resolved</option>
                </select>
              </label>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Optional note (e.g. Sent 15% promo code + requested newsletter slot)"
                className="flex-1 h-9 px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              />
              <button
                type="button"
                onClick={() => {
                  const dateIso =
                    emailedDate || new Date().toISOString().slice(0, 10);
                  onMarkContacted(publisher.uid, {
                    contactedAt: new Date(`${dateIso}T12:00:00`).toISOString(),
                    emailedDate: dateIso,
                    followUpDate: followUpDate || undefined,
                    status,
                    note,
                    segmentAtContact: publisher.segment,
                    publisherName: publisher.publisherName,
                    publisherId: publisher.publisherId,
                    email: recipientEmail || publisher.email,
                    network: publisher.network,
                    region: publisher.region,
                  });
                }}
                className="px-4 h-9 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                {outreachRecord ? 'Update Log' : 'Save Email Log'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
