import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma, isDatabaseConfigured } from '@/lib/db';

export const runtime = 'nodejs';

/**
 * Strict telemetry event contract.
 * Uses .strict() so any free-text or product-text fields (productName, maker,
 * registrationNumber, notes, etc.) are rejected at the API boundary.
 */
const EventRequestSchema = z
  .object({
    eventType: z.enum([
      'scan_started',
      'scan_completed',
      'field_confirmed',
      'field_edited',
      'audio_played',
      'share_created',
      'report_started',
      'report_action',
      'dispute_submitted',
      'typed_number',
      'official_check_opened',
      'official_result_entered',
      'retry',
      'error',
    ]),
    category: z
      .enum([
        'medicine',
        'device',
        'herbal',
        'food',
        'beverage',
        'water',
        'cosmetic',
        'toothpaste',
        'household',
        'other',
      ])
      .optional(),
    verdict: z
      .enum(['alert', 'number_problem', 'could_not_confirm', 'registered_matches'])
      .optional(),
    language: z.enum(['en', 'pcm']).default('en'),
  })
  .strict();

function buildPseudonymousSessionHash(req: NextRequest): string {
  const dayBucket = new Date().toISOString().slice(0, 10);
  const ipHint =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip')?.trim() ||
    'web-client';
  const secret = process.env.PSEUDONYMOUS_HASH_SECRET || 'truelabel-ephemeral-telemetry-salt';
  return crypto
    .createHmac('sha256', secret)
    .update(`${dayBucket}:${ipHint}`)
    .digest('hex')
    .slice(0, 32);
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, 'utf8') > 2048) {
      return NextResponse.json(
        { code: 'PAYLOAD_TOO_LARGE', message: 'Telemetry payload exceeds size limit.' },
        { status: 413 }
      );
    }

    const parsedJson = JSON.parse(rawBody);
    const validated = EventRequestSchema.safeParse(parsedJson);
    if (!validated.success) {
      return NextResponse.json(
        {
          code: 'INVALID_EVENT_PAYLOAD',
          message: 'Invalid event payload. Free text and product text are prohibited.',
        },
        { status: 400 }
      );
    }

    const { eventType, category, verdict, language } = validated.data;
    const pseudonymousId = buildPseudonymousSessionHash(req);

    if (isDatabaseConfigured()) {
      try {
        await prisma.event.create({
          data: {
            type: eventType,
            channel: 'web',
            category: category ?? null,
            verdict: verdict ?? null,
            language,
            pseudonymousId,
          },
        });
      } catch (dbErr: unknown) {
        console.warn('[POST /api/events] Non-fatal DB write skipped:', (dbErr as Error)?.message);
      }
    }

    return NextResponse.json({ recorded: true, eventType });
  } catch {
    return NextResponse.json(
      { code: 'INVALID_JSON', message: 'Malformed JSON body.' },
      { status: 400 }
    );
  }
}
