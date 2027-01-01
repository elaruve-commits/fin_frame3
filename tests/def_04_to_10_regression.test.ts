import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import {
  ALL_CANONICAL_BGM_TRACKS,
  buildStoryCreativeDirection,
} from '../src/server/services/mb_creative_director';
import {
  computeWcagContrastRatio,
  certifyTemplateMatrix,
} from '../src/server/services/template_certification_service';
import { DOC_RENDER_TEMPLATES } from '../src/shared/docRenderTemplates';
import {
  extractShortThumbnailHook,
  renderThumbnailWithStyle52,
} from '../src/server/services/thumbnail_compositor';
import {
  assessThumbnailReadability,
  computeThumbnailFingerprint,
  cosineSimilarity,
  hexHammingDistance64,
} from '../src/server/services/thumbnail_similarity';
import {
  DEFAULT_HF_MIN_STANDARD_MEM_MB,
  resolveHyperframesRenderQualityDetailed,
} from '../src/server/services/mb_hyperframes_service';
import {
  parseDocumentaryImportInput,
} from '../src/shared/documentaryImportExport';

const STOPWORD_ENDINGS = new Set([
  'का', 'की', 'के', 'में', 'से', 'को', 'ने', 'पर', 'तो', 'और', 'या', 'है', 'था', 'थे', 'थी', 'हैं',
  'दो', 'तीन', 'चार', 'पाँच', 'पांच', 'जिसने', 'जिसे', 'जिन्हें', 'जिनका', 'जिनके', 'जिनकी',
  'पूरी', 'पूरा', 'पूरे', 'पहले', 'पहला', 'पहली', 'अपना', 'अपनी', 'अपने', 'यही', 'वही',
  'बदल', 'फ़र्ज़ी', 'फर्जी', 'शेयर', 'करोड़', 'लाख', 'अरब',
]);

async function makeTempBg(outPath: string, c1: string, c2: string, accent: string): Promise<string> {
  const svg = `<svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
      <radialGradient id="gl" cx="72%" cy="38%" r="48%">
        <stop offset="0%" stop-color="${accent}" stop-opacity="0.55"/>
        <stop offset="100%" stop-color="#000" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="1280" height="720" fill="url(#g)"/>
    <rect width="1280" height="720" fill="url(#gl)"/>
  </svg>`;
  await sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toFile(outPath);
  return outPath;
}

test('DEF-04: 1,000-story BGM rotation uses all 20 canonical tracks with zero immediate or 5-window repeats', () => {
  const pillars = [
    'scams_and_frauds',
    'corporate_empires',
    'market_crashes',
    'banking_and_currency',
    'money_psychology',
    'middle_class_money',
    'startups_entrepreneurs',
    'economic_history',
  ];
  const recentBgms: string[] = [];
  const counts = new Map<string, number>();
  let immediateRepeats = 0;
  let window5Repeats = 0;
  const canonicalSet = new Set(ALL_CANONICAL_BGM_TRACKS);

  for (let i = 0; i < 1000; i++) {
    const pillar = pillars[i % pillars.length];
    const dir = buildStoryCreativeDirection({
      blueprint: {
        title: `Regression Story ${i}: ${pillar === 'banking_and_currency' ? 'RBI monetary policy UPI inflation EMI tax' : 'corporate market duel'}`,
        epic: i % 2 === 0 ? 'india' : 'global',
        pillar,
        language: 'hi',
        scenes: [],
      } as any,
      episodeKey: `def04_seed_${i}`,
      recentBgmTracks: recentBgms.slice(0, 5),
    });
    const bgm = dir.recommendedBgmTrack;
    assert.ok(canonicalSet.has(bgm), `Non-canonical BGM track selected: ${bgm}`);
    if (recentBgms[0] === bgm) immediateRepeats++;
    if (recentBgms.slice(0, 5).includes(bgm)) window5Repeats++;
    recentBgms.unshift(bgm);
    counts.set(bgm, (counts.get(bgm) || 0) + 1);
  }

  assert.equal(counts.size, 20, `Expected all 20 tracks used, got ${counts.size}`);
  assert.equal(immediateRepeats, 0, `Unexpected immediate BGM repeats: ${immediateRepeats}`);
  assert.equal(window5Repeats, 0, `Unexpected 5-story window BGM repeats: ${window5Repeats}`);
});

test('DEF-05 & DEF-09: All 30 templates pass certification including newsroom_strip 9:16 header overlap and UI contrast >= 3.0:1', async () => {
  const report = await certifyTemplateMatrix(null, { deepRasterCheck: true });
  const docRecords = report.records.filter((r) => r.kind === 'doc_template');
  assert.equal(docRecords.length, 30, `Expected 30 doc template records, got ${docRecords.length}`);
  const docFailures = docRecords.filter((t) => t.status !== 'certified');
  assert.equal(
    docFailures.length,
    0,
    `Expected 30/30 doc templates certified, failures: ${JSON.stringify(docFailures.map((f) => ({ id: f.templateId, reasons: f.failureReasons })), null, 2)}`
  );

  for (const tpl of DOC_RENDER_TEMPLATES) {
    const rVig = computeWcagContrastRatio(tpl.colorGrade.accentColor, tpl.colorGrade.vignetteColor);
    const rDark = computeWcagContrastRatio(tpl.colorGrade.accentColor, '#080A10');
    assert.ok(
      rVig >= 3.0 && rDark >= 3.0,
      `Template ${tpl.id} accent ${tpl.colorGrade.accentColor} failed 3.0:1 UI contrast (vig=${rVig.toFixed(2)}, dark=${rDark.toFixed(2)})`
    );
  }

  // Spot-check newsroom_strip ink pairs
  const newsroomIds = ['breaking_broadcast', 'dalal_street_dusk', 'bse_pulse_desk', 'global_newsdesk'];
  for (const id of newsroomIds) {
    const tpl = DOC_RENDER_TEMPLATES.find((t) => t.id === id);
    assert.ok(tpl, `Missing newsroom template ${id}`);
    const w = computeWcagContrastRatio('#FFFFFF', tpl.colorGrade.accentColor);
    const d = computeWcagContrastRatio('#0B0F17', tpl.colorGrade.accentColor);
    assert.ok(Math.max(w, d) >= 4.5, `Newsroom template ${id} header ink contrast < 4.5:1 (white=${w.toFixed(2)}, dark=${d.toFixed(2)})`);
  }
});

test('DEF-06: extractShortThumbnailHook preserves complete Hindi phrases without dangling stopwords or detached units', () => {
  const titles = [
    'UPI ने कैसे बदल दिया भारत का पूरा पेमेंट सिस्टम?',
    '₹2.7 लाख करोड़ का शेयर बाज़ार घोटाला: एक आदमी ने कैसे हिलाई अर्थव्यवस्था',
    'कोडैक ने खुद बनाया डिजिटल कैमरा, फिर भी कैसे हो गया दिवालिया?',
    '1991 का आर्थिक संकट: जब भारत के पास बचे थे सिर्फ दो हफ्ते के डॉलर',
    'एक ट्रेडर ने 233 साल पुराने बेयरिंग्स बैंक को कैसे डुबो दिया?',
    'नोकिया का पतन: 40% बाज़ार हिस्सेदारी से शून्य तक का सफ़र',
    'रुपया बनाम डॉलर: 1947 से अब तक की पूरी कहानी',
    'आख़िर क्यों हर मिडिल क्लास परिवार फँस जाता है EMI के जाल में?',
  ];
  for (const title of titles) {
    const hook = extractShortThumbnailHook(title, 4);
    const words = hook.split(/\s+/).filter(Boolean);
    assert.ok(words.length >= 2 && words.length <= 6, `Unexpected word count for "${hook}" from "${title}"`);
    const first = words[0].toLowerCase();
    const last = words[words.length - 1].toLowerCase();
    assert.equal(STOPWORD_ENDINGS.has(last), false, `Dangling ending "${last}" in "${hook}" (from "${title}")`);
    assert.equal(
      ['का', 'की', 'के', 'में', 'से', 'को', 'करोड़', 'लाख', 'अरब'].includes(first),
      false,
      `Orphan start "${first}" in "${hook}" (from "${title}")`
    );
  }
});

test('DEF-07: HyperFrames quality resolution supports env HF_MIN_STANDARD_MEM_MB and distinguishes 1080p fast-encode from preview draft', () => {
  const prev = process.env.HF_MIN_STANDARD_MEM_MB;
  try {
    delete process.env.HF_MIN_STANDARD_MEM_MB;
    assert.equal(DEFAULT_HF_MIN_STANDARD_MEM_MB, 2560);

    // 1080p cinema under 1700MB RAM: downgraded to draft quality for backward compat, labeled standard_fast_encode
    const lowMem1080 = resolveHyperframesRenderQualityDetailed({
      renderMode: 'cinema',
      width: 1920,
      height: 1080,
      availableMemoryMb: 1700,
    });
    assert.equal(lowMem1080.quality, 'draft');
    assert.equal(lowMem1080.requestedQuality, 'standard');
    assert.equal(lowMem1080.downgraded, true);
    assert.equal(lowMem1080.encodingProfile, 'standard_fast_encode');
    assert.equal(lowMem1080.resolutionTier, '1080p_plus');
    assert.equal(lowMem1080.minMemoryMb, 2560);
    assert.ok(lowMem1080.downgradeReasons.some((r) => r.startsWith('insufficient_memory:1700mb_below_2560mb')));

    // Env-configurable threshold
    process.env.HF_MIN_STANDARD_MEM_MB = '1536';
    const envOverride = resolveHyperframesRenderQualityDetailed({
      renderMode: 'cinema',
      width: 1920,
      height: 1080,
      availableMemoryMb: 1700,
    });
    assert.equal(envOverride.quality, 'standard');
    assert.equal(envOverride.encodingProfile, 'standard_balanced');
    assert.equal(envOverride.downgraded, false);

    // Unsafe low env threshold is ignored (falls back to 2560MB)
    process.env.HF_MIN_STANDARD_MEM_MB = '128';
    const unsafeEnv = resolveHyperframesRenderQualityDetailed({
      renderMode: 'cinema',
      width: 1920,
      height: 1080,
      availableMemoryMb: 1700,
    });
    assert.equal(unsafeEnv.minMemoryMb, 2560);
    assert.equal(unsafeEnv.quality, 'draft');

    // Non-cinema / 720p is honestly preview_draft
    const preview720 = resolveHyperframesRenderQualityDetailed({
      renderMode: 'fast',
      width: 1280,
      height: 720,
      availableMemoryMb: 4096,
    });
    assert.equal(preview720.encodingProfile, 'preview_draft');
    assert.equal(preview720.resolutionTier, '720p_or_lower');
  } finally {
    if (prev === undefined) delete process.env.HF_MIN_STANDARD_MEM_MB;
    else process.env.HF_MIN_STANDARD_MEM_MB = prev;
  }
});

test('DEF-08: Thumbnail QA passes a05_salmon_broadsheet, rejects genuine low contrast, and separates e29 vs f35 layouts', async () => {
  const tmpDir = '/tmp/fkf_def08_test';
  fs.mkdirSync(tmpDir, { recursive: true });
  const bgGold = await makeTempBg(path.join(tmpDir, 'bg_gold.jpg'), '#1F1507', '#0E1726', '#D4AF37');
  const bgCrisis = await makeTempBg(path.join(tmpDir, 'bg_crisis.jpg'), '#1A080C', '#0F172A', '#DC2626');

  const a05 = await renderThumbnailWithStyle52({
    assetPath: bgGold,
    headline: 'नोकिया का ऐतिहासिक पतन',
    supportingHook: '40% शेयर बाज़ार हिस्सेदारी से शून्य तक का दर्दनाक सफ़र',
    storyTitle: 'Nokia Fall',
    title: 'Nokia Fall',
    hookMood: 'collapse',
    styleId: 'a05_salmon_broadsheet',
    yearTag: '2013',
    isAiScene: false,
  });
  const a05Read = await assessThumbnailReadability(a05.jpegBuffer, a05.textBox);
  assert.ok(a05Read.contrastRatio >= 4.5, `Expected a05 contrast >= 4.5, got ${a05Read.contrastRatio}`);
  assert.equal(a05Read.occlusionRisk, false);

  // Genuine low-contrast control MUST still fail < 4.5:1
  const lowSvg = `<svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
    <rect width="1280" height="720" fill="#777777"/>
    <text x="80" y="340" font-size="30" font-weight="bold" fill="#888888">Low Contrast Test Text</text>
  </svg>`;
  const lowBuf = await sharp(Buffer.from(lowSvg)).jpeg({ quality: 92 }).toBuffer();
  const lowRead = await assessThumbnailReadability(lowBuf, { x: 70, y: 300, w: 420, h: 52 });
  assert.ok(lowRead.contrastRatio < 4.5, `Expected low-contrast control < 4.5, got ${lowRead.contrastRatio}`);
  assert.equal(lowRead.occlusionRisk, true);

  // e29 vs f35 must be visually distinct
  const e29 = await renderThumbnailWithStyle52({
    assetPath: bgCrisis,
    headline: 'लेहमैन का आखिरी दिन',
    supportingHook: '₹600B का महासंकट',
    storyTitle: 'Lehman',
    title: 'Lehman',
    hookMood: 'crisis',
    styleId: 'e29_noir_rain_glow',
    yearTag: '2008',
    isAiScene: false,
  });
  const f35 = await renderThumbnailWithStyle52({
    assetPath: bgGold,
    headline: 'सोना बनाम राख',
    supportingHook: 'जब ₹100 बन गए ₹1',
    storyTitle: 'Gold vs Ash',
    title: 'Gold vs Ash',
    hookMood: 'collapse',
    styleId: 'f35_gold_vs_ash',
    yearTag: '1998',
    isAiScene: false,
  });
  const fpE29 = await computeThumbnailFingerprint(e29.jpegBuffer);
  const fpF35 = await computeThumbnailFingerprint(f35.jpegBuffer);
  assert.ok(hexHammingDistance64(fpE29.dhash64, fpF35.dhash64) >= 16, 'e29 and f35 dHash too close');
  assert.ok(cosineSimilarity(fpE29.edgeGridSig, fpF35.edgeGridSig) < 0.75, 'e29 and f35 edge layout too similar');

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('DEF-10: test_2_extra_short_under_90s.json passes with zero errors, zero short_duration, and zero long_shot_hold warnings while keeping corporate_filing warning honest', () => {
  const raw = fs.readFileSync(path.join(process.cwd(), 'test_2_extra_short_under_90s.json'), 'utf8');
  const parsed = parseDocumentaryImportInput(raw);
  assert.equal(parsed.errorCount, 0, `Unexpected errors: ${JSON.stringify(parsed.issues)}`);
  assert.equal(parsed.scripts.length, 2);
  const codes = parsed.issues.map((i) => i.code);
  assert.equal(codes.includes('short_duration'), false, `Unexpected short_duration warning: ${JSON.stringify(parsed.issues)}`);
  assert.equal(codes.includes('long_shot_hold'), false, `Unexpected long_shot_hold warning: ${JSON.stringify(parsed.issues)}`);
  assert.ok(codes.includes('normalized_source_type'), 'Legacy corporate_filing alias warning must remain transparent');

  // Verify 5–12 min stories without enough words still emit short_duration (contract NOT weakened)
  const shortAsLong = JSON.parse(raw);
  shortAsLong.stories[0].documentary.targetMinutes = 8;
  const parsedLong = parseDocumentaryImportInput(JSON.stringify({ schemaVersion: '2.0', stories: [shortAsLong.stories[0]] }));
  assert.ok(parsedLong.issues.some((i) => i.code === 'short_duration'), '8-min story with ~1 min script must still warn short_duration');
});
