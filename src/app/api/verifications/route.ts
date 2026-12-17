import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma, isDatabaseConfigured } from '@/lib/db';
import { Prisma } from '@prisma/client';
import { VerificationOrchestrator } from '@/domain/providers/verification-orchestrator';
import { OfficialCheckInputSchema } from '@/domain/official-check';

export const runtime = 'nodejs';

const ConfirmedInputsSchema = z.object({
  registrationNumber: z.string().max(64).default(''),
  isNumberConfirmedByUser: z.boolean().default(false),
  brand: z.string().max(200).default(''),
  productName: z.string().max(240).default(''),
  manufacturer: z.string().max(240).optional(),
  applicant: z.string().max(240).optional(),
  activeIngredients: z.string().max(400).optional(),
  dosageForm: z.string().max(120).optional(),
  countryOfManufacture: z.string().max(120).optional(),
  isIdentityConfirmedByUser: z.boolean().default(false),
  category: z.enum([
    'medicine', 'food', 'beverage', 'water', 'cosmetic', 'toothpaste', 'device', 'herbal', 'household', 'other',
  ]).default('other'),
  medicineStrength: z.string().max(120).optional(),
  isStrengthConfirmedByUser: z.boolean().optional(),
  batchNumber: z.string().max(120).optional(),
  manufactureDate: z.string().max(64).optional(),
  expiryDate: z.string().max(64).optional(),
  expiryFormatPreference: z.enum(['DDMMYY', 'YYMMDD', 'DDMMYYYY', 'YYYYMMDD']).optional(),
  serialNumber: z.string().max(128).optional(),
  barcodeData: z.string().max(512).optional(),
  isManuallyEntered: z.boolean().optional(),
  isNameSearch: z.boolean().default(false),
  officialCheck: OfficialCheckInputSchema.optional(),
}).strict();

const SaveSchema = z.object({ confirmedInputs: ConfirmedInputsSchema }).strict();

export async function POST(req: NextRequest) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json({ success: false, error: 'Database is not configured. Saved results require a configured database.' }, { status: 503 });
    }
    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, 'utf8') > 64 * 1024) {
      return NextResponse.json({ success: false, error: 'Save payload exceeds the allowed size.' }, { status: 413 });
    }
    const body = JSON.parse(rawBody);
    const parsed = SaveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid save payload.' }, { status: 400 });
    }
    const input = parsed.data.confirmedInputs;
    const result = await new VerificationOrchestrator().verify(input, {
      allowAutomatedScan: true,
      preferConsumerVerdicts: true,
    });
    const confirmedInputs = JSON.parse(JSON.stringify(input)) as Prisma.InputJsonValue;
    const resultPayload = JSON.parse(JSON.stringify(result)) as Prisma.InputJsonValue;
    const row = await prisma.savedVerification.create({
      data: {
        registrationNumber: input.registrationNumber || null,
        brand: input.brand || null,
        productName: input.productName || null,
        category: input.category,
        verdict: result.verdict,
        reasonCode: result.reasonCode,
        summary: result.summary || result.explanation || 'Verification result',
        confirmedInputs,
        resultPayload,
        sourceCheckedAt: result.evidence.checkedAt ? new Date(result.evidence.checkedAt) : null,
      },
      select: { id: true, createdAt: true },
    });
    return NextResponse.json({ success: true, id: row.id, createdAt: row.createdAt.toISOString() });
  } catch (e) {
    if (e instanceof SyntaxError) {
      return NextResponse.json({ success: false, error: 'Malformed JSON payload.' }, { status: 400 });
    }
    console.error('[POST /api/verifications] save failed', e);
    return NextResponse.json({ success: false, error: 'Could not save verification result.' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    if (!isDatabaseConfigured()) {
      return NextResponse.json({ success: false, error: 'Database is not configured.' }, { status: 503 });
    }
    const ids = req.nextUrl.searchParams.get('ids');
    if (ids) {
      const list = ids.split(',').map(s => s.trim()).filter(Boolean).slice(0, 50);
      if (list.length === 0) return NextResponse.json({ success: true, items: [] });
      const rows = await prisma.savedVerification.findMany({
        where: { id: { in: list } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, createdAt: true, registrationNumber: true, brand: true, productName: true, category: true, verdict: true, reasonCode: true, summary: true },
      });
      return NextResponse.json({ success: true, items: rows });
    }
    const id = req.nextUrl.searchParams.get('id');
    if (!id) return NextResponse.json({ success: false, error: 'id or ids required' }, { status: 400 });
    const row = await prisma.savedVerification.findUnique({ where: { id } });
    if (!row) return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
    return NextResponse.json({ success: true, item: row });
  } catch (e) {
    console.error('[GET /api/verifications] failed', e);
    return NextResponse.json({ success: false, error: 'Could not load saved verification.' }, { status: 500 });
  }
}
