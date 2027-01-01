import type { AppDb } from '../db/app_db';
import {
  listTemplateCertifications,
  type TemplateCertificationKind,
} from './template_certification_service';

export interface QcCertificationKindBreakdown {
  kind: TemplateCertificationKind;
  total: number;
  certified: number;
  stale: number;
  failed: number;
}

export interface QcHumanReviewQueueItem {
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

export interface QcAnalyticsSummary {
  generatedAt: string;
  certifications: {
    total: number;
    certified: number;
    stale: number;
    failed: number;
    byKind: QcCertificationKindBreakdown[];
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

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (raw !== null && typeof raw === 'object') return raw as T;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export async function getQcAnalyticsSummary(db: AppDb): Promise<QcAnalyticsSummary> {
  const generatedAt = new Date().toISOString();
  const certRows = await listTemplateCertifications(db);
  const kinds: TemplateCertificationKind[] = [
    'doc_template',
    'thumbnail_style',
    'opening_type',
    'outro_variant',
  ];
  const byKind: QcCertificationKindBreakdown[] = kinds.map((kind) => {
    const subset = certRows.filter((r) => r.kind === kind);
    return {
      kind,
      total: subset.length,
      certified: subset.filter((r) => r.status === 'certified').length,
      stale: subset.filter((r) => r.status === 'stale').length,
      failed: subset.filter((r) => r.status === 'failed').length,
    };
  });

  // Audits summary
  let auditRows: Array<{
    passed: boolean;
    quality_contract_id: string;
    blockers_json: unknown;
    evidence_json: unknown;
  }> = [];
  try {
    auditRows = await db.all(
      `SELECT passed, quality_contract_id, blockers_json, evidence_json
       FROM qc_audit_runs
       ORDER BY id DESC
       LIMIT 300`
    );
  } catch {
    auditRows = [];
  }

  const totalRuns = auditRows.length;
  const passedRuns = auditRows.filter((r) => Boolean(r.passed)).length;
  const blockedRuns = totalRuns - passedRuns;
  const blockerCounts = new Map<string, number>();
  let slowMotionToleratedRuns = 0;
  let previewRunsCount = 0;

  for (const r of auditRows) {
    const ev = parseJsonSafe<Record<string, unknown>>(r.evidence_json, {});
    if (Boolean(ev.slowMotionDetected)) slowMotionToleratedRuns++;
    if (Boolean(ev.isPreviewOnly) || r.quality_contract_id === 'studio_preview_draft') {
      previewRunsCount++;
    }
    const blockers = parseJsonSafe<string[]>(r.blockers_json, []);
    for (const b of blockers) {
      const normalized = String(b || '').trim().slice(0, 110);
      if (!normalized) continue;
      blockerCounts.set(normalized, (blockerCounts.get(normalized) || 0) + 1);
    }
  }

  // Repairs summary
  let repairRows: Array<{
    trigger_reason: string;
    post_repair_passed: boolean;
    metrics_json: unknown;
  }> = [];
  try {
    repairRows = await db.all(
      `SELECT trigger_reason, post_repair_passed, metrics_json
       FROM qc_repair_attempts
       ORDER BY id DESC
       LIMIT 400`
    );
  } catch {
    repairRows = [];
  }

  const totalAttempts = repairRows.length;
  const succeededAttempts = repairRows.filter((r) => Boolean(r.post_repair_passed)).length;
  let escalatedAttempts = 0;
  const triggerCounts = new Map<string, number>();
  for (const r of repairRows) {
    const m = parseJsonSafe<Record<string, unknown>>(r.metrics_json, {});
    if (Boolean(m.escalatedToHuman)) escalatedAttempts++;
    const trig = String(r.trigger_reason || '').split(':')[0].trim().slice(0, 90);
    if (trig) triggerCounts.set(trig, (triggerCounts.get(trig) || 0) + 1);
  }

  // Human review queue counts
  let queueCounts = { pending: 0, approved: 0, rejected: 0 };
  try {
    const qRows = await db.all<{ status: string; cnt: number | string }>(
      `SELECT status, COUNT(*)::int AS cnt FROM qc_review_queue GROUP BY status`
    );
    for (const q of qRows) {
      if (q.status === 'pending') queueCounts.pending = Number(q.cnt || 0);
      else if (q.status === 'approved') queueCounts.approved = Number(q.cnt || 0);
      else if (q.status === 'rejected') queueCounts.rejected = Number(q.cnt || 0);
    }
  } catch {
    // ignore on fresh DB
  }

  // Diversity + Hyperframes fallback analytics
  let jobRows: Array<{
    diversity_report_json: unknown;
    validation_report: unknown;
  }> = [];
  try {
    jobRows = await db.all(
      `SELECT diversity_report_json, validation_report
       FROM render_jobs
       WHERE job_type = 'mb_rahasya_video' AND status = 'COMPLETED'
       ORDER BY id DESC
       LIMIT 100`
    );
  } catch {
    jobRows = [];
  }

  let divSum = 0;
  let divCount = 0;
  let lowDiversityCount = 0;
  const axisCounts = new Map<string, number>();
  let partialFallbackCount = 0;
  let fullFallbackCount = 0;

  for (const j of jobRows) {
    const vr = parseJsonSafe<Record<string, unknown>>(j.validation_report, {});
    const div = parseJsonSafe<Record<string, unknown>>(
      j.diversity_report_json || vr.diversityReport,
      {}
    );
    if (typeof div.score === 'number') {
      divSum += div.score;
      divCount++;
      if (div.score < 60) lowDiversityCount++;
    }
    const repeated = Array.isArray(div.repeatedAxes) ? (div.repeatedAxes as string[]) : [];
    for (const ax of repeated) {
      const k = String(ax || '').trim();
      if (k) axisCounts.set(k, (axisCounts.get(k) || 0) + 1);
    }
    const hf = parseJsonSafe<Record<string, unknown>>(vr.hyperframesStats, {});
    if (Boolean(hf.fullyFellBackToSharp)) fullFallbackCount++;
    else if (Boolean(hf.partialFallback) || Number(hf.fallbackClips || 0) > 0) partialFallbackCount++;
  }

  return {
    generatedAt,
    certifications: {
      total: certRows.length,
      certified: certRows.filter((r) => r.status === 'certified').length,
      stale: certRows.filter((r) => r.status === 'stale').length,
      failed: certRows.filter((r) => r.status === 'failed').length,
      byKind,
    },
    audits: {
      totalRuns,
      passedRuns,
      blockedRuns,
      passRatePct: totalRuns > 0 ? Number(((passedRuns / totalRuns) * 100).toFixed(1)) : 100,
      slowMotionToleratedRuns,
      previewRunsCount,
      topBlockerReasons: Array.from(blockerCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([reason, count]) => ({ reason, count })),
    },
    repairs: {
      totalAttempts,
      succeededAttempts,
      escalatedAttempts,
      autoRepairSuccessRatePct:
        totalAttempts > 0 ? Number(((succeededAttempts / totalAttempts) * 100).toFixed(1)) : 100,
      topTriggerReasons: Array.from(triggerCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([reason, count]) => ({ reason, count })),
    },
    reviewQueue: queueCounts,
    diversity: {
      averageScore: divCount > 0 ? Number((divSum / divCount).toFixed(1)) : 100,
      evaluatedCount: divCount,
      lowDiversityCount,
      topRepeatedAxes: Array.from(axisCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([axis, count]) => ({ axis, count })),
    },
    renderFallbacks: {
      recentCompletedCount: jobRows.length,
      partialFallbackCount,
      fullFallbackCount,
    },
  };
}

export async function listHumanReviewQueue(
  db: AppDb,
  statusFilter?: 'pending' | 'approved' | 'rejected' | 'all'
): Promise<QcHumanReviewQueueItem[]> {
  try {
    const filter = statusFilter || 'pending';
    const sql =
      filter === 'all'
        ? `SELECT id, entity_type, entity_id, job_id, script_id, reason_code, confidence_score,
                  evidence_json, status, reviewer_note, resolved_at, created_at
           FROM qc_review_queue
           ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, id DESC
           LIMIT 100`
        : `SELECT id, entity_type, entity_id, job_id, script_id, reason_code, confidence_score,
                  evidence_json, status, reviewer_note, resolved_at, created_at
           FROM qc_review_queue
           WHERE status = ?
           ORDER BY id DESC
           LIMIT 100`;
    const rows =
      filter === 'all'
        ? await db.all<Record<string, unknown>>(sql)
        : await db.all<Record<string, unknown>>(sql, filter);

    return rows.map((r) => ({
      id: Number(r.id),
      entityType: String(r.entity_type || 'asset'),
      entityId: String(r.entity_id || ''),
      jobId: r.job_id ? String(r.job_id) : null,
      scriptId: r.script_id !== null && r.script_id !== undefined ? Number(r.script_id) : null,
      reasonCode: String(r.reason_code || ''),
      confidenceScore: Number(r.confidence_score ?? 0.5),
      evidence: parseJsonSafe<Record<string, unknown>>(r.evidence_json, {}),
      status: (String(r.status || 'pending') as QcHumanReviewQueueItem['status']),
      reviewerNote: r.reviewer_note ? String(r.reviewer_note) : null,
      resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
      createdAt: String(r.created_at || ''),
    }));
  } catch {
    return [];
  }
}

export async function resolveHumanReviewItem(
  db: AppDb,
  params: {
    id: number;
    decision: 'approved' | 'rejected';
    reviewerNote?: string | null;
  }
): Promise<QcHumanReviewQueueItem | null> {
  const existing = await db.get<Record<string, unknown>>(
    `SELECT id, entity_type, entity_id, job_id, script_id, reason_code, confidence_score,
            evidence_json, status, reviewer_note, resolved_at, created_at
     FROM qc_review_queue WHERE id = ? LIMIT 1`,
    params.id
  );
  if (!existing) return null;

  await db.run(
    `UPDATE qc_review_queue
     SET status = ?,
         reviewer_note = ?,
         resolved_at = NOW()
     WHERE id = ?`,
    params.decision,
    params.reviewerNote ? params.reviewerNote.trim().slice(0, 500) : null,
    params.id
  );

  const entityType = String(existing.entity_type || '');
  const entityId = String(existing.entity_id || '');
  if (entityType === 'asset' && entityId) {
    await db
      .run(
        `UPDATE mb_visual_assets
         SET qc_status = ?,
             vision_checked_at = NOW()
         WHERE asset_key = ?`,
        params.decision === 'approved' ? 'passed' : 'rejected',
        entityId
      )
      .catch(() => undefined);
  }

  if (existing.job_id) {
    const remainingPending = await db
      .get<{ c: number }>(
        `SELECT COUNT(*)::int AS c FROM qc_review_queue WHERE job_id = ? AND status = 'pending'`,
        String(existing.job_id)
      )
      .catch(() => ({ c: 0 }));
    await db
      .run(
        `UPDATE render_jobs
         SET review_status = ?
         WHERE job_id = ?`,
        (remainingPending?.c || 0) > 0
          ? 'pending'
          : params.decision === 'approved'
            ? 'approved'
            : 'rejected',
        String(existing.job_id)
      )
      .catch(() => undefined);
  }

  const updated = await db.get<Record<string, unknown>>(
    `SELECT id, entity_type, entity_id, job_id, script_id, reason_code, confidence_score,
            evidence_json, status, reviewer_note, resolved_at, created_at
     FROM qc_review_queue WHERE id = ? LIMIT 1`,
    params.id
  );
  if (!updated) return null;
  return {
    id: Number(updated.id),
    entityType: String(updated.entity_type || 'asset'),
    entityId: String(updated.entity_id || ''),
    jobId: updated.job_id ? String(updated.job_id) : null,
    scriptId: updated.script_id !== null && updated.script_id !== undefined ? Number(updated.script_id) : null,
    reasonCode: String(updated.reason_code || ''),
    confidenceScore: Number(updated.confidence_score ?? 0.5),
    evidence: parseJsonSafe<Record<string, unknown>>(updated.evidence_json, {}),
    status: String(updated.status || params.decision) as QcHumanReviewQueueItem['status'],
    reviewerNote: updated.reviewer_note ? String(updated.reviewer_note) : null,
    resolvedAt: updated.resolved_at ? String(updated.resolved_at) : null,
    createdAt: String(updated.created_at || ''),
  };
}
