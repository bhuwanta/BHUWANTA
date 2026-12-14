import { NotFoundContent } from '@/components/ui/NotFoundContent'

// Fallback only: unknown URLs are caught by (public)/[...notFound] and shown with the site's header and footer.
// Importing public.css here would add it to every route, so the public stylesheet stays in the public section.
export default function NotFound() {
  return <NotFoundContent />
}
