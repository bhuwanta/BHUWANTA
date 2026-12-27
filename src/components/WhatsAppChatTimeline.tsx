'use client'

import { readIncoming, type IncomingMedia } from '@/lib/whatsapp/message-text'

export interface ChatActivity { activity_type: string; details: string; created_at: string }

const formatTime = (value: string) => new Date(value).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: true })

function Attachment({ media }: { media: IncomingMedia }) {
  const src = `/api/whatsapp/media/${media.mediaId}`
  const is = (kind: string) => media.type === kind || media.mime.startsWith(`${kind}/`)
  return (
    <div className="mt-2 rounded-lg overflow-hidden border border-[#e8ecf2] bg-black/5">
      {is('video') ? (
        <video controls playsInline className="rounded-lg max-w-full max-h-60 bg-black" src={src} />
      ) : is('image') ? (
        // eslint-disable-next-line @next/next/no-img-element -- private media streamed through our API
        <img src={src} alt="Attachment" className="rounded-lg max-w-full max-h-60 object-cover cursor-pointer hover:opacity-95" onClick={() => window.open(src, '_blank')} />
      ) : is('audio') ? (
        <audio controls className="w-full max-w-xs mt-1" src={src} />
      ) : (
        <a href={src} download target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-2.5 bg-white text-xs font-semibold rounded-md border border-[#e8ecf2] text-[#1e3a5f] hover:bg-[#f3f5f8] transition-colors">
          📎 Download Attachment
        </a>
      )}
    </div>
  )
}

function Bubble({ side, name, text, time, media }: { side: 'customer' | 'bot'; name: string; text: string; time: string; media?: IncomingMedia | null }) {
  const bot = side === 'bot'
  return (
    <div data-side={side} className={`flex flex-col max-w-[85%] mt-1 ${bot ? 'items-end self-end' : 'items-start self-start'}`}>
      <div className={`max-w-full text-[#111b21] px-3 pt-2 pb-1.5 rounded-lg shadow-sm relative text-sm border ${bot ? 'bg-[#d9fdd3] rounded-tr-none border-[#c3e8bd]' : 'bg-white rounded-tl-none border-[#e8ecf2]'}`}>
        <span className={`font-bold text-[11px] leading-tight block mb-0.5 ${bot ? 'text-[#025c4c]' : 'text-[#1e3a5f]'}`}>{name}</span>
        <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-snug">{text}</div>
        {media && <Attachment media={media} />}
        <div className="text-[10px] text-[#667781] text-right mt-1 -mb-0.5 ml-4 float-right">{time}</div>
      </div>
    </div>
  )
}

function Chip({ text, time }: { text: string; time: string }) {
  return (
    <div className="flex justify-center my-2">
      <div className="max-w-full text-center [overflow-wrap:anywhere] bg-[#f3f5f8] text-[#5a6a82] px-3 py-1.5 rounded-2xl text-[11px] font-medium shadow-sm border border-[#e8ecf2]">
        {text} • {time}
      </div>
    </div>
  )
}

/** One lead's WhatsApp history, seen from the business side: customer on the left, bot on the right. */
export default function WhatsAppChatTimeline({ activities, customerName }: { activities: ChatActivity[]; customerName?: string | null }) {
  return (
    <>
      {activities.map((activity, idx) => {
        const type = activity.activity_type.toLowerCase()
        const time = formatTime(activity.created_at)

        if (type.includes('incoming whatsapp') || type === 'whatsapp notice') {
          const { kind, text, media } = readIncoming(activity.details)
          return kind === 'notice'
            ? <Chip key={idx} text={text} time={time} />
            : <Bubble key={idx} side="customer" name={customerName || 'User'} text={text} time={time} media={media} />
        }
        if (type.includes('outgoing whatsapp')) {
          return <Bubble key={idx} side="bot" name="Bhuwanta Bot" text={activity.details} time={time} />
        }

        // System Chip
        let chipText = activity.activity_type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
        if (type === 'bot started') chipText = 'Bot Started Conversation'
        else if (activity.details && !activity.details.includes('Provider timestamp')) chipText = `${chipText}: ${activity.details}`
        return <Chip key={idx} text={chipText} time={time} />
      })}
    </>
  )
}
