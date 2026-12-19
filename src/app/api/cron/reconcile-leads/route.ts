import { NextResponse } from 'next/server';
import { checkCronAuth } from '@/lib/cron-auth';
import { createServiceClient } from '@/lib/supabase/server';
import { runLeadReconcile } from '@/lib/meta-reconcile';

/**
 * Automated Lead Reconciliation Cron Job (Fail-Safe for Webhooks)
 * Runs once per day on Vercel Hobby tier (or on-demand) to verify that no leads
 * were missed during webhook network timeouts or server restarts.
 */
export async function GET(request: Request) {
  try {
    // Fail closed; header-only secret; constant-time compare
    const cronAuth = checkCronAuth(request);
    if (!cronAuth.ok) return NextResponse.json({ error: cronAuth.error }, { status: cronAuth.status });

    const supabaseAdmin = createServiceClient();


    const r = await runLeadReconcile(supabaseAdmin, 3); // rolling 3-day window catches any recent webhook gaps
    if (r.projectsReconciled === 0) {
      return NextResponse.json({ status: 'completed', message: 'No active integrations found to reconcile.', projectsCount: 0 });
    }
    return NextResponse.json({
      status: 'success',
      timestamp: new Date().toISOString(),
      projectsReconciled: r.projectsReconciled,
      totalLeadsChecked: r.totalLeadsChecked,
      newLeadsRecovered: r.newLeadsRecovered,
      details: r.details
    });
  } catch (err: any) {
    console.error('[Reconciliation Cron Error]:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
