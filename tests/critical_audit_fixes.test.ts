import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { initAppDatabase } from '../src/server/db/database';
import { purgeAllStoriesAndImagesPermanently } from '../src/server/services/mb_story_seed';
import {
  createEmptyHyperframesStats,
  finalizeHyperframesStats,
  getHyperframesRuntimeSummary,
  recordHyperframesStat,
  resolveHyperframesRenderQualityDetailed,
} from '../src/server/services/mb_hyperframes_service';
import { resolveShotPromptPreservingUserInput } from '../src/server/services/mb_image_batch_service';
import {
  hasExplicitCharacterDescription,
  inferConsistentProtagonist,
} from '../src/shared/docClassification';
import {
  NarrationSynthesisError,
  synthesizeMbSceneVoice,
} from '../src/server/engines/mb_audio_engine';
import { evaluatePublishEligibility } from '../src/server/services/publish_gate';

test('Fix 1: purgeAllStoriesAndImagesPermanently is blocked without explicit double opt-in and database boot never calls it', async () => {
  const dbSource = fs.readFileSync(path.resolve('src/server/db/database.ts'), 'utf8');
  assert.equal(
    /await\s+purgeAllStoriesAndImagesPermanently\s*\(/.test(dbSource),
    false,
    'database.ts must never invoke purgeAllStoriesAndImagesPermanently on boot'
  );

  let deleteExecuted = false;
  const mockDb = {
    get: async () => null,
    all: async () => [],
    run: async () => {
      deleteExecuted = true;
      return { changes: 0 };
    },
    exec: async () => undefined,
  } as unknown as Parameters<typeof purgeAllStoriesAndImagesPermanently>[0];

  const prevEnv = process.env.ALLOW_DESTRUCTIVE_PURGE;
  try {
    delete process.env.ALLOW_DESTRUCTIVE_PURGE;
    const resNoOpt = await purgeAllStoriesAndImagesPermanently(mockDb);
    assert.equal(resNoOpt.ran, false);
    assert.equal(resNoOpt.blocked, true);
    assert.equal(deleteExecuted, false);

    const resOptOnly = await purgeAllStoriesAndImagesPermanently(mockDb, {
      confirmDestructivePurge: true,
    });
    assert.equal(resOptOnly.ran, false);
    assert.equal(resOptOnly.blocked, true);
    assert.equal(deleteExecuted, false);

    process.env.ALLOW_DESTRUCTIVE_PURGE = '1';
    const resEnvOnly = await purgeAllStoriesAndImagesPermanently(mockDb);
    assert.equal(resEnvOnly.ran, false);
    assert.equal(resEnvOnly.blocked, true);
    assert.equal(deleteExecuted, false);
  } finally {
    if (prevEnv === undefined) delete process.env.ALLOW_DESTRUCTIVE_PURGE;
    else process.env.ALLOW_DESTRUCTIVE_PURGE = prevEnv;
  }
});

test('Fix 2: HyperFrames stats report attempted, rendered, fallback percentage, draft downgrade reasons, and truthful effectiveEngine', () => {
  const qLowMem = resolveHyperframesRenderQualityDetailed({
    renderMode: 'cinema',
    width: 1920,
    height: 1080,
    availableMemoryMb: 1566,
    minMemoryMb: 2560,
  });
  assert.equal(qLowMem.requestedQuality, 'standard');
  assert.equal(qLowMem.quality, 'draft');
  assert.equal(qLowMem.downgraded, true);
  assert.ok(qLowMem.downgradeReasons.some((r) => r.includes('insufficient_memory:1566mb_below_2560mb')));

  const qFull = resolveHyperframesRenderQualityDetailed({
    renderMode: 'cinema',
    width: 1920,
    height: 1080,
    availableMemoryMb: 4096,
    minMemoryMb: 2560,
    remainingBudgetMs: 120_000,
  });
  assert.equal(qFull.quality, 'standard');
  assert.equal(qFull.downgraded, false);
  assert.deepEqual(qFull.downgradeReasons, []);

  // Partial fallback must NEVER claim pure hybrid_hyperframes
  const partialStats = createEmptyHyperframesStats();
  partialStats.requestedEngine = 'hybrid_hyperframes';
  recordHyperframesStat(partialStats, 'chapter_card', { ok: true, durationMs: 1200 });
  recordHyperframesStat(partialStats, 'lower_third', { ok: true, durationMs: 900 });
  recordHyperframesStat(partialStats, 'data_graphic', { ok: false, durationMs: 500, fallbackReason: 'timeout' });
  recordHyperframesStat(partialStats, 'outro_end_card', { ok: false, durationMs: 0, fallbackReason: 'budget_exhausted' });
  finalizeHyperframesStats(partialStats, { requestedEngine: 'hybrid_hyperframes', runtimeAvailable: true });
  assert.equal(partialStats.attemptedClips, 4);
  assert.equal(partialStats.renderedClips, 2);
  assert.equal(partialStats.fallbackClips, 2);
  assert.equal(partialStats.fallbackPercentage, 50);
  assert.equal(partialStats.partialFallback, true);
  assert.equal(partialStats.fullyFellBackToSharp, false);
  assert.equal(partialStats.effectiveEngine, 'hybrid_hyperframes_partial');

  // 100% fallback must report effectiveEngine === 'sharp'
  const fullFallbackStats = createEmptyHyperframesStats();
  fullFallbackStats.requestedEngine = 'hybrid_hyperframes';
  recordHyperframesStat(fullFallbackStats, 'chapter_card', { ok: false, durationMs: 400, fallbackReason: 'timeout' });
  finalizeHyperframesStats(fullFallbackStats, { requestedEngine: 'hybrid_hyperframes', runtimeAvailable: true });
  assert.equal(fullFallbackStats.attemptedClips, 1);
  assert.equal(fullFallbackStats.fallbackPercentage, 100);
  assert.equal(fullFallbackStats.fullyFellBackToSharp, true);
  assert.equal(fullFallbackStats.effectiveEngine, 'sharp');

  // 100% success reports 'hybrid_hyperframes'
  const cleanStats = createEmptyHyperframesStats();
  cleanStats.requestedEngine = 'hybrid_hyperframes';
  recordHyperframesStat(cleanStats, 'chapter_card', { ok: true, durationMs: 800 });
  finalizeHyperframesStats(cleanStats, { requestedEngine: 'hybrid_hyperframes', runtimeAvailable: true });
  assert.equal(cleanStats.fallbackPercentage, 0);
  assert.equal(cleanStats.effectiveEngine, 'hybrid_hyperframes');

  // Runtime summary exposes karaoke captions default state & capabilities
  const prevCap = process.env.MB_HYPERFRAMES_CAPTIONS;
  try {
    delete process.env.MB_HYPERFRAMES_CAPTIONS;
    const summary = getHyperframesRuntimeSummary();
    assert.equal(summary.karaokeCaptionsEnabled, false);
    assert.equal(summary.capabilities.karaokeCaptionsMode, 'sharp_word_sync');
    assert.equal(summary.capabilities.aiVideoInterpolation, false);
    assert.equal(typeof summary.availableMemoryMb, 'number');
    assert.equal(summary.cinema1080pQuality.requestedQuality, 'standard');
  } finally {
    if (prevCap === undefined) delete process.env.MB_HYPERFRAMES_CAPTIONS;
    else process.env.MB_HYPERFRAMES_CAPTIONS = prevCap;
  }
});

test('Fix 4: image prompt resolver preserves user Shot B prompts and avoids blind protagonist injection', () => {
  const userShotB = 'Close-up of a brass pocket watch resting beside cream paper envelopes on dark mahogany desk';
  const resB = resolveShotPromptPreservingUserInput({
    slot: 'B',
    sceneIndex: 2,
    rawUserPrompt: userShotB,
    styleAnchor: '35mm editorial grain',
    protagonistHint: null,
    buildEmptyFallback: () => 'GENERIC FALLBACK POOL PROMPT',
    usedShotPrompts: new Set<string>(),
  });
  assert.equal(resB.usedFallback, false);
  assert.equal(resB.preservedOriginalPrompt, userShotB);
  assert.ok(resB.effectivePrompt.includes(userShotB), 'Shot B prompt must be preserved verbatim');
  assert.equal(resB.effectivePrompt.includes('GENERIC FALLBACK POOL PROMPT'), false);
  assert.ok(resB.suggestions.some((s) => s.code === 'error_prone_prop_warning'));

  // Explicit female/elderly character description must NEVER get overridden by male salaried-professional hint
  const protagonistHint = inferConsistentProtagonist({
    epic: 'india',
    title: 'Indian Family SIP Journey',
    characters: ['family'],
  });
  assert.ok(protagonistHint, 'expected catch-all protagonist hint to exist');
  const explicitPrompt = 'Warm documentary portrait of an elderly woman wearing a green cotton saree reviewing savings at dusk';
  assert.equal(hasExplicitCharacterDescription(explicitPrompt), true);
  const resAExplicit = resolveShotPromptPreservingUserInput({
    slot: 'A',
    sceneIndex: 1,
    rawUserPrompt: explicitPrompt,
    protagonistHint,
    buildEmptyFallback: () => 'AUTO SCENE A',
  });
  assert.equal(resAExplicit.effectivePrompt.includes('salaried professional in his early 30s'), false);
  assert.ok(resAExplicit.effectivePrompt.includes(explicitPrompt));
  assert.ok(resAExplicit.suggestions.some((s) => s.code === 'protagonist_skipped_explicit_character'));

  // Even without explicit appearance, protagonist hint is surfaced as a suggestion instead of blindly mutated
  const neutralPrompt = 'An investor looking out across Mumbai skyline at twilight';
  const resANeutral = resolveShotPromptPreservingUserInput({
    slot: 'A',
    sceneIndex: 3,
    rawUserPrompt: neutralPrompt,
    protagonistHint,
    buildEmptyFallback: () => 'AUTO SCENE A',
  });
  assert.equal(resANeutral.effectivePrompt.includes('salaried professional in his early 30s'), false);
  assert.ok(resANeutral.suggestions.some((s) => s.code === 'protagonist_suggestion'));

  // Only empty prompts invoke the fallback builder
  const resEmpty = resolveShotPromptPreservingUserInput({
    slot: 'B',
    sceneIndex: 4,
    rawUserPrompt: '   ',
    buildEmptyFallback: () => 'wide architectural bank interior',
  });
  assert.equal(resEmpty.usedFallback, true);
  assert.equal(resEmpty.preservedOriginalPrompt, null);
  assert.ok(resEmpty.effectivePrompt.includes('wide architectural bank interior'));
  assert.ok(resEmpty.suggestions.some((s) => s.code === 'auto_fallback_empty_prompt'));
});

test('Fix 5 & 6: explicit audio failure states and publish_gate hard-blockers for missing narration / rejected thumbnail', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audit_audio_test_'));
  try {
    await assert.rejects(
      () =>
        synthesizeMbSceneVoice({
          text: '   ',
          preferredProvider: 'edge_neural_madhur',
          role: 'setup',
          workDir: tmpDir,
          fileStem: 'empty_strict',
          failOnSilentFallback: true,
        }),
      (err: unknown) => err instanceof NarrationSynthesisError && err.code === 'EMPTY_NARRATION'
    );

    const softEmpty = await synthesizeMbSceneVoice({
      text: '   ',
      preferredProvider: 'edge_neural_madhur',
      role: 'setup',
      workDir: tmpDir,
      fileStem: 'empty_soft',
      failOnSilentFallback: false,
    });
    assert.equal(softEmpty.audioStatus, 'failed_empty');
    assert.equal(softEmpty.providerUsed, 'silent_empty');
    assert.equal(softEmpty.fallbackUsed, true);
    assert.ok(softEmpty.audioError);

    const dummyMp4 = path.join(tmpDir, 'dummy.mp4');
    fs.writeFileSync(dummyMp4, Buffer.alloc(64));

    const fakeDb = {
      get: async (sql: string) => {
        if (sql.includes('FROM render_jobs')) {
          return {
            job_id: 'job_audit_1',
            status: 'COMPLETED',
            output_path: dummyMp4,
            input_manifest: JSON.stringify({ scriptId: 1 }),
            validation_report: JSON.stringify({
              scriptId: 1,
              voiceProviderUsed: 'silent_fallback',
              audioStatus: 'failed_missing_narration',
              productionReady: false,
              thumbnailApproved: false,
              qaGate: { passed: true },
              youtubePolicyAudit: { monetizationReady: true, risks: [] },
            }),
          };
        }
        return null;
      },
      all: async () => [],
    } as unknown as Parameters<typeof evaluatePublishEligibility>[0];

    const gate = await evaluatePublishEligibility(fakeDb, {
      jobId: 'job_audit_1',
      platform: 'youtube',
    });
    assert.equal(gate.eligible, false);
    const codes = gate.hardBlockers.map((b) => b.code);
    assert.ok(codes.includes('missing_required_narration'));
    assert.ok(codes.includes('not_production_ready'));
    assert.ok(codes.includes('emergency_tts_fallback'));
    assert.ok(codes.includes('thumbnail_not_approved'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Fix 3, 6 & 7: source invariants for removed soft thumbnail bypass, clean capped-CRF encoding, and UI transparency', () => {
  const rendererSource = fs.readFileSync(path.resolve('src/server/engines/mb_video_renderer.ts'), 'utf8');
  assert.equal(
    rendererSource.includes('thumbnail_promoted_with_soft_similarity_warning'),
    false,
    'Soft-similarity thumbnail promotion bypass must remain removed'
  );
  assert.equal(
    rendererSource.includes('`${targetBitrateMbps}M`'),
    false,
    'Redundant -b:v flag alongside -crf must remain removed'
  );
  assert.ok(rendererSource.includes("rateControlMode: 'capped_crf'"));
  assert.ok(rendererSource.includes('graphicsEngineUsed: effectiveGraphicsEngineUsed'));

  const uiSource = fs.readFileSync(path.resolve('src/pages/MbRahasyaStudioPage.tsx'), 'utf8');
  assert.ok(uiSource.includes("'/mb/hyperframes-status'"));
  assert.equal(
    uiSource.includes('GSAP Charts, Devanagari Karaoke Captions, Chapters &amp; Outro'),
    false,
    'UI must not unconditionally claim karaoke captions when disabled by default'
  );
  assert.ok(uiSource.includes('Draft downgrade reason:'));
});

test('Fix 1 (DB integration): initializing in-memory database preserves inserted stories across re-initialization', async () => {
  const db = await initAppDatabase({ pgliteDataDir: 'memory://' });
  await db.run(
    `INSERT INTO mb_stories (story_key, title, epic, pillar, status)
     VALUES ('audit_preserve_key', 'Audit Data Preservation Story', 'india', 'wealth', 'ready')
     ON CONFLICT (story_key) DO NOTHING`
  );
  const before = await db.get<{ c: number }>(
    `SELECT COUNT(*) AS c FROM mb_stories WHERE story_key = 'audit_preserve_key'`
  );
  assert.equal(Number(before?.c || 0), 1);

  const purgeAttempt = await purgeAllStoriesAndImagesPermanently(db);
  assert.equal(purgeAttempt.ran, false);
  assert.equal(purgeAttempt.blocked, true);

  const after = await db.get<{ c: number }>(
    `SELECT COUNT(*) AS c FROM mb_stories WHERE story_key = 'audit_preserve_key'`
  );
  assert.equal(Number(after?.c || 0), 1);
});
