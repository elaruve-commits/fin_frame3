import type { AppDb } from '../db/app_db';
import {
  resolveQualityContractProfile,
  type QualityContractId,
} from '../../shared/qualityContracts';
import { lintShotPrompt, type PromptLintResult } from './prompt_linter_service';
import {
  enqueueHumanReviewItem,
  inspectAssetWithVisionQc,
  type VisionModelEvaluatorFn,
  type VisionQcEvaluation,
} from './vision_qc_service';

export interface RepairAttemptLogEntry {
  attemptNumber: number;
  failureReason: string;
  actionTaken: string;
  revalidationStatus: 'passed' | 'failed' | 'human_review';
  details: Record<string, unknown>;
}

export interface BoundedAssetRepairResult {
  passed: boolean;
  finalStatus: 'passed' | 'human_review' | 'exhausted' | 'blocked';
  attemptsUsed: number;
  finalFilePath: string;
  evaluation: VisionQcEvaluation;
  promptLint: PromptLintResult;
  attempts: RepairAttemptLogEntry[];
  reviewQueueId?: number | null;
}

async function recordRepairAttempt(
  db: AppDb | null | undefined,
  params: {
    jobId?: string | null;
    scriptId?: number | null;
    componentType: 'scene_image' | 'thumbnail' | 'overlay' | 'video_segment';
    componentRef: string;
    attemptNumber: number;
    failureReason: string;
    actionTaken: string;
    revalidationStatus: 'passed' | 'failed' | 'human_review';
    resultSummary: Record<string, unknown>;
    escalatedToHuman: boolean;
  }
): Promise<void> {
  if (!db) return;
  try {
    await db.run(
      `INSERT INTO qc_repair_attempts (
         job_id, script_id, component_type, component_ref, attempt_num,
         trigger_reason, action_taken, post_repair_passed, metrics_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb)`,
      params.jobId ?? null,
      params.scriptId ?? null,
      params.componentType,
      params.componentRef,
      params.attemptNumber,
      params.failureReason,
      params.actionTaken,
      params.revalidationStatus === 'passed',
      JSON.stringify({
        revalidationStatus: params.revalidationStatus,
        escalatedToHuman: params.escalatedToHuman,
        ...(params.resultSummary || {}),
      })
    );
  } catch {
    // non-fatal when test stub omits table
  }
}

/**
 * Closed-loop bounded repair loop:
 * Inspect Asset -> If rejected, lint & rewrite prompt -> Regenerate component (up to maxAutoRepairAttempts) ->
 * Mandatory Re-Validation -> If resolved return passed, if uncertain escalate to human review,
 * if exhausted return blocked/exhausted (NEVER silent bypass).
 */
export async function runBoundedAssetRepairLoop(params: {
  db?: AppDb | null;
  filePath: string;
  prompt: string;
  sceneContext?: string;
  yearTag?: string;
  componentRef: string;
  scriptId?: number | null;
  jobId?: string | null;
  contractId?: QualityContractId | null;
  expectedAspect?: '16:9' | '9:16';
  visionEvaluator?: VisionModelEvaluatorFn;
  regenerateAssetFn: (opts: {
    repairedPrompt: string;
    attemptNumber: number;
    priorDefects: string[];
  }) => Promise<{ filePath: string }>;
}): Promise<BoundedAssetRepairResult> {
  const contract = resolveQualityContractProfile(params.contractId);
  const maxAttempts = Math.max(0, contract.maxAutoRepairAttempts);
  const promptLint = lintShotPrompt({
    prompt: params.prompt,
    yearTag: params.yearTag,
  });

  let currentFilePath = params.filePath;
  let currentPrompt = promptLint.sanitizedPrompt || params.prompt;
  const attempts: RepairAttemptLogEntry[] = [];

  let evaluation = await inspectAssetWithVisionQc({
    db: params.db,
    filePath: currentFilePath,
    prompt: currentPrompt,
    sceneContext: params.sceneContext,
    expectedAspect: params.expectedAspect,
    contractId: contract.id,
    entityId: params.componentRef,
    scriptId: params.scriptId,
    jobId: params.jobId,
    visionEvaluator: params.visionEvaluator,
  });

  if (evaluation.disposition === 'pass') {
    return {
      passed: true,
      finalStatus: 'passed',
      attemptsUsed: 0,
      finalFilePath: currentFilePath,
      evaluation,
      promptLint,
      attempts,
      reviewQueueId: evaluation.reviewQueueId,
    };
  }

  if (evaluation.disposition === 'human_review') {
    return {
      passed: false,
      finalStatus: 'human_review',
      attemptsUsed: 0,
      finalFilePath: currentFilePath,
      evaluation,
      promptLint,
      attempts,
      reviewQueueId: evaluation.reviewQueueId,
    };
  }

  // Disposition is 'auto_reject': attempt bounded auto-repairs with mandatory re-validation
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const priorDefects = [...evaluation.defects];
    const failureReason = `${priorDefects.join(', ') || 'defect'}: ${evaluation.reasoning}`;
    const hardenedPrompt = [
      promptLint.sanitizedPrompt || params.prompt,
      priorDefects.includes('anatomy_artifact')
        ? 'natural human proportions, five fingers per hand, medium distance framing avoiding extreme hand close-ups'
        : '',
      priorDefects.includes('baked_text')
        ? 'completely blank surfaces, zero printed letters, zero logos, zero signage'
        : '',
      priorDefects.includes('spatial_contradiction')
        ? 'physically grounded single cohesive architectural lighting and setting'
        : '',
    ]
      .filter(Boolean)
      .join(', ');

    currentPrompt = hardenedPrompt;
    const actionTaken = `regen_with_repaired_prompt_attempt_${attempt}`;

    try {
      const regenerated = await params.regenerateAssetFn({
        repairedPrompt: currentPrompt,
        attemptNumber: attempt,
        priorDefects,
      });
      currentFilePath = regenerated.filePath;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      attempts.push({
        attemptNumber: attempt,
        failureReason,
        actionTaken: `${actionTaken}_error`,
        revalidationStatus: 'failed',
        details: { error: msg },
      });
      await recordRepairAttempt(params.db, {
        jobId: params.jobId,
        scriptId: params.scriptId,
        componentType: 'scene_image',
        componentRef: params.componentRef,
        attemptNumber: attempt,
        failureReason,
        actionTaken: `${actionTaken}_error`,
        revalidationStatus: 'failed',
        resultSummary: { error: msg },
        escalatedToHuman: false,
      });
      continue;
    }

    // Mandatory post-repair validation — NEVER trust regeneration blindly
    evaluation = await inspectAssetWithVisionQc({
      db: params.db,
      filePath: currentFilePath,
      prompt: currentPrompt,
      sceneContext: params.sceneContext,
      expectedAspect: params.expectedAspect,
      contractId: contract.id,
      entityId: params.componentRef,
      scriptId: params.scriptId,
      jobId: params.jobId,
      visionEvaluator: params.visionEvaluator,
    });

    const revalidationStatus: RepairAttemptLogEntry['revalidationStatus'] =
      evaluation.disposition === 'pass'
        ? 'passed'
        : evaluation.disposition === 'human_review'
          ? 'human_review'
          : 'failed';

    attempts.push({
      attemptNumber: attempt,
      failureReason,
      actionTaken,
      revalidationStatus,
      details: {
        confidence: evaluation.confidence,
        defects: evaluation.defects,
        reasoning: evaluation.reasoning,
      },
    });

    await recordRepairAttempt(params.db, {
      jobId: params.jobId,
      scriptId: params.scriptId,
      componentType: 'scene_image',
      componentRef: params.componentRef,
      attemptNumber: attempt,
      failureReason,
      actionTaken,
      revalidationStatus,
      resultSummary: {
        confidence: evaluation.confidence,
        defects: evaluation.defects,
        reasoning: evaluation.reasoning,
      },
      escalatedToHuman: revalidationStatus === 'human_review',
    });

    if (evaluation.disposition === 'pass') {
      return {
        passed: true,
        finalStatus: 'passed',
        attemptsUsed: attempt,
        finalFilePath: currentFilePath,
        evaluation,
        promptLint,
        attempts,
      };
    }

    if (evaluation.disposition === 'human_review') {
      return {
        passed: false,
        finalStatus: 'human_review',
        attemptsUsed: attempt,
        finalFilePath: currentFilePath,
        evaluation,
        promptLint,
        attempts,
        reviewQueueId: evaluation.reviewQueueId,
      };
    }
  }

  // Max repair attempts exhausted — explicitly block and enqueue human review
  let escalationQueueId: number | null = null;
  if (params.db) {
    escalationQueueId = await enqueueHumanReviewItem(params.db, {
      entityType: 'asset',
      entityId: params.componentRef,
      scriptId: params.scriptId ?? null,
      jobId: params.jobId ?? null,
      reasonCode: `repair_exhausted:${evaluation.defects.join(',') || 'defect'}`,
      confidence: evaluation.confidence,
      details: {
        attemptsUsed: attempts.length,
        lastReasoning: evaluation.reasoning,
        defects: evaluation.defects,
      },
    });
  }

  return {
    passed: false,
    finalStatus: maxAttempts > 0 ? 'exhausted' : 'blocked',
    attemptsUsed: attempts.length,
    finalFilePath: currentFilePath,
    evaluation,
    promptLint,
    attempts,
    reviewQueueId: escalationQueueId,
  };
}
