import { NextRequest, NextResponse } from 'next/server';
import { findRegistryRecord, findAlertMatch } from '@/lib/db/repository';
import { ProductCategory } from '@/domain/verdict/verdict-engine';
import { checkClientRateLimit } from '@/lib/server/verification-cache';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * GET /api/lookup?regNo=01-0812&category=food
 * Look up official registry record and relevant public alerts.
 */
export async function GET(req: NextRequest) {
  const forwardedIp =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip')?.trim();

  if (forwardedIp || process.env.NODE_ENV !== 'test') {
    const rl = await checkClientRateLimit(`lookup:${forwardedIp || 'anonymous'}`, 45);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many lookup requests. Please wait a minute and try again.' },
        { status: 429, headers: { 'Retry-After': '60' } }
      );
    }
  }

  const { searchParams } = new URL(req.url);
  const regNo = searchParams.get('regNo');
  const category = (searchParams.get('category') as ProductCategory) || undefined;
  const batchNumber = searchParams.get('batchNumber') || undefined;
  const productName = searchParams.get('productName') || undefined;

  if (!regNo || regNo.length > 64) {
    return NextResponse.json(
      { success: false, error: 'A valid regNo parameter is required' },
      { status: 400 }
    );
  }

  try {
    const [record, alert] = await Promise.all([
      findRegistryRecord(regNo, category),
      findAlertMatch(batchNumber, productName),
    ]);

    return NextResponse.json({
      success: true,
      found: Boolean(record),
      record,
      alert,
      checkedAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    console.error('[Lookup API] Failure:', (err as Error)?.name || 'UnknownError');
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to query registry',
      },
      { status: 500 }
    );
  }
}
