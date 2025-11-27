import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function GET(req: NextRequest) {
  try {
    // Check authentication FIRST before validating input
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Get presentation ID from query params
    const searchParams = req.nextUrl.searchParams;
    const presentationId = searchParams.get('id') || searchParams.get('presentationId');

    if (!presentationId) {
      return NextResponse.json(
        { error: 'Presentation ID is required' },
        { status: 400 }
      );
    }

    // Fetch presentation with progress
    const { data: presentation, error: dbError } = await supabase
      .from('jc_presentations')
      .select('id, status, progress, payment_status, created_at, processing_time')
      .eq('id', presentationId)
      .eq('user_id', user.id) // Security: ensure user owns this presentation
      .single();

    if (dbError || !presentation) {
      return NextResponse.json(
        { error: 'Presentation not found or access denied' },
        { status: 404 }
      );
    }

    // Calculate estimated time remaining
    let estimatedTimeRemaining: number | null = null;
    if (presentation.status === 'processing' && presentation.progress > 0) {
      const elapsedTime = Date.now() - new Date(presentation.created_at).getTime();
      const elapsedSeconds = elapsedTime / 1000;
      const progressPercent = presentation.progress / 100;
      const estimatedTotalTime = elapsedSeconds / progressPercent;
      estimatedTimeRemaining = Math.max(0, Math.round(estimatedTotalTime - elapsedSeconds));
    }

    // Return progress information
    return NextResponse.json({
      id: presentation.id,
      status: presentation.status,
      progress: presentation.progress,
      paymentStatus: presentation.payment_status,
      estimatedTimeRemaining,
      processingTime: presentation.processing_time,
    });
  } catch (error) {
    console.error('Error fetching progress:', error);
    return NextResponse.json(
      { error: 'Failed to fetch progress' },
      { status: 500 }
    );
  }
}
