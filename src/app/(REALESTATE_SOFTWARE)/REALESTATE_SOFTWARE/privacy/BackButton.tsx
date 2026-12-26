'use client';

import { ArrowLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';

export function BackButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => router.back()}
      className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#0f1d33]"
    >
      <ArrowLeft className="h-4 w-4" /> Back
    </button>
  );
}
