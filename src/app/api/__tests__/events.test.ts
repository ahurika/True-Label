import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { POST as handlePostEvent } from '../events/route';

describe('POST /api/events strict telemetry guardrails (Step 5g)', () => {
  it('accepts official_check_opened and official_result_entered without product text', async () => {
    for (const eventType of ['official_check_opened', 'official_result_entered'] as const) {
      const req = new NextRequest('http://localhost:3000/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType,
          category: 'food',
          language: 'en',
        }),
      });
      const res = await handlePostEvent(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.recorded).toBe(true);
      expect(body.eventType).toBe(eventType);
    }
  });

  it('rejects any free text or product text fields (productName, maker, registrationNumber, notes)', async () => {
    const prohibitedPayloads = [
      { eventType: 'official_check_opened', productName: 'McVities Digestive' },
      { eventType: 'official_result_entered', maker: 'Pladis' },
      { eventType: 'official_result_entered', registrationNumber: 'A1-7128' },
      { eventType: 'official_result_entered', freeText: 'some user comment' },
    ];

    for (const payload of prohibitedPayloads) {
      const req = new NextRequest('http://localhost:3000/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const res = await handlePostEvent(req);
      expect(res.status).toBe(400);
    }
  });
});
