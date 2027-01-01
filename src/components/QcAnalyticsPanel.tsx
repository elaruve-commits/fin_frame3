import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../services/api';

interface QcAnalyticsSummary {
  generatedAt: string;
  certifications: {
    total: number;
    certified: number;
    stale: number;
    failed: number;
    byKind: Array<{
      kind: string;
      total: number;
      certified: number;
      stale: number;
      failed: number;
    }>;
  };
  audits: {
    totalRuns: number;
    passedRuns: number;
    blockedRuns: number;
    passRatePct: number;
    slowMotionToleratedRuns: number;
    previewRunsCount: number;
    topBlockerReasons: Array<{ reason: string; count: number }>;
  };
  repairs: {
    totalAttempts: number;
    succeededAttempts: number;
    escalatedAttempts: number;
    autoRepairSuccessRatePct: number;
    topTriggerReasons: Array<{ reason: string; count: number }>;
  };
  reviewQueue: {
    pending: number;
    approved: number;
    rejected: number;
  };
  diversity: {
    averageScore: number;
    evaluatedCount: number;
    lowDiversityCount: number;
    topRepeatedAxes: Array<{ axis: string; count: number }>;
  };
  renderFallbacks: {
    recentCompletedCount: number;
    partialFallbackCount: number;
    fullFallbackCount: number;
  };
}

interface QcReviewItem {
  id: number;
  entityType: string;
  entityId: string;
  jobId: string | null;
  scriptId: number | null;
  reasonCode: string;
  confidenceScore: number;
  evidence: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  reviewerNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

const KIND_LABELS: Record<string, string> = {
  doc_template: 'Render Templates',
  thumbnail_style: 'Thumbnail Styles',
  opening_type: 'Opening Types',
  outro_variant: 'Outro Variants',
};

export const QcAnalyticsPanel: React.FC = () => {
  const queryClient = useQueryClient();
  const [queueFilter, setQueueFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [notesById, setNotesById] = useState<Record<number, string>>({});
  const [flashMsg, setFlashMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const analyticsQuery = useQuery<QcAnalyticsSummary>({
    queryKey: ['mb-qc-analytics'],
    queryFn: () => apiFetch<QcAnalyticsSummary>('/mb/qc/analytics'),
    refetchInterval: 20_000,
  });

  const queueQuery = useQuery<{ items: QcReviewItem[] }>({
    queryKey: ['mb-qc-review-queue', queueFilter],
    queryFn: () => apiFetch<{ items: QcReviewItem[] }>(`/mb/qc/review-queue?status=${queueFilter}`),
    refetchInterval: 15_000,
  });

  const certifyMut = useMutation({
    mutationFn: () =>
      apiFetch<{ totalChecked: number; certifiedCount: number; failedCount: number; staleInvalidatedCount: number }>(
        '/mb/qc/certify-templates',
        { method: 'POST', body: JSON.stringify({ deepRasterCheck: true }) }
      ),
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['mb-qc-analytics'] });
      queryClient.invalidateQueries({ queryKey: ['mb-render-templates'] });
      setFlashMsg({
        ok: res.failedCount === 0,
        text: `Certified ${res.certifiedCount}/${res.totalChecked} composition specs (${res.failedCount} failed, ${res.staleInvalidatedCount} stale invalidated).`,
      });
    },
    onError: (err) => {
      setFlashMsg({ ok: false, text: err instanceof Error ? err.message : 'Certification run failed.' });
    },
  });

  const resolveMut = useMutation({
    mutationFn: (p: { id: number; decision: 'approved' | 'rejected'; reviewerNote?: string }) =>
      apiFetch<{ item: QcReviewItem }>(`/mb/qc/review-queue/${p.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ decision: p.decision, reviewerNote: p.reviewerNote }),
      }),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ['mb-qc-review-queue'] });
      queryClient.invalidateQueries({ queryKey: ['mb-qc-analytics'] });
      setFlashMsg({
        ok: true,
        text: `Review item #${vars.id} marked as ${vars.decision}.`,
      });
    },
    onError: (err) => {
      setFlashMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed to resolve review item.' });
    },
  });

  const data = analyticsQuery.data;
  const items = queueQuery.data?.items || [];

  return (
    <div className="space-y-5">
      {/* Header + Certify Trigger */}
      <div className="flex flex-col gap-3 rounded-xl border border-[#C6A45B]/35 bg-[#F8F5EE] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-[#1C1915]">
            Universal Quality Control &amp; Production Monitoring
          </h2>
          <p className="text-xs text-[#4A4236]">
            Tracks template certification coverage, post-render QA passes, bounded repair rates, cross-video diversity, and uncertain Vision QC escalations.
          </p>
        </div>
        <button
          type="button"
          disabled={certifyMut.isPending}
          onClick={() => certifyMut.mutate()}
          className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1C1915] px-4 py-2 text-xs font-semibold text-[#F4EFE4] hover:bg-[#2F2A24] disabled:opacity-60"
        >
          {certifyMut.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D4A754]" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5 text-[#D4A754]" />
          )}
          <span>{certifyMut.isPending ? 'Certifying...' : 'Run Full Certification Matrix'}</span>
        </button>
      </div>

      {flashMsg && (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-xs ${
            flashMsg.ok
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          <span>{flashMsg.text}</span>
          <button
            type="button"
            onClick={() => setFlashMsg(null)}
            className="font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Row */}
      {analyticsQuery.isLoading && !data ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[#C6A45B]/25 bg-white py-12 text-xs text-[#4A4236]">
          <Loader2 className="h-4 w-4 animate-spin text-[#9A7225]" />
          <span>Loading QC analytics...</span>
        </div>
      ) : data ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#C6A45B]/35 bg-white p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6557]">
                Certified Specs
              </div>
              <div className="mt-1 font-display text-2xl font-bold text-[#1C1915] tabular-nums">
                {data.certifications.certified} / {data.certifications.total}
              </div>
              <div className="mt-1 text-[11px] text-[#4A4236]">
                {data.certifications.stale} stale · {data.certifications.failed} failed
              </div>
            </div>

            <div className="rounded-xl border border-[#C6A45B]/35 bg-white p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6557]">
                QA Audit Pass Rate
              </div>
              <div className="mt-1 font-display text-2xl font-bold text-[#1C1915] tabular-nums">
                {data.audits.passRatePct}%
              </div>
              <div className="mt-1 text-[11px] text-[#4A4236]">
                {data.audits.passedRuns} passed · {data.audits.blockedRuns} blocked · {data.audits.slowMotionToleratedRuns} slow-mo tolerated
              </div>
            </div>

            <div className="rounded-xl border border-[#C6A45B]/35 bg-white p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6557]">
                Auto-Repair Recovery
              </div>
              <div className="mt-1 font-display text-2xl font-bold text-[#1C1915] tabular-nums">
                {data.repairs.autoRepairSuccessRatePct}%
              </div>
              <div className="mt-1 text-[11px] text-[#4A4236]">
                {data.repairs.succeededAttempts}/{data.repairs.totalAttempts} recovered · {data.repairs.escalatedAttempts} escalated
              </div>
            </div>

            <div className="rounded-xl border border-[#C6A45B]/35 bg-white p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6E6557]">
                Cross-Video Diversity
              </div>
              <div className="mt-1 font-display text-2xl font-bold text-[#1C1915] tabular-nums">
                {data.diversity.averageScore} / 100
              </div>
              <div className="mt-1 text-[11px] text-[#4A4236]">
                {data.diversity.evaluatedCount} checked · {data.diversity.lowDiversityCount} flagged
              </div>
            </div>
          </div>

          {/* Certification breakdown & Defect / Fallback telemetry */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-[#C6A45B]/30 bg-white p-4 space-y-3">
              <h3 className="font-serif text-sm font-bold text-[#1C1915]">
                Certification Matrix Coverage
              </h3>
              <div className="divide-y divide-[#EFE9DC]">
                {data.certifications.byKind.map((k) => (
                  <div key={k.kind} className="flex items-center justify-between py-2 text-xs">
                    <span className="font-medium text-[#1C1915]">{KIND_LABELS[k.kind] || k.kind}</span>
                    <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                      <span className="text-emerald-800">{k.certified} certified</span>
                      {k.stale > 0 && <span className="text-amber-800">{k.stale} stale</span>}
                      {k.failed > 0 && <span className="text-red-800">{k.failed} failed</span>}
                    </div>
                  </div>
                ))}
              </div>
              <div className="border-t border-[#EFE9DC] pt-2 text-[11px] text-[#4A4236]">
                Hyperframes Render Fallbacks (last {data.renderFallbacks.recentCompletedCount} videos):{' '}
                <strong>{data.renderFallbacks.partialFallbackCount}</strong> partial ·{' '}
                <strong>{data.renderFallbacks.fullFallbackCount}</strong> full Sharp fallback ·{' '}
                <strong>{data.audits.previewRunsCount}</strong> preview-locked runs.
              </div>
            </div>

            <div className="rounded-xl border border-[#C6A45B]/30 bg-white p-4 space-y-3">
              <h3 className="font-serif text-sm font-bold text-[#1C1915]">
                Top QA Blockers, Repairs &amp; Diversity Warnings
              </h3>
              {data.audits.topBlockerReasons.length === 0 &&
              data.repairs.topTriggerReasons.length === 0 &&
              data.diversity.topRepeatedAxes.length === 0 ? (
                <p className="text-xs text-[#157A4B]">
                  No recurring QA blockers, repair triggers, or diversity collisions recorded.
                </p>
              ) : (
                <div className="space-y-2.5 text-xs">
                  {data.audits.topBlockerReasons.map((b) => (
                    <div key={b.reason} className="flex items-center justify-between gap-2 text-red-900">
                      <span className="inline-flex items-center gap-1.5">
                        <XCircle className="h-3.5 w-3.5 shrink-0 text-red-700" />
                        <span>{b.reason}</span>
                      </span>
                      <span className="font-mono font-semibold tabular-nums">{b.count}</span>
                    </div>
                  ))}
                  {data.repairs.topTriggerReasons.map((r) => (
                    <div key={r.reason} className="flex items-center justify-between gap-2 text-amber-900">
                      <span className="inline-flex items-center gap-1.5">
                        <Wrench className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                        <span>Repair: {r.reason}</span>
                      </span>
                      <span className="font-mono font-semibold tabular-nums">{r.count}</span>
                    </div>
                  ))}
                  {data.diversity.topRepeatedAxes.map((ax) => (
                    <div key={ax.axis} className="flex items-center justify-between gap-2 text-[#4A4236]">
                      <span className="inline-flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#9A7225]" />
                        <span>Repeated creative axis: {ax.axis}</span>
                      </span>
                      <span className="font-mono font-semibold tabular-nums">{ax.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}

      {/* Probabilistic Human Review Queue */}
      <div className="rounded-xl border border-[#C6A45B]/35 bg-white p-5 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-serif text-base font-bold text-[#1C1915] inline-flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[#9A7225]" />
              <span>Human Review Escalation Queue</span>
            </h3>
            <p className="mt-0.5 text-xs text-[#4A4236]">
              Uncertain AI Vision findings (50%–84% confidence) or exhausted repairs pause publishing here until explicitly approved or rejected.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['pending', 'approved', 'rejected', 'all'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setQueueFilter(st)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                  queueFilter === st
                    ? 'bg-[#1C1915] text-[#F4EFE4]'
                    : 'border border-[#C6A45B]/35 bg-[#F8F5EE] text-[#4A4236] hover:bg-[#EFE9DC]'
                }`}
              >
                {st}
              </button>
            ))}
            <button
              type="button"
              onClick={() => queueQuery.refetch()}
              aria-label="Refresh review queue"
              className="rounded-lg border border-[#C6A45B]/35 bg-white p-1.5 text-[#4A4236] hover:bg-[#EFE9DC]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {queueQuery.isLoading ? (
          <div className="flex items-center gap-2 py-8 text-xs text-[#4A4236]">
            <Loader2 className="h-4 w-4 animate-spin text-[#9A7225]" />
            <span>Loading review queue...</span>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-lg border border-[#EFE9DC] bg-[#F8F5EE] px-4 py-6 text-center text-xs text-[#157A4B]">
            No {queueFilter === 'all' ? '' : queueFilter} items in the QC review queue.
          </div>
        ) : (
          <div className="divide-y divide-[#EFE9DC] rounded-lg border border-[#C6A45B]/25">
            {items.map((item) => (
              <div key={item.id} className="p-4 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-[#1C1915]">
                      <span>#{item.id} · {item.entityType}</span>
                      <span className="font-mono text-[11px] text-[#9A7225]">{item.entityId}</span>
                      <span className="rounded bg-[#F8F5EE] border border-[#C6A45B]/40 px-2 py-0.5 font-mono text-[10px]">
                        Confidence: {(item.confidenceScore * 100).toFixed(0)}%
                      </span>
                    </div>
                    <div className="text-[#4A4236]">
                      Reason: <strong className="text-[#1C1915]">{item.reasonCode}</strong>
                      {item.scriptId ? ` · Script #${item.scriptId}` : ''}
                      {item.jobId ? ` · Job ${item.jobId}` : ''}
                    </div>
                    {typeof item.evidence?.reasoning === 'string' && item.evidence.reasoning && (
                      <p className="text-[#6E6557]">{item.evidence.reasoning}</p>
                    )}
                  </div>

                  <span
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold uppercase ${
                      item.status === 'approved'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : item.status === 'rejected'
                          ? 'bg-red-50 text-red-800 border border-red-200'
                          : 'bg-amber-50 text-amber-900 border border-amber-200'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>

                {item.status === 'pending' && (
                  <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      value={notesById[item.id] ?? ''}
                      onChange={(e) => setNotesById((p) => ({ ...p, [item.id]: e.target.value }))}
                      placeholder="Optional reviewer note..."
                      aria-label={`Reviewer note for item ${item.id}`}
                      className="flex-1 rounded-lg border border-[#C6A45B]/35 bg-[#F8F5EE] px-3 py-1.5 text-xs text-[#1C1915]"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={resolveMut.isPending}
                        onClick={() =>
                          resolveMut.mutate({
                            id: item.id,
                            decision: 'approved',
                            reviewerNote: notesById[item.id],
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        disabled={resolveMut.isPending}
                        onClick={() =>
                          resolveMut.mutate({
                            id: item.id,
                            decision: 'rejected',
                            reviewerNote: notesById[item.id],
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                )}
                {item.reviewerNote && item.status !== 'pending' && (
                  <div className="text-[11px] text-[#6E6557]">Reviewer note: {item.reviewerNote}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
