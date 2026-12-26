import { DEFAULT_LOGO_CROP, type LogoCropSettings, type LogoRotation } from './branding-types'

export type AlignmentAxis = 'x' | 'y'
export type AlignmentEdge = 'start' | 'center' | 'end'

export interface DrawTransform {
  /** Total pixel translation from canvas/viewport center. */
  offsetX: number
  offsetY: number
  /** Uniform scale applied to natural image dimensions. */
  scale: number
  /** Rendered width/height of the unrotated image before rotation transform. */
  drawWidth: number
  drawHeight: number
  /** Effective axis-aligned bounding box dimensions after quarter-turn rotation. */
  effectiveWidth: number
  effectiveHeight: number
  /** Rotation in radians. */
  rotationRad: number
  /** Inner safe square size after paddingPct is subtracted. */
  innerBoxSize: number
}

/** Swaps image dimensions when rotated by 90° or 270°. */
export function getEffectiveDimensions(
  naturalWidth: number,
  naturalHeight: number,
  rotation: LogoRotation
): { width: number; height: number } {
  if (rotation === 90 || rotation === 270) {
    return { width: naturalHeight, height: naturalWidth }
  }
  return { width: naturalWidth, height: naturalHeight }
}

/** Computes zoom value required for the rotated image to completely cover the circle square. */
export function computeFillZoom(
  naturalWidth: number,
  naturalHeight: number,
  rotation: LogoRotation = 0
): number {
  const eff = getEffectiveDimensions(naturalWidth, naturalHeight, rotation)
  if (eff.width <= 0 || eff.height <= 0) return 1
  const minDim = Math.min(eff.width, eff.height)
  const maxDim = Math.max(eff.width, eff.height)
  return Math.min(4, Math.max(1, Number((maxDim / minDim).toFixed(4))))
}

/**
 * Single source of truth for circular logo transform math.
 * Used identically by the live Logo Studio preview and the high-resolution canvas exporter
 * so the saved PNG matches the preview pixel-for-pixel.
 */
export function computeDrawTransform(params: {
  naturalWidth: number
  naturalHeight: number
  outputSize: number
  crop: LogoCropSettings
}): DrawTransform {
  const { naturalWidth, naturalHeight, outputSize } = params
  const crop = { ...DEFAULT_LOGO_CROP, ...params.crop }

  const eff = getEffectiveDimensions(naturalWidth, naturalHeight, crop.rotation)
  const safePadding = Math.max(0, Math.min(30, crop.paddingPct)) / 100
  const innerBoxSize = outputSize * (1 - safePadding * 2)

  const baseScale =
    eff.width > 0 && eff.height > 0
      ? Math.min(innerBoxSize / eff.width, innerBoxSize / eff.height)
      : 1
  const scale = baseScale * crop.zoom

  const drawWidth = naturalWidth * scale
  const drawHeight = naturalHeight * scale
  const effectiveWidth = eff.width * scale
  const effectiveHeight = eff.height * scale

  return {
    offsetX: crop.panX * outputSize,
    offsetY: crop.panY * outputSize,
    scale,
    drawWidth,
    drawHeight,
    effectiveWidth,
    effectiveHeight,
    rotationRad: (crop.rotation * Math.PI) / 180,
    innerBoxSize,
  }
}

/**
 * Computes the normalized panX or panY (-1 .. 1) that snaps the visible edge of the
 * image cleanly against the left/center/right or top/middle/bottom of the circle box.
 */
export function computeAlignmentPan(params: {
  naturalWidth: number
  naturalHeight: number
  outputSize: number
  crop: LogoCropSettings
  axis: AlignmentAxis
  edge: AlignmentEdge
}): number {
  if (params.edge === 'center') return 0
  const { outputSize } = params
  if (outputSize <= 0) return 0

  const transform = computeDrawTransform({
    naturalWidth: params.naturalWidth,
    naturalHeight: params.naturalHeight,
    outputSize,
    crop: params.crop,
  })

  const dim = params.axis === 'x' ? transform.effectiveWidth : transform.effectiveHeight
  const halfDelta = (transform.innerBoxSize - dim) / 2
  const targetOffset = params.edge === 'start' ? -halfDelta : halfDelta
  return clampNormalizedPan(targetOffset / outputSize)
}

export function clampNormalizedPan(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(-1, Math.min(1, Number(value.toFixed(5))))
}

export function rotateClockwise(rotation: LogoRotation): LogoRotation {
  return (((rotation + 90) % 360) as LogoRotation)
}

export function rotateCounterClockwise(rotation: LogoRotation): LogoRotation {
  return (((rotation + 270) % 360) as LogoRotation)
}
