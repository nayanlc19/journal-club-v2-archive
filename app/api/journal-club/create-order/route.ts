import { NextRequest, NextResponse } from 'next/server';
import { getUser } from '@/lib/supabase/server';
import { createClient } from '@supabase/supabase-js';
import { selectGateway } from '@/lib/payment/gateway-selector';
import { calculatePrice } from '@/lib/journal-club/pricing';
import { randomUUID } from 'crypto';

export async function POST(req: NextRequest) {
  try {
    // Check authentication
    const user = await getUser();

    console.log('[Create Order] User:', { id: user?.id, email: user?.email });

    if (!user?.id || !user?.email) {
      console.error('[Create Order] Unauthorized - no user');
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const { 
      mode, 
      slideCount, 
      doi,
      paperTitle,
      paperAuthors,
      paperYear,
      pdfUrl,
      gateway: preferredGateway 
    } = await req.json();

    if (!mode || !slideCount) {
      return NextResponse.json(
        { error: 'Mode and slide count are required' },
        { status: 400 }
      );
    }

    // Validate mode
    if (mode !== 'critical_appraisal' && mode !== 'narrative_review') {
      return NextResponse.json(
        { error: 'Invalid mode' },
        { status: 400 }
      );
    }

    // Calculate price based on slide count
    const priceInr = calculatePrice(slideCount);

    // Check if owner (bypass payment)
    const isOwner = user.email === 'nayanlc19@gmail.com' || user.email === 'claude-test@anthropic.com';

    // Generate unique UUID for presentation
    const presentationId = randomUUID();

    // Create presentation record in database (use service role for server-side operations)
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );

    const { data: presentation, error: dbError } = await supabase
      .from('jc_presentations')
      .insert({
        id: presentationId,
        user_id: user.id,
        mode,
        slide_count: slideCount,
        doi: doi || null,
        paper_title: paperTitle || null,
        paper_authors: paperAuthors || null,
        paper_year: paperYear || null,
        payment_status: isOwner ? 'paid' : 'pending', // Owner: auto-complete payment
        payment_gateway: isOwner ? 'owner_bypass' : null,
        status: 'pending',
        progress: 0,
        expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(), // 7 days
      })
      .select()
      .single();

    if (dbError || !presentation) {
      console.error('[Create Order] Database error:', {
        error: dbError,
        message: dbError?.message,
        details: dbError?.details,
        hint: dbError?.hint,
        code: dbError?.code,
      });
      return NextResponse.json(
        { error: `Failed to create presentation record: ${dbError?.message || 'Unknown error'}` },
        { status: 500 }
      );
    }

    // Get app URL from request headers (most reliable)
    const host = req.headers.get('host');
    const protocol = req.headers.get('x-forwarded-proto') || 'https';
    const appUrl = `${protocol}://${host}`;

    // Owner bypass: Skip payment, return directly to payment return page
    if (isOwner) {
      return NextResponse.json({
        presentationId: presentation.id,
        orderId: presentation.id,
        gatewayOrderId: 'owner_bypass',
        approvalUrl: `${appUrl}/journal-club/payment/return?orderId=${presentation.id}`,
        gateway: 'owner_bypass',
        amount: 0, // Free for owner
      });
    }

    // Select payment gateway (only for regular users)
    const gateway = selectGateway(preferredGateway);

    // Create payment order with gateway (regular users)
    // Generate string order ID for payment gateway
    const gatewayOrderId = `JC_${Date.now()}_${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    
    const paymentOrder = await gateway.createOrder({
      orderId: gatewayOrderId,
      amount: priceInr,
      currency: 'INR',
      userId: user.id,
      userEmail: user.email,
      planId: 'journal-club',
      planName: `Journal Club - ${mode === 'critical_appraisal' ? 'Critical Appraisal' : 'Narrative Review'} (${slideCount} slides)`,
      returnUrl: `${appUrl}/journal-club/payment/return?orderId=${presentation.id}`,
      cancelUrl: `${appUrl}/journal-club?cancelled=true`,
    });

    // Update presentation with gateway order ID
    await supabase
      .from('jc_presentations')
      .update({ 
        payment_gateway: gateway.getName(),
        payment_gateway_order_id: paymentOrder.gatewayOrderId 
      })
      .eq('id', presentation.id);

    return NextResponse.json({
      presentationId: presentation.id,
      orderId: presentation.id,
      gatewayOrderId: paymentOrder.gatewayOrderId,
      approvalUrl: paymentOrder.approvalUrl,
      gateway: gateway.getName(),
      amount: priceInr,
    });
  } catch (error: any) {
    console.error('Journal club order creation error:', error);
    console.error('Error stack:', error.stack);
    return NextResponse.json(
      { 
        error: error.message || 'Failed to create order',
        details: process.env.NODE_ENV === 'development' ? error.stack : undefined 
      },
      { status: 500 }
    );
  }
}
