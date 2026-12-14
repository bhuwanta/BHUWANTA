import '@/app/globals.css'
import '@/app/public-theme.css'

// Sign-in pages use the full stylesheet, as before the public/CRM stylesheet split.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children
}
