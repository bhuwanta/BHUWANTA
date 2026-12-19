'use client'
import '@/app/globals.css'
import '@/app/public-theme.css'

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="h-screen w-full bg-white">
      {children}
    </div>
  )
}
