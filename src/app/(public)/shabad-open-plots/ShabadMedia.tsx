'use client'

import { useState } from 'react'
import Image from 'next/image'
import { ChevronLeft, ChevronRight, Play } from 'lucide-react'
import { extractYouTubeId } from '@/lib/utils'

// Only the requested photo or video should use bandwidth while a buyer is filling in the form.
export function ShabadMedia({ images, videoUrl, youtubeUrl }: {
  images: string[]
  videoUrl?: string
  youtubeUrl?: string
}) {
  const [index, setIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const youtubeId = youtubeUrl && extractYouTubeId(youtubeUrl)
  const control = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg text-sm font-semibold text-brand-primary hover:bg-brand-soft'

  return (
    <div className="mt-8">
      <h3 className="mb-3 text-lg font-semibold text-brand-ink">Explore Collaborate County</h3>
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-brand-border bg-brand-deep">
        {playing && youtubeId ? (
          <iframe
            title="Collaborate County, Shabad project video"
            src={`https://www.youtube.com/embed/${encodeURIComponent(youtubeId)}?autoplay=1&rel=0`}
            allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen
            className="absolute inset-0 h-full w-full border-0"
          />
        ) : playing && videoUrl ? (
          <video src={videoUrl} aria-label="Collaborate County, Shabad project video" className="absolute inset-0 h-full w-full object-contain" autoPlay playsInline controls />
        ) : (
          <Image
            src={images[index]} alt={`Collaborate County, Shabad, project photo ${index + 1}`}
            fill loading="lazy" fetchPriority="low" sizes="(max-width: 896px) 100vw, 848px" className="object-contain"
          />
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        {!playing && images.length > 1 && (
          <div className="flex items-center gap-1">
            <button type="button" className={control} aria-label="Previous project photo" onClick={() => setIndex((index + images.length - 1) % images.length)}>
              <ChevronLeft aria-hidden="true" className="size-5" />
            </button>
            <span className="text-sm tabular-nums text-brand-ink" aria-live="polite">{index + 1} of {images.length}</span>
            <button type="button" className={control} aria-label="Next project photo" onClick={() => setIndex((index + 1) % images.length)}>
              <ChevronRight aria-hidden="true" className="size-5" />
            </button>
          </div>
        )}
        {(youtubeId || videoUrl) && (
          <button type="button" className={`${control} px-2`} onClick={() => setPlaying(!playing)}>
            {!playing && <Play className="size-4" aria-hidden="true" />}
            {playing ? 'Back to photos' : 'Play site video'}
          </button>
        )}
      </div>
    </div>
  )
}
