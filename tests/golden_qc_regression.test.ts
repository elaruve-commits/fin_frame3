import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DOC_RENDER_TEMPLATES,
  OPENING_TYPES,
  RENDER_COMPOSITION_SPEC_EPOCH,
  computeDocTemplateSpecHash,
  computeOpeningTypeSpecHash,
} from '../src/shared/docRenderTemplates';
import {
  THUMBNAIL_STYLES_52,
  computeThumbnailStyleSpecHash,
} from '../src/shared/thumbnailStyles52';
import {
  computeBoldTextCardLayoutBox,
  computeDataGraphicLayoutBox,
  computeLowerThirdLayoutBox,
} from '../src/server/services/mb_hyperframes_compositions';
import {
  certifyTemplateMatrix,
  computeOutroVariantSpecHash,
} from '../src/server/services/template_certification_service';
import { OUTRO_VARIANT_IDS } from '../src/server/engines/render_cooldown_scheduler';

interface GoldenBaseline {
  epoch: string;
  counts: {
    docTemplates: number;
    thumbnailStyles: number;
    openingTypes: number;
    outroVariants: number;
  };
  docTemplateHashes: Record<string, string>;
  thumbnailStyleHashes: Record<string, string>;
  openingTypeHashes: Record<string, string>;
  outroVariantHashes: Record<string, string>;
  goldenGeometry: {
    landscapeBoldUpper: unknown;
    landscapeDataTopRight: unknown;
    landscapeLowerThird: unknown;
    portraitBoldUpper: unknown;
    portraitDataTopCenter: unknown;
    portraitLowerThird: unknown;
  };
}

test('Golden-reference regression matches committed spec hashes, geometry, and full 99-spec certification baseline', async () => {
  const baselinePath = path.resolve(process.cwd(), 'tests/golden/qc_baselines.json');
  assert.ok(fs.existsSync(baselinePath), 'Missing tests/golden/qc_baselines.json');
  const golden = JSON.parse(fs.readFileSync(baselinePath, 'utf-8')) as GoldenBaseline;

  assert.equal(RENDER_COMPOSITION_SPEC_EPOCH, golden.epoch);
  assert.equal(DOC_RENDER_TEMPLATES.length, golden.counts.docTemplates);
  assert.equal(THUMBNAIL_STYLES_52.length, golden.counts.thumbnailStyles);
  assert.equal(OPENING_TYPES.length, golden.counts.openingTypes);
  assert.equal(OUTRO_VARIANT_IDS.length, golden.counts.outroVariants);

  for (const tpl of DOC_RENDER_TEMPLATES) {
    assert.equal(
      computeDocTemplateSpecHash(tpl),
      golden.docTemplateHashes[tpl.id],
      `Template spec hash drifted for ${tpl.id} — re-certify and update golden baseline explicitly if intentional`
    );
  }
  for (const st of THUMBNAIL_STYLES_52) {
    assert.equal(
      computeThumbnailStyleSpecHash(st),
      golden.thumbnailStyleHashes[st.id],
      `Thumbnail spec hash drifted for ${st.id}`
    );
  }
  for (const op of OPENING_TYPES) {
    assert.equal(
      computeOpeningTypeSpecHash(op),
      golden.openingTypeHashes[op],
      `Opening spec hash drifted for ${op}`
    );
  }
  for (const v of OUTRO_VARIANT_IDS) {
    assert.equal(
      computeOutroVariantSpecHash(v),
      golden.outroVariantHashes[v],
      `Outro variant hash drifted for ${v}`
    );
  }

  // Layout geometry regression checks
  assert.deepEqual(
    computeBoldTextCardLayoutBox(1920, 1080, 'upper_card'),
    golden.goldenGeometry.landscapeBoldUpper
  );
  assert.deepEqual(
    computeDataGraphicLayoutBox(1920, 1080, 'top_right', undefined),
    golden.goldenGeometry.landscapeDataTopRight
  );
  assert.deepEqual(
    computeLowerThirdLayoutBox(1920, 1080),
    golden.goldenGeometry.landscapeLowerThird
  );
  assert.deepEqual(
    computeBoldTextCardLayoutBox(1080, 1920, 'upper_card'),
    golden.goldenGeometry.portraitBoldUpper
  );
  assert.deepEqual(
    computeDataGraphicLayoutBox(1080, 1920, 'top_center', undefined),
    golden.goldenGeometry.portraitDataTopCenter
  );
  assert.deepEqual(
    computeLowerThirdLayoutBox(1080, 1920),
    golden.goldenGeometry.portraitLowerThird
  );

  // Full matrix deep raster check against all 99 specs passes 100%
  const report = await certifyTemplateMatrix(null, { deepRasterCheck: true });
  assert.equal(report.failedCount, 0);
  assert.equal(report.certifiedCount, 30 + 52 + 12 + 5);
});
