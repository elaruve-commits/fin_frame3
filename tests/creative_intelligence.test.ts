import assert from 'node:assert/strict';
import type { MBScriptBlueprint } from '../src/shared/mbRahasyaTypes';
import {
  extractStructuredCharacterProfiles,
  runContinuityAudit,
} from '../src/shared/characterProfiles';
import { buildStoryCreativeDirection } from '../src/server/services/mb_creative_director';
import { buildStoryDrivenThumbnailDirection } from '../src/server/services/thumbnail_art_direction';
import { THUMBNAIL_STYLE_MAP, THUMBNAIL_STYLES_52 } from '../src/shared/thumbnailStyles52';
import {
  getI2vProviderStatus,
  I2vNotConfiguredError,
  generateI2vSceneClip,
  selectHeroScenesForI2v,
} from '../src/server/engines/mb_i2v_provider';
import {
  assessCrossEpisodeOriginality,
  jaccardSimilarity,
} from '../src/server/services/mb_originality_service';
import type { AppDb } from '../src/server/db/app_db';

function makeBlueprint(overrides?: Partial<MBScriptBlueprint>): MBScriptBlueprint {
  return {
    title: '1992 Share Bazaar Scam Exposed',
    titleHinglish: '1992 Share Bazaar Scam',
    epic: 'india',
    pillar: 'scams_and_frauds',
    sourceType: 'historical_archive',
    sourceRef: 'JPC Report 1992',
    language: 'hi',
    artStyle: 'cinematic_documentary',
    durationSec: 300,
    yearTag: '1991–1992',
    hookMood: 'twist',
    selectedHookIndex: 0,
    themeId: 'dalal_indigo',
    characters: ['Harshad Mehta', 'dalal_street'],
    hooks: [{ index: 0, label: 'Twist Hook', spokenLine: 'एक बैंक रसीद ने ₹4,000 करोड़ का पूरा बाजार हिला दिया।', onScreenText: '₹4,000 करोड़', mood: 'twist' }],
    ctaLoopLine: 'सच्चाई जाननी हो तो आगे देखिए।',
    seoTitle: '1992 Scam Explained',
    seoDescription: 'Investigation of 1992 Indian stock market scam worth ₹4,000 crore.',
    thumbnailConcept: {
      headlineHi: '₹4,000 करोड़ का खेल',
      headlineHinglish: '4000 Crore Ka Khel',
      emotionCue: 'shock',
      visualScene: 'Dramatic 1992 Dalal Street heritage stock exchange at dusk with paper bank receipts',
      colorScheme: 'obsidian slate, crimson accent',
    },
    scenes: [
      {
        sceneIndex: 1,
        actId: 'act_1',
        label: 'Cold Open',
        role: 'hook',
        hookShift: true,
        narrationLine: '1992 में Dalal Street पर एक बैंक रसीद ने ₹4,000 करोड़ हिला दिए।',
        onScreenCaption: '₹4,000 करोड़ का खेल',
        imagePrompt: 'wide atmospheric 1992 Mumbai Dalal Street sandstone building under monsoon sodium streetlamps, vintage broker in dark suit',
        durationSec: 5,
      },
      {
        sceneIndex: 2,
        actId: 'act_1',
        label: 'Trading Floor',
        role: 'setup',
        hookShift: false,
        narrationLine: 'सुबह से शाम तक ट्रेडिंग हॉल में अफरातफरी थी।',
        onScreenCaption: 'ट्रेडिंग हॉल में अफरातफरी',
        imagePrompt: 'bright noon sunlight in trading room, Harshad Mehta checking smartphone screen and modern LED billboard',
        durationSec: 5,
      },
      {
        sceneIndex: 3,
        actId: 'act_2',
        label: 'Climax',
        role: 'reveal',
        hookShift: true,
        narrationLine: 'जब सच्चाई सामने आई तो पूरा सिस्टम हिल गया।',
        onScreenCaption: 'पूरा सिस्टम हिल गया',
        imagePrompt: 'dramatic low-key close-up of stamped bank receipt paper stack inside Reserve Bank vault',
        durationSec: 6,
        overlays: {
          dataGraphic: {
            type: 'bar_compare',
            title: 'रकम का अंतर',
            dataPoints: [
              { label: '1991', value: 1200 },
              { label: '1992', value: 4000 },
            ],
          },
        },
      },
      {
        sceneIndex: 4,
        actId: 'act_2',
        label: 'Lesson',
        role: 'cta',
        hookShift: false,
        narrationLine: 'यह कहानी आज भी हर निवेशक के लिए सबक है।',
        onScreenCaption: 'हर निवेशक के लिए सबक',
        imagePrompt: 'quiet empty Mumbai financial district at dawn reflecting rain puddles',
        durationSec: 4,
      },
    ],
    ...overrides,
  } as MBScriptBlueprint;
}

async function runTests(): Promise<void> {
  // 1. Story-aware creative director orchestrates existing catalogs & varies scenes
  {
    const bp = makeBlueprint();
    const cd1 = buildStoryCreativeDirection({
      blueprint: bp,
      episodeKey: 'ep_1992_scam',
      recentTemplateIds: [],
      recentOpeningTypes: [],
      availableBgmTracks: [
        'bgm_01_crisis_crash_tension.mp3',
        'bgm_02_investigation_fraud_dossier.mp3',
      ],
    });
    assert.equal(cd1.genre, 'financial_thriller');
    assert.equal(cd1.narrativeStructure, 'cold_open_mystery');
    assert.ok(cd1.historicalPeriod.includes('1990s'));
    assert.ok(cd1.locations.some((l) => l.includes('Dalal Street')));
    assert.equal(cd1.sceneVisualPlans.length, 4);
    assert.equal(cd1.editingRhythm.visualVarietyScore, 100);
    assert.equal(cd1.recommendedBgmTrack, 'bgm_02_investigation_fraud_dossier.mp3');

    // Different story with first episode's choices in cooldown must select distinct template/opening/BGM
    const bp2 = makeBlueprint({
      title: 'Why Loss Aversion Hurts Middle Class Investors',
      titleHinglish: 'Loss Aversion Middle Class Investors',
      pillar: 'money_psychology',
      yearTag: '2024',
      characters: [],
    });
    const cd2 = buildStoryCreativeDirection({
      blueprint: bp2,
      episodeKey: 'ep_loss_aversion',
      recentTemplateIds: [cd1.selectedTemplate.id],
      recentMotionProfiles: [cd1.selectedMotionProfile.id],
      recentOpeningTypes: [cd1.selectedOpeningType],
      recentBgmTracks: [cd1.recommendedBgmTrack],
      recentThumbnailStyleIds: [cd1.recommendedThumbnailStyle.id],
    });
    assert.equal(cd2.genre, 'human_psychology_essay');
    assert.notEqual(cd2.selectedTemplate.id, cd1.selectedTemplate.id);
    assert.notEqual(cd2.selectedOpeningType, cd1.selectedOpeningType);
    assert.notEqual(cd2.recommendedThumbnailStyle.id, cd1.recommendedThumbnailStyle.id);
    assert.equal(cd2.characterProfiles.length, 0, 'Must not force generic protagonists onto concept stories');
    console.log('✓ 1. Story-aware creative director adapts genre/catalog picks & prevents repeats');
  }

  // 2. Structured character profiles & continuity audit catch anachronisms + lighting flips
  {
    const bp = makeBlueprint({
      characterProfiles: [
        {
          id: 'harshad_mehta',
          name: 'Harshad Mehta',
          role: 'stockbroker',
          appearance: 'late-30s Indian broker, mustache',
          clothing: 'white cotton shirt and dark blazer',
          ageDescription: 'late 30s',
          physicalAttributes: 'broad build, calm expression',
        },
      ],
    } as Partial<MBScriptBlueprint>);
    const profiles = extractStructuredCharacterProfiles(bp);
    assert.equal(profiles.length, 1);
    assert.equal(profiles[0].source, 'json_explicit');

    const audit = runContinuityAudit(bp, profiles);
    assert.ok(audit.issues.some((i) => i.category === 'historical_period'));
    assert.ok(audit.score < 100);
    console.log(`✓ 2. Character profiles & continuity audit caught ${audit.issues.length} issue(s) (score=${audit.score}/100)`);
  }

  // 3. Story-driven thumbnail direction evaluates readability & catches misleading claims
  {
    const bpClean = makeBlueprint();
    const style = THUMBNAIL_STYLE_MAP['a01_paper_tear'] || THUMBNAIL_STYLES_52[0];
    const dirClean = buildStoryDrivenThumbnailDirection({
      blueprint: bpClean,
      style,
      characterNames: ['Harshad Mehta'],
      historicalPeriod: '1990s Era',
    });
    assert.equal(dirClean.aspectRatio, '16:9');
    assert.equal(dirClean.honestyCheck.passed, true);
    assert.equal(dirClean.honestyCheck.misleadingRisk, 'low');

    const bpClickbait = makeBlueprint({
      thumbnailConcept: {
        headlineHi: '100% guaranteed ₹99999 crore secret trick free money',
        headlineHinglish: '100% guaranteed secret trick',
        emotionCue: 'shock',
        colorScheme: 'bright gold, dark black',
        visualScene: 'Gold coins raining',
      },
    });
    const dirBad = buildStoryDrivenThumbnailDirection({ blueprint: bpClickbait, style });
    assert.equal(dirBad.honestyCheck.passed, false);
    assert.equal(dirBad.honestyCheck.misleadingRisk, 'high');
    console.log('✓ 3. Thumbnail direction enforces typography hierarchy, readability, and honesty check');
  }

  // 4. Cross-episode originality assessment detects prompt/narration overlap
  {
    const bp = makeBlueprint();
    const fakeDb = {
      all: async (sql: string) => {
        if (sql.includes('FROM mb_scripts')) {
          return [{ id: 99, title: 'Near Duplicate 1992 Story', script_json: bp }];
        }
        return [];
      },
      get: async () => undefined,
    } as unknown as AppDb;

    assert.equal(jaccardSimilarity(new Set(['a', 'b']), new Set(['a', 'b'])), 1);
    const report = await assessCrossEpisodeOriginality({
      db: fakeDb,
      scriptId: 1,
      blueprint: bp,
      currentTemplateId: 'classic_noir',
    });
    assert.equal(report.status, 'high_similarity');
    assert.ok(report.flags.some((f) => f.dimension === 'backgrounds'));
    assert.ok(report.flags.some((f) => f.dimension === 'narration_structure'));
    assert.ok(report.recommendations.length > 0);
    console.log(`✓ 4. Originality detector flagged overlap cleanly (score=${report.originalityScore}/100, status=${report.status})`);
  }

  // 5. Optional I2V provider stays honest & throws when unconfigured
  {
    const status = getI2vProviderStatus();
    assert.equal(status.configured, false);
    assert.equal(status.mode, 'disabled');
    const heroes = selectHeroScenesForI2v(makeBlueprint());
    assert.ok(heroes.length >= 2);
    assert.equal(heroes[0].sceneIndex, 1);

    await assert.rejects(
      () =>
        generateI2vSceneClip({
          imagePath: '/tmp/nonexistent.png',
          motionPrompt: 'slow push',
          durationSec: 4,
          aspectRatio: '16:9',
          outputPath: '/tmp/out.mp4',
        }),
      (err: unknown) => err instanceof I2vNotConfiguredError
    );
    console.log('✓ 5. Optional I2V architecture stays honestly disabled/unconfigured and selects hero scenes');
  }

  console.log('\nALL CREATIVE INTELLIGENCE TESTS PASSED');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
