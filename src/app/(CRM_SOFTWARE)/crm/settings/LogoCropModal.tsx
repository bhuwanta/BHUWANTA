'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Crop,
  Grid,
  Loader2,
  Maximize2,
  Minimize2,
  Move,
  RotateCcw,
  RotateCw,
  Sliders,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  BRANDING_DEFAULT_BG_COLOR,
  DEFAULT_LOGO_CROP,
  type LogoCropSettings,
} from '@/lib/branding-types'
import {
  clampNormalizedPan,
  computeAlignmentPan,
  computeDrawTransform,
  computeFillZoom,
  rotateClockwise,
  rotateCounterClockwise,
} from '@/lib/branding-crop'
import BackCloses from '@/components/BackCloses'

const REF_VIEWPORT = 240
const EXPORT_SIZE = 512

interface LogoCropModalProps {
  imageSrc: string
  imgElement: HTMLImageElement
  accentColor: string
  companyName: string
  isUploading: boolean
  initialCrop?: LogoCropSettings
  onClose: () => void
  onConfirm: (payload: {
    croppedBlob: Blob
    sourceBlob: Blob | null
    crop: LogoCropSettings
  }) => Promise<void>
}

function renderCircleCanvas(params: {
  canvas: HTMLCanvasElement
  img: HTMLImageElement
  size: number
  crop: LogoCropSettings
}) {
  const { canvas, img, size, crop } = params
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  ctx.clearRect(0, 0, size, size)
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'

  ctx.save()
  ctx.beginPath()
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2)
  ctx.closePath()
  ctx.clip()

  const t = computeDrawTransform({
    naturalWidth: img.naturalWidth,
    naturalHeight: img.naturalHeight,
    outputSize: size,
    crop,
  })

  ctx.translate(size / 2 + t.offsetX, size / 2 + t.offsetY)
  ctx.rotate(t.rotationRad)
  ctx.drawImage(img, -t.drawWidth / 2, -t.drawHeight / 2, t.drawWidth, t.drawHeight)
  ctx.restore()
}

export default function LogoCropModal({
  imageSrc,
  imgElement,
  accentColor,
  companyName,
  isUploading,
  initialCrop,
  onClose,
  onConfirm,
}: LogoCropModalProps) {
  const [crop, setCrop] = useState<LogoCropSettings>({
    ...(initialCrop || DEFAULT_LOGO_CROP),
    bgMode: 'transparent',
    bgColor: BRANDING_DEFAULT_BG_COLOR,
  })
  const [showGuides, setShowGuides] = useState(true)
  const [isDragging, setIsDragging] = useState(false)
  const [previewDataUrl, setPreviewDataUrl] = useState<string>('')

  const dragStartRef = useRef<{
    x: number
    y: number
    panX: number
    panY: number
    viewportPx: number
  } | null>(null)
  const mainCanvasRef = useRef<HTMLCanvasElement>(null)

  const naturalWidth = imgElement.naturalWidth
  const naturalHeight = imgElement.naturalHeight

  // Compute percentages against a unit reference box so rendering is pixel-exact at ANY mobile/desktop circle size.
  const unitTransform = useMemo(
    () =>
      computeDrawTransform({
        naturalWidth,
        naturalHeight,
        outputSize: 100,
        crop,
      }),
    [naturalWidth, naturalHeight, crop]
  )

  useEffect(() => {
    const canvas = mainCanvasRef.current
    if (!canvas) return
    renderCircleCanvas({ canvas, img: imgElement, size: 256, crop })
    try {
      setPreviewDataUrl(canvas.toDataURL('image/png'))
    } catch {
      // Ignore tainted canvas errors (impossible for local data URLs).
    }
  }, [imgElement, crop])

  // Keyboard accessibility: Arrow keys nudge, +/- zoom, Escape closes
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isUploading) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return

      const step = (e.shiftKey ? 10 : 1) / REF_VIEWPORT
      if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setCrop((prev) => ({ ...prev, panX: clampNormalizedPan(prev.panX - step) }))
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        setCrop((prev) => ({ ...prev, panX: clampNormalizedPan(prev.panX + step) }))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setCrop((prev) => ({ ...prev, panY: clampNormalizedPan(prev.panY - step) }))
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        setCrop((prev) => ({ ...prev, panY: clampNormalizedPan(prev.panY + step) }))
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        setCrop((prev) => ({ ...prev, zoom: Math.min(4, Number((prev.zoom + 0.05).toFixed(2))) }))
      } else if (e.key === '-') {
        e.preventDefault()
        setCrop((prev) => ({ ...prev, zoom: Math.max(0.25, Number((prev.zoom - 0.05).toFixed(2))) }))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isUploading, onClose])

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    const viewportPx = Math.max(120, rect.width || REF_VIEWPORT)
    setIsDragging(true)
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: crop.panX, panY: crop.panY, viewportPx }
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return
    e.preventDefault()
    const { viewportPx } = dragStartRef.current
    const dx = (e.clientX - dragStartRef.current.x) / viewportPx
    const dy = (e.clientY - dragStartRef.current.y) / viewportPx
    setCrop((prev) => ({
      ...prev,
      panX: clampNormalizedPan(dragStartRef.current!.panX + dx),
      panY: clampNormalizedPan(dragStartRef.current!.panY + dy),
    }))
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    setIsDragging(false)
    dragStartRef.current = null
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {}
  }

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault()
    const delta = e.deltaY < 0 ? 0.08 : -0.08
    setCrop((prev) => ({
      ...prev,
      zoom: Math.max(0.25, Math.min(4, Number((prev.zoom + delta).toFixed(2)))),
    }))
  }

  const align = useCallback(
    (axis: 'x' | 'y', edge: 'start' | 'center' | 'end') => {
      setCrop((prev) => {
        const nextVal = computeAlignmentPan({
          naturalWidth,
          naturalHeight,
          outputSize: REF_VIEWPORT,
          crop: prev,
          axis,
          edge,
        })
        return axis === 'x' ? { ...prev, panX: nextVal } : { ...prev, panY: nextVal }
      })
    },
    [naturalWidth, naturalHeight]
  )

  const nudge = (axis: 'x' | 'y', px: number) => {
    const delta = px / REF_VIEWPORT
    setCrop((prev) =>
      axis === 'x'
        ? { ...prev, panX: clampNormalizedPan(prev.panX + delta) }
        : { ...prev, panY: clampNormalizedPan(prev.panY + delta) }
    )
  }

  const handleFitCircle = () => {
    setCrop((prev) => ({ ...prev, zoom: 1, panX: 0, panY: 0, fitMode: 'fit' }))
  }

  const handleFillCircle = () => {
    setCrop((prev) => ({
      ...prev,
      zoom: computeFillZoom(naturalWidth, naturalHeight, prev.rotation),
      panX: 0,
      panY: 0,
      fitMode: 'fill',
    }))
  }

  const handleResetAll = () => {
    setCrop({
      ...DEFAULT_LOGO_CROP,
      bgMode: 'transparent',
      bgColor: BRANDING_DEFAULT_BG_COLOR,
    })
  }

  const handleApply = async () => {
    const finalCrop: LogoCropSettings = {
      ...crop,
      bgMode: 'transparent',
      bgColor: BRANDING_DEFAULT_BG_COLOR,
    }
    const exportCanvas = document.createElement('canvas')
    renderCircleCanvas({ canvas: exportCanvas, img: imgElement, size: EXPORT_SIZE, crop: finalCrop })

    const croppedBlob: Blob | null = await new Promise((resolve) =>
      exportCanvas.toBlob((b) => resolve(b), 'image/png', 0.96)
    )
    if (!croppedBlob) return

    // Cap source dimensions so combined multipart upload stays safely under Vercel's 4.5 MB limit.
    const maxSrc = 1280
    const srcScale = Math.min(1, maxSrc / Math.max(naturalWidth, naturalHeight))
    const srcCanvas = document.createElement('canvas')
    srcCanvas.width = Math.max(1, Math.round(naturalWidth * srcScale))
    srcCanvas.height = Math.max(1, Math.round(naturalHeight * srcScale))
    const srcCtx = srcCanvas.getContext('2d')
    let sourceBlob: Blob | null = null
    if (srcCtx) {
      srcCtx.imageSmoothingEnabled = true
      srcCtx.imageSmoothingQuality = 'high'
      srcCtx.drawImage(imgElement, 0, 0, srcCanvas.width, srcCanvas.height)
      sourceBlob = await new Promise((resolve) =>
        srcCanvas.toBlob((b) => resolve(b), 'image/png', 0.92)
      )
    }

    await onConfirm({ croppedBlob, sourceBlob, crop: finalCrop })
  }

  const displayName = companyName || 'Bhuwanta'
  const checkerboardStyle: React.CSSProperties = {
    backgroundImage:
      'linear-gradient(45deg, rgba(255,255,255,0.08) 25%, transparent 25%), linear-gradient(-45deg, rgba(255,255,255,0.08) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(255,255,255,0.08) 75%), linear-gradient(-45deg, transparent 75%, rgba(255,255,255,0.08) 75%)',
    backgroundSize: '16px 16px',
    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
  }

  const iconBtnCls =
    'min-h-[40px] min-w-[40px] sm:min-h-[32px] sm:min-w-[32px] flex items-center justify-center rounded-lg border border-[#e2e8f0] bg-[#f8fafc] hover:bg-[#edf2f7] active:bg-[#e2e8f0] text-[#5a6a80] shrink-0 transition-colors'
  const alignBtnCls =
    'min-h-[38px] sm:min-h-0 px-2 sm:px-2.5 py-1.5 sm:py-1 text-[11px] font-semibold rounded-md border border-[#e2e8f0] bg-[#f8fafc] hover:bg-[#edf2f7] active:bg-[#e2e8f0] text-[#0f1d33] inline-flex items-center justify-center gap-1 whitespace-nowrap transition-colors'

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={() => {
        if (!isUploading) onClose()
      }}
    >
      <BackCloses onBack={() => { if (!isUploading) onClose() }} />
      <div
        className="bg-white rounded-t-2xl sm:rounded-2xl border border-[#e8ecf2] shadow-2xl w-full max-w-3xl max-h-[96dvh] sm:max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Logo Studio — Adjust and Align Circle Logo"
      >
        {/* Sticky Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3.5 sm:px-6 sm:py-4 border-b border-[#f1f4f8] bg-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: accentColor }}
            >
              <Crop size={17} />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-[#0f1d33] truncate">
                Logo Studio (Circle Format)
              </h3>
              <p className="text-[11px] sm:text-xs text-[#5a6a80] line-clamp-1">
                Updates Website, CRM, BDCP, Favicons, Emails & Receipts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            aria-label="Close Logo Studio"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-[#8a99ad] hover:text-[#0f1d33] rounded-lg hover:bg-[#f1f4f8] transition-colors disabled:opacity-50 shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5">
            {/* Left / Top on mobile: Interactive circular stage + live multi-surface previews */}
            <div className="md:col-span-5 flex flex-col gap-3">
              <div className="relative bg-[#0b1320] rounded-2xl px-4 py-5 sm:p-5 flex flex-col items-center justify-center select-none overflow-hidden border border-[#1e2a3a]">
                <button
                  type="button"
                  onClick={() => setShowGuides((s) => !s)}
                  title="Toggle center guides and favicon safe ring"
                  className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[10px] font-semibold text-white/90 transition-colors"
                >
                  <Grid size={12} />
                  {showGuides ? 'Hide Guides' : 'Show Guides'}
                </button>

                {/* Fluid Circular Viewport (scales cleanly down to small phones) */}
                <div
                  className="relative w-[min(240px,64vw)] aspect-square rounded-full overflow-hidden border-2 shadow-[0_0_0_9999px_rgba(11,19,32,0.86)] cursor-grab active:cursor-grabbing flex items-center justify-center touch-none"
                  style={{
                    borderColor: accentColor,
                    ...checkerboardStyle,
                  }}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  onWheel={handleWheel}
                  title="Drag to align, scroll to zoom, or use arrow keys"
                >
                  {/* Wrapper translates by exact % of the circular stage */}
                  <div
                    className="pointer-events-none select-none absolute inset-0 flex items-center justify-center"
                    style={{
                      transform: `translate(${crop.panX * 100}%, ${crop.panY * 100}%)`,
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imageSrc}
                      alt="Logo crop target"
                      draggable={false}
                      style={{
                        width: `${unitTransform.drawWidth}%`,
                        height: `${unitTransform.drawHeight}%`,
                        transform: `rotate(${crop.rotation}deg)`,
                        transformOrigin: 'center center',
                      }}
                      className="pointer-events-none select-none max-w-none shrink-0"
                    />
                  </div>

                  {showGuides && (
                    <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                      <div className="w-full h-px border-b border-dashed border-white/35" />
                      <div className="h-full w-px border-r border-dashed border-white/35 absolute" />
                      <div className="w-[80%] h-[80%] rounded-full border border-dashed border-amber-300/45 absolute" />
                    </div>
                  )}
                </div>

                <div className="mt-3 flex items-center gap-1.5 text-[11px] text-[#93a4b8] font-medium text-center">
                  <Move size={12} style={{ color: accentColor }} className="shrink-0" />
                  <span className="sm:hidden">Drag inside circle to move</span>
                  <span className="hidden sm:inline">Drag or use arrow keys • Scroll to zoom</span>
                </div>
              </div>

              <canvas ref={mainCanvasRef} className="hidden" aria-hidden="true" />

              {/* Live Multi-Surface Preview Strip */}
              <div className="rounded-xl border border-[#e8ecf2] bg-[#f8fafc] p-3 space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#5a6a80]">
                  Live Preview Across App
                </div>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-[#00291e] p-2 flex flex-col items-center gap-1">
                    {previewDataUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={previewDataUrl} alt="" className="h-8 w-8 sm:h-9 sm:w-9 rounded-full object-contain" />
                    )}
                    <span className="text-[9px] text-white/80 font-medium">Website</span>
                  </div>
                  <div className="rounded-lg bg-white border border-[#e8ecf2] p-2 flex flex-col items-center gap-1">
                    {previewDataUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={previewDataUrl} alt="" className="h-8 w-8 sm:h-9 sm:w-9 rounded-full object-contain" />
                    )}
                    <span className="text-[9px] text-[#5a6a80] font-medium">CRM & BDCP</span>
                  </div>
                  <div className="rounded-lg bg-[#eef2f6] border border-[#dce3ec] p-2 flex flex-col items-center gap-1">
                    <div className="inline-flex items-center gap-1 rounded-t-md bg-white px-1.5 py-1 border border-[#dce3ec] shadow-2xs max-w-full">
                      {previewDataUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={previewDataUrl} alt="" className="h-4 w-4 rounded-full object-contain shrink-0" />
                      )}
                      <span className="text-[9px] text-[#0f1d33] font-semibold truncate max-w-[34px]">
                        {displayName}
                      </span>
                    </div>
                    <span className="text-[9px] text-[#5a6a80] font-medium">Favicon</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Right / Bottom on mobile: Precision Controls */}
            <div className="md:col-span-7 space-y-4">
              {/* Zoom */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0f1d33] flex items-center gap-1.5">
                    <Sliders size={13} className="text-[#5a6a80]" />
                    Zoom & Scale
                  </span>
                  <button
                    type="button"
                    onClick={() => setCrop((prev) => ({ ...prev, zoom: 1 }))}
                    title="Reset zoom to 100%"
                    className="font-mono font-semibold text-[#0f1d33] hover:underline px-1.5 py-0.5 rounded bg-[#f8fafc]"
                  >
                    {Math.round(crop.zoom * 100)}%
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCrop((prev) => ({ ...prev, zoom: Math.max(0.25, Number((prev.zoom - 0.1).toFixed(2))) }))}
                    className={iconBtnCls}
                    title="Zoom Out"
                    aria-label="Zoom Out"
                  >
                    <ZoomOut size={15} />
                  </button>
                  <input
                    type="range"
                    min="0.25"
                    max="4"
                    step="0.01"
                    value={crop.zoom}
                    onChange={(e) => setCrop((prev) => ({ ...prev, zoom: parseFloat(e.target.value) }))}
                    aria-label="Zoom level"
                    className="flex-1 h-2.5 sm:h-2 bg-[#e2e8f0] rounded-lg appearance-none cursor-pointer touch-pan-x accent-[var(--crm-accent,#c4a55a)]"
                  />
                  <button
                    type="button"
                    onClick={() => setCrop((prev) => ({ ...prev, zoom: Math.min(4, Number((prev.zoom + 0.1).toFixed(2))) }))}
                    className={iconBtnCls}
                    title="Zoom In"
                    aria-label="Zoom In"
                  >
                    <ZoomIn size={15} />
                  </button>
                </div>
              </div>

              {/* Horizontal (Left / Right) Alignment */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0f1d33]">Left / Right Alignment</span>
                  <span className="font-mono text-[#5a6a80] tabular-nums">{Math.round(crop.panX * 100)}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => nudge('x', -4)} className={iconBtnCls} title="Nudge Left" aria-label="Nudge Left">
                    <ArrowLeft size={14} />
                  </button>
                  <input
                    type="range"
                    min="-1"
                    max="1"
                    step="0.01"
                    value={crop.panX}
                    onChange={(e) => setCrop((prev) => ({ ...prev, panX: clampNormalizedPan(parseFloat(e.target.value)) }))}
                    aria-label="Horizontal alignment"
                    className="flex-1 h-2.5 sm:h-2 bg-[#e2e8f0] rounded-lg appearance-none cursor-pointer touch-pan-x accent-[var(--crm-accent,#c4a55a)]"
                  />
                  <button type="button" onClick={() => nudge('x', 4)} className={iconBtnCls} title="Nudge Right" aria-label="Nudge Right">
                    <ArrowRight size={14} />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button type="button" onClick={() => align('x', 'start')} className={alignBtnCls}>
                    <AlignStartVertical size={12} className="shrink-0" /> Left
                  </button>
                  <button type="button" onClick={() => align('x', 'center')} className={alignBtnCls}>
                    <AlignCenterVertical size={12} className="shrink-0" /> Center
                  </button>
                  <button type="button" onClick={() => align('x', 'end')} className={alignBtnCls}>
                    <AlignEndVertical size={12} className="shrink-0" /> Right
                  </button>
                </div>
              </div>

              {/* Vertical (Top / Bottom) Alignment */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0f1d33]">Top / Bottom Alignment</span>
                  <span className="font-mono text-[#5a6a80] tabular-nums">{Math.round(crop.panY * 100)}%</span>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => nudge('y', -4)} className={iconBtnCls} title="Nudge Up" aria-label="Nudge Up">
                    <ArrowUp size={14} />
                  </button>
                  <input
                    type="range"
                    min="-1"
                    max="1"
                    step="0.01"
                    value={crop.panY}
                    onChange={(e) => setCrop((prev) => ({ ...prev, panY: clampNormalizedPan(parseFloat(e.target.value)) }))}
                    aria-label="Vertical alignment"
                    className="flex-1 h-2.5 sm:h-2 bg-[#e2e8f0] rounded-lg appearance-none cursor-pointer touch-pan-x accent-[var(--crm-accent,#c4a55a)]"
                  />
                  <button type="button" onClick={() => nudge('y', 4)} className={iconBtnCls} title="Nudge Down" aria-label="Nudge Down">
                    <ArrowDown size={14} />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button type="button" onClick={() => align('y', 'start')} className={alignBtnCls}>
                    <AlignStartHorizontal size={12} className="shrink-0" /> Top
                  </button>
                  <button type="button" onClick={() => align('y', 'center')} className={alignBtnCls}>
                    <AlignCenterHorizontal size={12} className="shrink-0" /> Middle
                  </button>
                  <button type="button" onClick={() => align('y', 'end')} className={alignBtnCls}>
                    <AlignEndHorizontal size={12} className="shrink-0" /> Bottom
                  </button>
                </div>
              </div>

              {/* Inner Padding */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[#0f1d33]">Circle Inner Padding</span>
                  <span className="font-mono text-[#5a6a80] tabular-nums">{Math.round(crop.paddingPct)}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="30"
                  step="1"
                  value={crop.paddingPct}
                  onChange={(e) => setCrop((prev) => ({ ...prev, paddingPct: Number(e.target.value) }))}
                  aria-label="Inner circle padding"
                  className="w-full h-2.5 sm:h-2 bg-[#e2e8f0] rounded-lg appearance-none cursor-pointer touch-pan-x accent-[var(--crm-accent,#c4a55a)]"
                />
              </div>

              {/* Quick Framing & Rotation */}
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 pt-0.5">
                <button type="button" onClick={handleFitCircle} className="min-h-[40px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#e2e8f0] bg-[#f8fafc] hover:bg-[#edf2f7] text-[#0f1d33] inline-flex items-center justify-center gap-1.5">
                  <Minimize2 size={13} /> Fit in Circle
                </button>
                <button type="button" onClick={handleFillCircle} className="min-h-[40px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#e2e8f0] bg-[#f8fafc] hover:bg-[#edf2f7] text-[#0f1d33] inline-flex items-center justify-center gap-1.5">
                  <Maximize2 size={13} /> Fill Circle
                </button>
                <button type="button" onClick={() => setCrop((prev) => ({ ...prev, rotation: rotateCounterClockwise(prev.rotation) }))} className="min-h-[40px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#e2e8f0] bg-[#f8fafc] hover:bg-[#edf2f7] text-[#0f1d33] inline-flex items-center justify-center gap-1">
                  <RotateCcw size={13} /> Rotate Left
                </button>
                <button type="button" onClick={() => setCrop((prev) => ({ ...prev, rotation: rotateClockwise(prev.rotation) }))} className="min-h-[40px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#e2e8f0] bg-[#f8fafc] hover:bg-[#edf2f7] text-[#0f1d33] inline-flex items-center justify-center gap-1">
                  <RotateCw size={13} /> Rotate Right
                </button>
                <button type="button" onClick={handleResetAll} className="col-span-2 sm:col-span-1 min-h-[40px] sm:min-h-0 px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#e2e8f0] bg-white hover:bg-[#edf2f7] text-[#5a6a80] inline-flex items-center justify-center">
                  Reset All
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Footer with iOS Safe-Area Inset */}
        <div className="shrink-0 flex items-center gap-2 px-4 py-3 sm:px-6 sm:py-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-[#f1f4f8] bg-white sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            disabled={isUploading}
            className="flex-1 sm:flex-none min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-[#5a6a80] hover:text-[#0f1d33] bg-[#f8fafc] hover:bg-[#edf2f7] rounded-xl border border-[#e2e8f0] transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            disabled={isUploading}
            className="flex-[1.6] sm:flex-none min-h-[44px] sm:min-h-0 px-4 py-2 text-xs font-semibold text-white rounded-xl shadow-sm transition-all hover:opacity-90 active:scale-[0.98] inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
            style={{ backgroundColor: accentColor }}
          >
            {isUploading ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
            {isUploading ? 'Saving & Syncing...' : 'Save & Apply Everywhere'}
          </button>
        </div>
      </div>
    </div>
  )
}
