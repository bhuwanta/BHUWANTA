import { notFound } from 'next/navigation'

// Any URL no other route matches lands here, so its 404 renders inside the public layout and stylesheet.
export default function CatchAll() {
  notFound()
}
