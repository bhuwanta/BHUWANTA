'use client'

import { useCallback, useState } from 'react'
import { Download } from 'lucide-react'
import { CALLER_APP } from '@/lib/calls/app-download'
import CallModal from './CallModal'

const STEPS: { title: string; text: React.ReactNode }[] = [
  { title: 'Open the file', text: <>On the phone, tap the finished download, or open <b>Files → Downloads</b> and tap the <b>Bhuwanta Caller</b> file.</> },
  { title: 'Allow the install', text: <>If the phone asks, tap <b>Settings</b>, switch on <b>Allow from this source</b> and go back.</> },
  { title: 'Tap Install', text: <>If Google Play Protect shows a message, tap <b>More details</b>, then <b>Install anyway</b>. It asks because this is our own app and not from the Play Store.</> },
  { title: 'Open Bhuwanta Caller', text: <>Follow the steps on its screen. Tap the <b>ⓘ</b> button on any step for help with your phone.</> },
  { title: 'Pair the phone', text: <>In the CRM on the laptop, click <b>Pair phone</b> and then <b>Show QR code</b>. In the app, tap <b>Scan QR code</b>.</> },
  { title: 'Turn on auto-record', text: <>Do this in the phone’s own calling app, for all calls. Without it, calls work but are not recorded.</> },
]

/** Downloads the Android calling app and shows how to install it. */
export default function DownloadApp() {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <a href={CALLER_APP.url} download={CALLER_APP.fileName} onClick={() => setOpen(true)}
        className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[#e8ecf2] bg-white px-4 py-2 text-sm font-semibold text-[#0f1d33] transition-colors hover:bg-[#f3f5f8] sm:w-auto">
        <Download className="h-4 w-4" /> Download app
      </a>
      {open && (
        <CallModal icon={<Download className="h-5 w-5 shrink-0 text-[#1e3a5f]" />} title="Install Bhuwanta Caller" subtitle={`Version ${CALLER_APP.version} · for Android phones only, not iPhone`} onClose={close} wide>
          <div className="flex flex-col gap-4 text-sm text-[#334155]">
            <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 font-semibold text-emerald-800">
              The download has started. <a href={CALLER_APP.url} download={CALLER_APP.fileName} className="font-semibold underline">Download again</a>
            </p>
            <div className="hidden items-center gap-4 rounded-xl border border-[#e8ecf2] p-3 sm:flex">
              {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG */}
              <img src={CALLER_APP.qr} alt="QR code to download the app on a phone" width={112} height={112} className="shrink-0" />
              <p><b className="text-[#0f1d33]">On a laptop?</b> The app must be on the phone. Scan this code with the phone’s camera to download it there.</p>
            </div>
            <ol className="flex flex-col gap-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1e3a5f] text-xs font-bold text-white">{i + 1}</span>
                  <span><b className="block text-[#0f1d33]">{s.title}</b>{s.text}</span>
                </li>
              ))}
            </ol>
            <p className="rounded-xl bg-[#f3f5f8] p-3 text-xs"><b className="text-[#0f1d33]">Already have the app?</b> Install this over the old one and tap <b>Update</b>. The phone stays paired.</p>
          </div>
        </CallModal>
      )}
    </>
  )
}
