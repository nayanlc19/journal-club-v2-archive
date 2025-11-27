import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import Razorpay from 'razorpay';

// Service role client for bypassing RLS on inserts
const supabaseAdmin = createServiceClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const razorpay = new Razorpay({
  key_id: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID!,
  key_secret: process.env.RAZORPAY_KEY_SECRET!,
});

// Detect if Razorpay is in test mode
const isRazorpayTestMode = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID?.startsWith('rzp_test_');

// Log mode at startup (only once)
if (typeof global !== 'undefined') {
  const globalAny = global as { _razorpayModeLogged?: boolean };
  if (!globalAny._razorpayModeLogged) {
    console.log(`[Razorpay] Running in ${isRazorpayTestMode ? 'TEST' : 'LIVE'} mode`);
    globalAny._razorpayModeLogged = true;
  }
}

export async function POST(request: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: 'Unauthorized. Please log in to continue.' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const {
      mode,
      doi,
      paperTitle,
      paperAuthors,
      paperYear,
    } = body;

    // Validate mode - accept both critical_appraisal and recent_advances
    const validModes = ['critical_appraisal', 'recent_advances'];
    if (!mode || !validModes.includes(mode)) {
      return NextResponse.json(
        { error: 'Invalid mode. Must be critical_appraisal or recent_advances.' },
        { status: 400 }
      );
    }

    // Create presentation record in database
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 3); // 3 days expiry

    // Map mode for DB constraint: recent_advances -> narrative_review
    // DB constraint: mode IN ('critical_appraisal', 'narrative_review')
    const dbMode = mode === 'recent_advances' ? 'narrative_review' : mode;

    // Use admin client to bypass RLS for insert
    const { data: presentation, error: dbError } = await supabaseAdmin
      .from('jc_presentations')
      .insert({
        user_id: user.id,
        mode: dbMode,
        doi,
        paper_title: paperTitle || 'Processing...',
        paper_authors: paperAuthors || null,
        paper_year: paperYear || null,
        slide_count: 25, // Default
        payment_status: 'pending',
        status: 'pending',
        progress: 0,
        expires_at: expiresAt.toISOString(),
      })
      .select()
      .single();

    if (dbError) {
      console.error('Database error:', dbError);
      return NextResponse.json(
        { error: 'Failed to create presentation record' },
        { status: 500 }
      );
    }

    // Create Razorpay order
    const amount = 299 * 100; // 299 INR in paise
    const currency = 'INR';

    const razorpayOrder = await razorpay.orders.create({
      amount,
      currency,
      receipt: `jc_${presentation.id}`,
      notes: {
        presentation_id: presentation.id,
        user_id: user.id,
        user_email: user.email || '',
        mode,
        doi: doi || '',
      },
    });

    // Update presentation with Razorpay order ID
    await supabaseAdmin
      .from('jc_presentations')
      .update({ razorpay_order_id: razorpayOrder.id })
      .eq('id', presentation.id);

    console.log(`[Order Created] Presentation: ${presentation.id}, Razorpay Order: ${razorpayOrder.id}`);

    // Return payment details
    return NextResponse.json({
      success: true,
      presentationId: presentation.id,
      orderId: razorpayOrder.id,
      amount,
      currency,
      keyId: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
      isTestMode: isRazorpayTestMode, // Let frontend know if in test mode
      // Frontend will use Razorpay Checkout to handle payment
    });

  } catch (error) {
    console.error('Create order error:', error);
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : 'Failed to create order',
      },
      { status: 500 }
    );
  }
}
