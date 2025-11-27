import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const presentationId = request.nextUrl.searchParams.get('presentationId');

    if (!presentationId) {
      return NextResponse.json({ error: 'Missing presentationId' }, { status: 400 });
    }

    // Get presentation status
    const { data: presentation, error: dbError } = await supabase
      .from('jc_presentations')
      .select('id, payment_status, status')
      .eq('id', presentationId)
      .eq('user_id', user.id)
      .single();

    if (dbError || !presentation) {
      return NextResponse.json({ error: 'Presentation not found' }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      paymentStatus: presentation.payment_status,
      status: presentation.status,
    });

  } catch (error) {
    console.error('Check access error:', error);
    return NextResponse.json(
      { error: 'Failed to check access' },
      { status: 500 }
    );
  }
}
