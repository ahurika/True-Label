import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { evaluateVerdict } from '../verdict-engine';
import { ConfirmedPackInput, MatchedAlertEvidence } from '../types';
import { POST as handlePostShare } from '@/app/api/shares/route';
import { GET as handleGetShare } from '@/app/api/shares/[token]/route';

const BASE_PACK: ConfirmedPackInput = {
  registrationNumber: 'A1-7128',
  isNumberConfirmedByUser: true,
  brand: 'McVities',
  productName: 'Digestive the original',
  manufacturer: 'Pladis',
  isIdentityConfirmedByUser: true,
  category: 'food',
  batchNumber: 'MC5:036',
  expiryDate: '131026',
};

const REF_NOW = new Date(Date.UTC(2026, 11, 15, 11, 25, 0)); // 15 Dec 2026

describe('Deterministic OfficialCheckInput Verdict Rules (Step 5e)', () => {
  it('Rule: found + matching name and maker + active -> registered_matches with user_entered_official label', () => {
    const result = evaluateVerdict(
      {
        ...BASE_PACK,
        officialCheck: {
          outcome: 'found',
          registerSearched: 'napams',
          productName: 'McVities Digestive the original',
          maker: 'Pladis',
          status: 'active',
          enteredAt: '2026-12-15T11:30:00Z',
        },
      },
      null,
      null,
      { referenceNow: REF_NOW, preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(result.verdict).toBe('registration_verified');
    expect(result.mandatoryCaveat).toBe(true);
    expect(result.evidenceTier).toBe('user_entered_official');
    expect(result.evidenceLabel).toBe('Based on the NAFDAC result you entered on 15 Dec 2026');
    expect(result.enteredAt).toBe('2026-12-15T11:30:00Z');
  });

  it('Rule: found + different product name or maker -> number_problem', () => {
    const wrongMaker = evaluateVerdict(
      {
        ...BASE_PACK,
        officialCheck: {
          outcome: 'found',
          registerSearched: 'napams',
          productName: 'McVities Digestive',
          maker: 'Totally Different Biscuits Ltd',
          status: 'active',
          enteredAt: '2026-12-15T11:30:00Z',
        },
      },
      null,
      null,
      { referenceNow: REF_NOW, preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(wrongMaker.verdict).toBe('suspicious_discrepancy');
    expect(wrongMaker.explanation).toContain(
      "NAFDAC's record for this number describes a different product or maker"
    );

    const wrongName = evaluateVerdict(
      {
        ...BASE_PACK,
        officialCheck: {
          outcome: 'found',
          registerSearched: 'napams',
          productName: 'Tomato Paste Sachet',
          maker: 'Pladis',
          status: 'active',
          enteredAt: '2026-12-15T11:30:00Z',
        },
      },
      null,
      null,
      { referenceNow: REF_NOW, preferConsumerVerdicts: false, allowAutomatedScan: true }
    );

    expect(wrongName.verdict).toBe('registration_discrepancy');
  });

  it('Rule: found + expired status or expired NAFDAC date -> number_problem with date', () => {
    const byDate = evaluateVerdict(
      {
        ...BASE_PACK,
        officialCheck: {
          outcome: 'found',
          registerSearched: 'napams',
          productName: 'McVities Digestive the original',
          maker: 'Pladis',
          status: 'active',
          expiresOn: '13/10/2026',
          enteredAt: '2026-12-15T11:30:00Z',
        },
      },
      null,
      null,
      { referenceNow: REF_NOW, preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(byDate.verdict).toBe('suspicious_discrepancy');
    expect(byDate.explanation).toContain('13 Oct 2026');
    expect(byDate.explanation).toContain('expired');

    const byStatus = evaluateVerdict(
      {
        ...BASE_PACK,
        officialCheck: {
          outcome: 'found',
          registerSearched: 'napams',
          productName: 'McVities Digestive the original',
          maker: 'Pladis',
          status: 'inactive',
          enteredAt: '2026-12-15T11:30:00Z',
        },
      },
      null,
      null,
      { referenceNow: REF_NOW, preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(byStatus.verdict).toBe('suspicious_discrepancy');
    expect(byStatus.explanation).toContain('inactive');
  });

  it('Rule: not_found + exactNumberConfirmed + confirmed category -> number_problem worded as user report', () => {
    const result = evaluateVerdict(
      {
        ...BASE_PACK,
        officialCheck: {
          outcome: 'not_found',
          registerSearched: 'napams',
          exactNumberConfirmed: true,
          enteredAt: '2026-12-15T11:30:00Z',
        },
      },
      null,
      null,
      { referenceNow: REF_NOW, preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(result.verdict).toBe('suspicious_discrepancy');
    expect(result.explanation).toContain(
      "You reported that NAFDAC's register showed no record for this number"
    );
    expect(result.evidenceLabel).toBe('Based on the NAFDAC result you entered on 15 Dec 2026');
  });

  it('Guardrail: not_found on unconfirmed category (cosmetic/household) stays could_not_confirm', () => {
    const cosmetic = evaluateVerdict(
      {
        ...BASE_PACK,
        category: 'cosmetic',
        officialCheck: {
          outcome: 'not_found',
          registerSearched: 'napams',
          exactNumberConfirmed: true,
          enteredAt: '2026-12-15T11:30:00Z',
        },
      },
      null,
      null,
      { referenceNow: REF_NOW, preferConsumerVerdicts: true, allowAutomatedScan: true }
    );
    expect(cosmetic.verdict).toBe('could_not_verify');
  });

  it('Guardrail: register mismatch (Greenbook for food) or unclear -> could_not_confirm', () => {
    const wrongRegister = evaluateVerdict(
      {
        ...BASE_PACK,
        category: 'food',
        officialCheck: {
          outcome: 'not_found',
          registerSearched: 'greenbook',
          exactNumberConfirmed: true,
          enteredAt: '2026-12-15T11:30:00Z',
        },
      },
      null,
      null,
      { referenceNow: REF_NOW, preferConsumerVerdicts: true, allowAutomatedScan: true }
    );
    expect(wrongRegister.verdict).toBe('could_not_verify');

    const unclear = evaluateVerdict(
      {
        ...BASE_PACK,
        officialCheck: {
          outcome: 'unclear',
          registerSearched: 'napams',
          enteredAt: '2026-12-15T11:30:00Z',
        },
      },
      null,
      null,
      { referenceNow: REF_NOW, preferConsumerVerdicts: true, allowAutomatedScan: true }
    );
    expect(unclear.verdict).toBe('could_not_verify');
  });

  it('Precedence: matching NAFDAC safety alert always beats user-entered found match', () => {
    const alertEvidence: MatchedAlertEvidence = {
      alertId: 'alert-001',
      alertNumber: 'NAFDAC-2026-01',
      title: 'Recall of Batch MC5:036',
      matchedField: 'batch_number',
      matchedValue: 'MC5:036',
      ruleUsed: 'exact_batch',
      sourceUrl: 'https://nafdac.gov.ng/recall',
      officialSourceUrl: 'https://nafdac.gov.ng/recall',
      retrievedAt: '2026-12-10T00:00:00Z',
      lastReviewDate: '2026-12-10T00:00:00Z',
      verifiedAt: '2026-12-10T00:00:00Z',
      verifiedBy: 'reviewer',
      evidenceClassification: 'independently_verified_official',
      isVerifiedOfficial: true,
      isProductionEligible: true,
    };

    const result = evaluateVerdict(
      {
        ...BASE_PACK,
        officialCheck: {
          outcome: 'found',
          registerSearched: 'napams',
          productName: 'McVities Digestive the original',
          maker: 'Pladis',
          status: 'active',
          enteredAt: '2026-12-15T11:30:00Z',
        },
      },
      alertEvidence,
      null,
      { referenceNow: REF_NOW, preferConsumerVerdicts: true, allowAutomatedScan: true }
    );

    expect(result.verdict).toBe('safety_alert');
  });

  it('Share API recomputes verdict deterministically on server and attaches evidenceLabel', async () => {
    const shareReq = new NextRequest('http://localhost:3000/api/shares', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        confirmedPack: {
          ...BASE_PACK,
          officialCheck: {
            outcome: 'found',
            registerSearched: 'napams',
            productName: 'McVities Digestive the original',
            maker: 'Pladis',
            status: 'active',
            enteredAt: '2026-12-15T11:30:00Z',
          },
        },
        // Attempted client tampering must be ignored by server
        verdictResult: {
          verdict: 'authentication_confirmed',
          displayLabel: 'Forged',
        },
      }),
    });

    const createRes = await handlePostShare(shareReq);
    expect(createRes.status).toBe(200);
    const created = await createRes.json();

    const getReq = new NextRequest(`http://localhost:3000/api/shares/${created.token}`);
    const getRes = await handleGetShare(getReq, {
      params: Promise.resolve({ token: created.token }),
    });
    expect(getRes.status).toBe(200);
    const loaded = await getRes.json();

    expect(loaded.data.verdictResult.verdict).toBe('registration_verified');
    expect(loaded.data.verdictResult.evidenceTier).toBe('user_entered_official');
    expect(loaded.data.verdictResult.evidenceLabel).toBe(
      'Based on the NAFDAC result you entered on 15 Dec 2026'
    );
    expect(loaded.data.verdictResult.enteredAt).toBe('2026-12-15T11:30:00Z');
  });
});
