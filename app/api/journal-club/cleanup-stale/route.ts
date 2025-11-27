import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

/**
 * Cleanup Stale Orders API
 *
 * This endpoint cleans up:
 * 1. Orders stuck in 'processing' for > 30 minutes (mark as error)
 * 2. Orders in 'pending' payment for > 24 hours (delete)
 * 3. Orders in 'error' state for > 7 days (delete)
 *
 * Trigger this via cron job or manually:
 * curl -X POST https://smartdnbprep.onrender.com/api/journal-club/cleanup-stale \
 *   -H "Authorization: Bearer YOUR_CLEANUP_SECRET"
 */

// Service role client for bypassing RLS
const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(request: NextRequest) {
  try {
    // Verify cleanup secret (prevent unauthorized access)
    const authHeader = request.headers.get('Authorization');
    const cleanupSecret = process.env.CLEANUP_SECRET || process.env.INTERNAL_API_SECRET;

    if (!authHeader || authHeader !== `Bearer ${cleanupSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const now = new Date();
    const results = {
      stuckProcessing: 0,
      stalePending: 0,
      oldErrors: 0,
    };

    // 1. Find orders stuck in 'processing' for > 30 minutes
    const thirtyMinutesAgo = new Date(now.getTime() - 30 * 60 * 1000).toISOString();
    const { data: stuckOrders, error: stuckError } = await supabaseAdmin
      .from('jc_presentations')
      .select('id, user_id, paper_title, created_at')
      .eq('status', 'processing')
      .lt('created_at', thirtyMinutesAgo);

    if (!stuckError && stuckOrders && stuckOrders.length > 0) {
      // Mark as error
      const { error: updateError } = await supabaseAdmin
        .from('jc_presentations')
        .update({
          status: 'error',
          error_message: 'Generation timed out. Please contact support for assistance.',
        })
        .in('id', stuckOrders.map(o => o.id));

      if (!updateError) {
        results.stuckProcessing = stuckOrders.length;
        console.log(`[Cleanup] Marked ${stuckOrders.length} stuck orders as error`);
      }
    }

    // 2. Delete orders in 'pending' payment for > 24 hours
    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const { data: pendingOrders, error: pendingError } = await supabaseAdmin
      .from('jc_presentations')
      .select('id')
      .eq('payment_status', 'pending')
      .eq('status', 'pending')
      .lt('created_at', twentyFourHoursAgo);

    if (!pendingError && pendingOrders && pendingOrders.length > 0) {
      const { error: deleteError } = await supabaseAdmin
        .from('jc_presentations')
        .delete()
        .in('id', pendingOrders.map(o => o.id));

      if (!deleteError) {
        results.stalePending = pendingOrders.length;
        console.log(`[Cleanup] Deleted ${pendingOrders.length} stale pending orders`);
      }
    }

    // 3. Delete orders in 'error' state for > 7 days
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: errorOrders, error: errorFetchError } = await supabaseAdmin
      .from('jc_presentations')
      .select('id')
      .eq('status', 'error')
      .lt('created_at', sevenDaysAgo);

    if (!errorFetchError && errorOrders && errorOrders.length > 0) {
      const { error: deleteError } = await supabaseAdmin
        .from('jc_presentations')
        .delete()
        .in('id', errorOrders.map(o => o.id));

      if (!deleteError) {
        results.oldErrors = errorOrders.length;
        console.log(`[Cleanup] Deleted ${errorOrders.length} old error orders`);
      }
    }

    console.log(`[Cleanup] Complete: ${JSON.stringify(results)}`);

    return NextResponse.json({
      success: true,
      cleaned: results,
      timestamp: now.toISOString(),
    });

  } catch (error) {
    console.error('[Cleanup] Error:', error);
    return NextResponse.json({
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }, { status: 500 });
  }
}

// Also allow GET for simple health checks
export async function GET() {
  return NextResponse.json({
    endpoint: '/api/journal-club/cleanup-stale',
    description: 'Cleans up stale and abandoned orders',
    usage: 'POST with Authorization: Bearer YOUR_CLEANUP_SECRET',
  });
}
