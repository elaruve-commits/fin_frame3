import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import type { AppDb } from '../db/app_db';
import {
  resolveQualityContractProfile,
  type QualityContractId,
  type QualityContractProfile,
} from '../../shared/qualityContracts';
import { inspectSceneImageQuality, type SceneImageQualityReport } from './mb_image_quality';

const VISION_MODEL = 'gemini-helium';

export type VisionDefectCode =
  | 'anatomy_artifact'
  | 'baked_text'
  | 'spatial_contradiction'
  | 'off_prompt'
  | 'character_mismatch'
  | 'blank_or_corrupt'
  | 'exposure_defect'
  | 'low_contrast'
  | 'layout_overlap';

export type VisionQcDisposition = 'pass' | 'auto_reject' | 'human_review';

export interface VisionQcRawModelResponse {
  verdict: 'pass' | 'defect';
  confidence: number; // 0..1 calibrated confidence in detected defect (or clean pass)
  defects: VisionDefectCode[];
  promptMatchScore: number; // 0..100
  anatomyOk: boolean;
  bakedTextDetected: boolean;
  spatialCoherenceOk: boolean;
  characterConsistent: boolean;
  reasoning: string;
}

export interface VisionQcEvaluation {
  disposition: VisionQcDisposition;
  qcStatus: 'passed' | 'rejected' | 'human_review';
  source: 'deterministic_only' | 'gemini_plus_deterministic' | 'injected_evaluator';
  confidence: number;
  defects: VisionDefectCode[];
  reasoning: string;
  deterministicReport: SceneImageQualityReport;
  modelResponse?: VisionQcRawModelResponse | null;
  reviewQueueId?: number | null;
}

export type VisionModelEvaluatorFn = (params: {
  imageBase64: string;
  mimeType: string;
  prompt: string;
  sceneContext?: string;
}) => Promise<VisionQcRawModelResponse>;

const VISION_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['pass', 'defect'] },
    confidence: { type: 'number' },
    defects: {
      type: 'array',
      items: {
        type: 'string',
        enum: [
          'anatomy_artifact',
          'baked_text',
          'spatial_contradiction',
          'off_prompt',
          'character_mismatch',
          'blank_or_corrupt',
          'exposure_defect',
          'low_contrast',
          'layout_overlap',
        ],
      },
    },
    promptMatchScore: { type: 'number' },
    anatomyOk: { type: 'boolean' },
    bakedTextDetected: { type: 'boolean' },
    spatialCoherenceOk: { type: 'boolean' },
    characterConsistent: { type: 'boolean' },
    reasoning: { type: 'string' },
  },
  required: [
    'verdict',
    'confidence',
    'defects',
    'promptMatchScore',
    'anatomyOk',
    'bakedTextDetected',
    'spatialCoherenceOk',
    'characterConsistent',
    'reasoning',
  ],
};

function getGeminiVisionClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function inferImageMime(filePath: string): 'image/png' | 'image/jpeg' | 'image/webp' {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'image/png';
}

export function resolveProbabilisticDisposition(params: {
  deterministic: SceneImageQualityReport;
  model: VisionQcRawModelResponse | null;
  contract: QualityContractProfile;
}): {
  disposition: VisionQcDisposition;
  qcStatus: 'passed' | 'rejected' | 'human_review';
  confidence: number;
  defects: VisionDefectCode[];
  reasoning: string;
} {
  const defects = new Set<VisionDefectCode>();

  if (!params.deterministic.ok || params.deterministic.blankOrBlack) {
    defects.add('blank_or_corrupt');
    return {
      disposition: 'auto_reject',
      qcStatus: 'rejected',
      confidence: 1.0,
      defects: Array.from(defects),
      reasoning:
        params.deterministic.errors.join(' ') ||
        'Deterministic pixel check detected blank or corrupt image.',
    };
  }

  if (params.deterministic.bakedTextRisk) {
    defects.add('baked_text');
  }

  if (!params.model) {
    if (params.deterministic.bakedTextRisk && params.deterministic.bakedTextEdgeScore >= 0.62) {
      return {
        disposition: 'human_review',
        qcStatus: 'human_review',
        confidence: Number(params.deterministic.bakedTextEdgeScore.toFixed(2)),
        defects: Array.from(defects),
        reasoning: `High edge-density baked text heuristic score (${params.deterministic.bakedTextEdgeScore}); escalated for review.`,
      };
    }
    return {
      disposition: 'pass',
      qcStatus: 'passed',
      confidence: 0.9,
      defects: [],
      reasoning: 'Deterministic integrity & exposure checks passed.',
    };
  }

  const m = params.model;
  for (const d of m.defects || []) defects.add(d);
  if (!m.anatomyOk) defects.add('anatomy_artifact');
  if (m.bakedTextDetected) defects.add('baked_text');
  if (!m.spatialCoherenceOk) defects.add('spatial_contradiction');
  if (!m.characterConsistent) defects.add('character_mismatch');

  const clampedConf = Math.max(0, Math.min(1, Number(m.confidence) || 0));
  const defectList = Array.from(defects);

  if (m.verdict === 'pass' && defectList.length === 0) {
    return {
      disposition: 'pass',
      qcStatus: 'passed',
      confidence: clampedConf,
      defects: [],
      reasoning: m.reasoning || 'Multimodal Vision QC approved asset.',
    };
  }

  // Probabilistic confidence gating:
  // >= autoReject (default 0.85) -> definitive defect (auto_reject -> bounded repair)
  // >= humanReview (default 0.50) -> uncertain -> escalate to qc_review_queue
  // < humanReview -> low-confidence hypothesis -> pass with telemetry unless severe deterministic failure
  if (clampedConf >= params.contract.visionConfidenceAutoReject) {
    return {
      disposition: 'auto_reject',
      qcStatus: 'rejected',
      confidence: clampedConf,
      defects: defectList,
      reasoning: m.reasoning || `Definitive Vision QC defect (${(clampedConf * 100).toFixed(0)}%).`,
    };
  }
  if (clampedConf >= params.contract.visionConfidenceHumanReview && defectList.length > 0) {
    return {
      disposition: 'human_review',
      qcStatus: 'human_review',
      confidence: clampedConf,
      defects: defectList,
      reasoning:
        m.reasoning ||
        `Uncertain Vision QC defect (${(clampedConf * 100).toFixed(0)}% confidence); requires human verification.`,
    };
  }

  return {
    disposition: 'pass',
    qcStatus: 'passed',
    confidence: clampedConf,
    defects: defectList,
    reasoning: `Sub-threshold Vision QC notice (${(clampedConf * 100).toFixed(0)}%): ${m.reasoning || 'passed with telemetry'}`,
  };
}

export async function enqueueHumanReviewItem(
  db: AppDb,
  params: {
    entityType: 'asset' | 'render_job' | 'thumbnail' | 'video_frame';
    entityId: string;
    scriptId?: number | null;
    jobId?: string | null;
    reasonCode: string;
    confidence: number;
    details: Record<string, unknown>;
  }
): Promise<number | null> {
  try {
    const row = await db.get<{ id: number }>(
      `INSERT INTO qc_review_queue (
         entity_type, entity_id, script_id, job_id, reason_code, confidence_score, evidence_json, status
       ) VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, 'pending')
       RETURNING id`,
      params.entityType,
      params.entityId,
      params.scriptId ?? null,
      params.jobId ?? null,
      params.reasonCode,
      params.confidence,
      JSON.stringify(params.details || {})
    );
    return row?.id ?? null;
  } catch {
    return null;
  }
}

export async function inspectAssetWithVisionQc(params: {
  db?: AppDb | null;
  filePath: string;
  prompt: string;
  sceneContext?: string;
  expectedAspect?: '16:9' | '9:16';
  contractId?: QualityContractId | null;
  entityId?: string;
  scriptId?: number | null;
  jobId?: string | null;
  visionEvaluator?: VisionModelEvaluatorFn;
}): Promise<VisionQcEvaluation> {
  const contract = resolveQualityContractProfile(params.contractId);
  const deterministicReport = await inspectSceneImageQuality(params.filePath, {
    expectedAspect: params.expectedAspect || contract.aspectRatio,
  });

  if (!deterministicReport.ok || deterministicReport.blankOrBlack || !fs.existsSync(params.filePath)) {
    const res = resolveProbabilisticDisposition({
      deterministic: deterministicReport,
      model: null,
      contract,
    });
    return {
      ...res,
      source: 'deterministic_only',
      deterministicReport,
      modelResponse: null,
      reviewQueueId: null,
    };
  }

  let modelResponse: VisionQcRawModelResponse | null = null;
  let source: VisionQcEvaluation['source'] = 'deterministic_only';

  if (params.visionEvaluator) {
    const bytes = fs.readFileSync(params.filePath);
    modelResponse = await params.visionEvaluator({
      imageBase64: bytes.toString('base64'),
      mimeType: inferImageMime(params.filePath),
      prompt: params.prompt,
      sceneContext: params.sceneContext,
    });
    source = 'injected_evaluator';
  } else {
    const ai = getGeminiVisionClient();
    if (ai) {
      try {
        const bytes = fs.readFileSync(params.filePath);
        const mimeType = inferImageMime(params.filePath);
        const evalPrompt = [
          'You are a strict documentary film Visual QA inspector.',
          'Evaluate this image for production eligibility against the intended prompt.',
          `Intended Prompt: "${params.prompt.slice(0, 600)}"`,
          params.sceneContext ? `Scene Context: "${params.sceneContext.slice(0, 300)}"` : '',
          'Flag defects ONLY if clearly visible:',
          '- anatomy_artifact: mangled hands/extra fingers/distorted faces/extra heads',
          '- baked_text: garbled text/letters/nonsense headlines baked into signs, newspapers, receipts',
          '- spatial_contradiction: impossible indoor/outdoor physics mix (e.g. office wall calendar hanging in open bazaar air)',
          '- off_prompt: completely unrelated scene or wrong era',
          '- character_mismatch: mismatched age/identity relative to context',
          'Calibrate confidence in [0.0, 1.0]: >=0.85 means obvious undeniable defect; 0.50-0.84 means ambiguous/uncertain.',
        ]
          .filter(Boolean)
          .join('\n');

        const interaction = await ai.interactions.create({
          model: VISION_MODEL,
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: bytes.toString('base64'),
            },
            {
              type: 'text',
              text: evalPrompt,
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: VISION_RESPONSE_SCHEMA,
          },
          store: false,
        });

        const rawText = interaction.output_text || '';
        if (rawText.trim()) {
          modelResponse = JSON.parse(rawText) as VisionQcRawModelResponse;
          source = 'gemini_plus_deterministic';
        }
      } catch (err) {
        console.warn(
          '[vision_qc_service] Gemini Vision inspection fell back to deterministic checks:',
          err instanceof Error ? err.message : String(err)
        );
      }
    }
  }

  const outcome = resolveProbabilisticDisposition({
    deterministic: deterministicReport,
    model: modelResponse,
    contract,
  });

  let reviewQueueId: number | null = null;
  if (outcome.disposition === 'human_review' && params.db) {
    reviewQueueId = await enqueueHumanReviewItem(params.db, {
      entityType: 'asset',
      entityId: params.entityId || path.basename(params.filePath),
      scriptId: params.scriptId ?? null,
      jobId: params.jobId ?? null,
      reasonCode: outcome.defects.join(',') || 'uncertain_vision_defect',
      confidence: outcome.confidence,
      details: {
        filePath: params.filePath,
        reasoning: outcome.reasoning,
        defects: outcome.defects,
        prompt: params.prompt.slice(0, 300),
      },
    });
  }

  // Persist Vision QC metadata onto mb_visual_assets if entityId matches an assetKey
  if (params.db && params.entityId) {
    try {
      await params.db.run(
        `UPDATE mb_visual_assets
         SET qc_status = ?,
             qc_confidence = ?,
             qc_report_json = ?::jsonb,
             vision_checked_at = NOW()
         WHERE asset_key = ?`,
        outcome.qcStatus,
        outcome.confidence,
        JSON.stringify({
          disposition: outcome.disposition,
          source,
          defects: outcome.defects,
          reasoning: outcome.reasoning,
          deterministic: {
            width: deterministicReport.width,
            height: deterministicReport.height,
            meanLuma: deterministicReport.meanLuma,
            bakedTextEdgeScore: deterministicReport.bakedTextEdgeScore,
            warnings: deterministicReport.warnings,
          },
          reviewQueueId,
        }),
        params.entityId
      );
    } catch {
      // non-fatal on mock/in-memory DBs missing row
    }
  }

  return {
    ...outcome,
    source,
    deterministicReport,
    modelResponse,
    reviewQueueId,
  };
}
