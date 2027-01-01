import fs from 'fs';
import sharp from 'sharp';

export interface SceneImageQualityReport {
  ok: boolean;
  width: number;
  height: number;
  format: string;
  aspectRatio: number;
  dHash: string | null;
  meanLuma: number;
  lumaStdDev: number;
  blankOrBlack: boolean;
  bakedTextRisk: boolean;
  bakedTextEdgeScore: number;
  upscaled: boolean;
  warnings: string[];
  errors: string[];
}

export interface EnsureMinimumPlateResolutionResult {
  upscaled: boolean;
  originalWidth: number;
  originalHeight: number;
  finalWidth: number;
  finalHeight: number;
  method: 'none' | 'lanczos3_unsharp';
}

/**
 * Computes a 64-bit perceptual difference hash (dHash) as a 16-char hex string.
 * Uses a 9x8 grayscale resize with zero LLM dependencies.
 */
export async function computeImageDHash(filePathOrBuffer: string | Buffer): Promise<string> {
  const { data } = await sharp(filePathOrBuffer)
    .grayscale()
    .resize(9, 8, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let bits = '';
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = data[y * 9 + x];
      const right = data[y * 9 + x + 1];
      bits += left > right ? '1' : '0';
    }
  }

  let hex = '';
  for (let i = 0; i < 64; i += 4) {
    hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  }
  return hex;
}

/**
 * Returns the Hamming distance (0..64) between two equal-length hex hashes.
 */
export function hammingDistanceHex(hashA: string | null | undefined, hashB: string | null | undefined): number {
  if (!hashA || !hashB || hashA.length !== hashB.length) return 64;
  let dist = 0;
  for (let i = 0; i < hashA.length; i++) {
    const a = parseInt(hashA[i], 16);
    const b = parseInt(hashB[i], 16);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 64;
    let xor = a ^ b;
    while (xor > 0) {
      dist += xor & 1;
      xor >>= 1;
    }
  }
  return dist;
}

/**
 * Heuristic baked-text detector: scans the top/bottom caption bands and mid-frame
 * for dense high-frequency horizontal strokes (characteristic of baked AI gibberish text).
 * Returns a normalized edge-density ratio in [0, 1].
 */
async function computeBakedTextEdgeScore(filePathOrBuffer: string | Buffer): Promise<number> {
  const width = 320;
  const height = 180;
  const { data } = await sharp(filePathOrBuffer)
    .grayscale()
    .resize(width, height, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Scan top band (0-20%), bottom band (78-98%), and lower-center band (55-75%)
  const bands: Array<[number, number]> = [
    [0, Math.floor(height * 0.2)],
    [Math.floor(height * 0.55), Math.floor(height * 0.75)],
    [Math.floor(height * 0.78), height - 1],
  ];

  let maxBandScore = 0;
  for (const [yStart, yEnd] of bands) {
    let sharpTransitions = 0;
    let strongRows = 0;
    let totalRows = 0;

    for (let y = Math.max(1, yStart); y < Math.min(height - 1, yEnd); y++) {
      let rowTransitions = 0;
      for (let x = 2; x < width - 2; x++) {
        const dx = Math.abs(data[y * width + x] - data[y * width + x - 1]);
        const dx2 = Math.abs(data[y * width + x + 1] - data[y * width + x]);
        // High-contrast vertical stroke edges with rapid polarity alternation resemble text glyphs
        if (dx > 52 || (dx > 38 && dx2 > 38)) {
          rowTransitions++;
        }
      }
      totalRows++;
      sharpTransitions += rowTransitions;
      if (rowTransitions >= 28) strongRows++;
    }

    if (totalRows > 0) {
      const rowFraction = strongRows / totalRows;
      const density = sharpTransitions / (totalRows * width);
      const bandScore = Math.min(1, density * 3.8 * 0.65 + rowFraction * 0.35);
      if (bandScore > maxBandScore) maxBandScore = bandScore;
    }
  }

  return Number(maxBandScore.toFixed(3));
}

/**
 * Inspects a generated scene image for decode integrity, aspect ratio, blank/black frames,
 * perceptual hash (for duplicate detection), and baked-text edge density.
 */
export async function inspectSceneImageQuality(
  filePath: string,
  options?: {
    expectedAspect?: '16:9' | '9:16' | '1:1';
    minWidth?: number;
    minHeight?: number;
    existingHashes?: Array<{ label: string; dHash: string }>;
    duplicateHammingThreshold?: number;
  }
): Promise<SceneImageQualityReport> {
  const warnings: string[] = [];
  const errors: string[] = [];

  if (!filePath || !fs.existsSync(filePath)) {
    return {
      ok: false,
      width: 0,
      height: 0,
      format: '',
      aspectRatio: 0,
      dHash: null,
      meanLuma: 0,
      lumaStdDev: 0,
      blankOrBlack: true,
      bakedTextRisk: false,
      bakedTextEdgeScore: 0,
      upscaled: false,
      warnings,
      errors: ['Image file does not exist on disk.'],
    };
  }

  try {
    const img = sharp(filePath);
    const meta = await img.metadata();
    const width = Number(meta.width || 0);
    const height = Number(meta.height || 0);
    const format = String(meta.format || '');

    if (width <= 0 || height <= 0) {
      return {
        ok: false,
        width,
        height,
        format,
        aspectRatio: 0,
        dHash: null,
        meanLuma: 0,
        lumaStdDev: 0,
        blankOrBlack: true,
        bakedTextRisk: false,
        bakedTextEdgeScore: 0,
        upscaled: false,
        warnings,
        errors: ['Image decoded with zero width or height.'],
      };
    }

    const aspectRatio = Number((width / height).toFixed(3));
    const stats = await sharp(filePath).grayscale().stats();
    const ch = stats.channels[0];
    const meanLuma = Number((ch?.mean ?? 0).toFixed(2));
    const lumaStdDev = Number((ch?.stdev ?? 0).toFixed(2));

    const blankOrBlack =
      lumaStdDev < 4.5 ||
      (meanLuma < 8 && lumaStdDev < 12) ||
      (meanLuma > 247 && lumaStdDev < 12);

    if (blankOrBlack) {
      errors.push(`Image appears blank, solid-color, or severely under/overexposed (mean=${meanLuma}, std=${lumaStdDev}).`);
    }

    const minW = options?.minWidth ?? 640;
    const minH = options?.minHeight ?? 360;
    if (width < minW || height < minH) {
      warnings.push(`Low image resolution detected (${width}x${height}; recommended >= ${minW}x${minH}).`);
    }

    if (options?.expectedAspect) {
      const targetRatio =
        options.expectedAspect === '16:9' ? 16 / 9 : options.expectedAspect === '9:16' ? 9 / 16 : 1;
      const delta = Math.abs(aspectRatio - targetRatio) / targetRatio;
      if (delta > 0.14) {
        warnings.push(`Aspect ratio mismatch (${aspectRatio} vs expected ${options.expectedAspect} ~${targetRatio.toFixed(2)}).`);
      }
    }

    const dHash = await computeImageDHash(filePath);
    const dupThreshold = options?.duplicateHammingThreshold ?? 6;
    if (options?.existingHashes && options.existingHashes.length > 0) {
      for (const prev of options.existingHashes) {
        const dist = hammingDistanceHex(dHash, prev.dHash);
        if (dist <= dupThreshold) {
          warnings.push(`Perceptual duplicate detected: similar to ${prev.label} (dHash distance=${dist}).`);
          break;
        }
      }
    }

    const bakedTextEdgeScore = await computeBakedTextEdgeScore(filePath);
    const bakedTextRisk = bakedTextEdgeScore >= 0.42;
    if (bakedTextRisk) {
      warnings.push(`Possible baked-in text/gibberish detected in frame bands (edgeScore=${bakedTextEdgeScore}).`);
    }

    return {
      ok: errors.length === 0,
      width,
      height,
      format,
      aspectRatio,
      dHash,
      meanLuma,
      lumaStdDev,
      blankOrBlack,
      bakedTextRisk,
      bakedTextEdgeScore,
      upscaled: false,
      warnings,
      errors,
    };
  } catch (err) {
    return {
      ok: false,
      width: 0,
      height: 0,
      format: '',
      aspectRatio: 0,
      dHash: null,
      meanLuma: 0,
      lumaStdDev: 0,
      blankOrBlack: true,
      bakedTextRisk: false,
      bakedTextEdgeScore: 0,
      upscaled: false,
      warnings,
      errors: [`Image integrity decode failed: ${(err as Error).message}`],
    };
  }
}

/**
 * Upscales a scene plate in-place using Lanczos3 + subtle unsharp masking only when
 * its dimensions fall below the target minimum (e.g., sub-1080p provider output).
 * Preserves aspect ratio using `fit: 'inside'` or `cover`? Uses `fit: 'outside'` so
 * the upscaled plate cleanly covers targetW x targetH without letterboxing.
 */
export async function ensureMinimumPlateResolution(
  filePath: string,
  targetW: number,
  targetH: number
): Promise<EnsureMinimumPlateResolutionResult> {
  const safeTargetW = Math.max(256, Math.round(targetW));
  const safeTargetH = Math.max(256, Math.round(targetH));

  const meta = await sharp(filePath).metadata();
  const origW = Number(meta.width || 0);
  const origH = Number(meta.height || 0);
  if (origW <= 0 || origH <= 0) {
    throw new Error(`Cannot upscale invalid image at ${filePath}`);
  }

  if (origW >= safeTargetW && origH >= safeTargetH) {
    return {
      upscaled: false,
      originalWidth: origW,
      originalHeight: origH,
      finalWidth: origW,
      finalHeight: origH,
      method: 'none',
    };
  }

  const scale = Math.max(safeTargetW / origW, safeTargetH / origH);
  // Cap local upscale factor at 2.25x to avoid amplifying JPEG/diffusion artifacts excessively
  const clampedScale = Math.min(2.25, scale);
  const newW = Math.round(origW * clampedScale);
  const newH = Math.round(origH * clampedScale);

  const tmpPath = `${filePath}.upscale_${Date.now()}.tmp`;
  const fmt = (meta.format || '').toLowerCase();
  let pipeline = sharp(filePath)
    .resize(newW, newH, { kernel: sharp.kernel.lanczos3, fit: 'fill' })
    .sharpen({ sigma: 0.7, m1: 0.45, m2: 1.6 });

  if (fmt === 'jpeg' || fmt === 'jpg') {
    pipeline = pipeline.jpeg({ quality: 94, mozjpeg: true });
  } else if (fmt === 'webp') {
    pipeline = pipeline.webp({ quality: 92 });
  } else {
    pipeline = pipeline.png({ compressionLevel: 6 });
  }

  await pipeline.toFile(tmpPath);
  fs.renameSync(tmpPath, filePath);

  return {
    upscaled: true,
    originalWidth: origW,
    originalHeight: origH,
    finalWidth: newW,
    finalHeight: newH,
    method: 'lanczos3_unsharp',
  };
}
