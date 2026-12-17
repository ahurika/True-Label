'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AppShell, Stack } from '@/components/layout';
import { Button, NumberPlate, SpecRow, Surface } from '@/components/ui';
import { OfficialCheckCard, VerdictSlip } from '@/components/verdict';
import { FlagIcon } from '@/components/icons';
import {
  getPackSession,
  PackSessionData,
  resetPackSession,
  setPackSession,
} from '@/lib/session/pack-store';
import { VerdictCode } from '@/domain/types';
import { DateFormatPreference, evaluateDateStatus } from '@/domain/date-validation';
import { OfficialCheckInput } from '@/domain/official-check';
import { getVerifiedOfficialSources } from '@/data/officialSources';
import type { AggregatedVerificationEvidence, VerifiedProductRecord } from '@/domain/providers/types';
import { addSavedHistoryId } from '@/lib/client/history';

function toSentenceCategory(category?: string): string {
  if (!category) return 'Other';
  const lower = category.trim().toLowerCase();
  if (!lower) return 'Other';
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

function getCleanVerdictHeading(verdictCode: VerdictCode, fallbackLabel?: string): string {
  switch (verdictCode) {
    case 'registry_match':
    case 'registration_verified':
      return 'Registered and matches';
    case 'alert_match':
    case 'safety_alert':
      return 'Matches a NAFDAC alert';
    case 'registration_discrepancy':
    case 'suspicious_discrepancy':
      return 'Number problem';
    case 'could_not_confirm':
    case 'could_not_verify':
      return 'Could not confirm';
    case 'authentication_confirmed':
      return 'Authentication confirmed';
    case 'service_unavailable':
      return 'Verification temporarily unavailable';
    default:
      return fallbackLabel || 'Could not confirm';
  }
}

function formatIsoDateShort(iso?: string): string {
  if (!iso) return 'today';
  const parsed = new Date(iso);
  if (isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export default function ResultPage() {
  const router = useRouter();
  const [pack, setPack] = useState<PackSessionData | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);
  const [selectedDateFormat, setSelectedDateFormat] = useState<DateFormatPreference>('DDMMYY');
  const [showOfficialEditorAgain, setShowOfficialEditorAgain] = useState(false);
  const [shareReceipt, setShareReceipt] = useState<{
    shareUrl: string;
    expiresAt: string;
    evidenceLabel?: string;
  } | null>(null);
  const [isSharing, setIsSharing] = useState(false);
  const [shareError, setShareError] = useState('');
  const [isSavingResult, setIsSavingResult] = useState(false);
  const [savedVerificationId, setSavedVerificationId] = useState('');
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    const session = getPackSession();
    if (session.hasActiveScan && session.verdictResult) {
      setPack(session);
      const recFmt = session.verdictResult.expiryEvaluation?.recommendedFormat;
      if (recFmt) {
        setSelectedDateFormat(recFmt);
      }
    } else {
      setPack(null);
    }
  }, []);

  const handleCheckAnother = () => {
    resetPackSession();
    router.push('/');
  };

  const handleEditDetails = () => {
    router.push('/review/enter');
  };

  const handleClose = () => {
    resetPackSession();
    router.push('/');
  };

  const logOfficialEvent = (eventType: 'official_check_opened' | 'official_result_entered') => {
    if (!pack) return;
    // Fire-and-forget telemetry event with zero free text and zero product text
    void fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventType,
        category: pack.category || 'other',
      }),
    }).catch(() => {
      // Non-blocking telemetry
    });
  };

  const runVerificationUpdate = async (updates: {
    officialCheck?: OfficialCheckInput;
    expiryFormatPreference?: DateFormatPreference;
  }) => {
    if (!pack) return;
    setIsUpdating(true);
    try {
      const nextOfficialCheck = updates.officialCheck ?? pack.officialCheck ?? undefined;
      const nextDateFormat = updates.expiryFormatPreference ?? pack.expiryFormatPreference;

      const response = await fetch('/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scanId: pack.scanId,
          registrationNumber: pack.registrationNumber,
          isNumberConfirmedByUser: Boolean(pack.registrationNumber),
          brand: pack.brand,
          productName: pack.productName,
          manufacturer: pack.manufacturer || undefined,
          applicant: pack.applicant || undefined,
          activeIngredients: pack.activeIngredients || undefined,
          dosageForm: pack.dosageForm || undefined,
          countryOfManufacture: pack.countryOfManufacture || undefined,
          isIdentityConfirmedByUser: Boolean(pack.productName || pack.brand),
          category: pack.category || 'other',
          medicineStrength: pack.medicineStrength || undefined,
          isStrengthConfirmedByUser: Boolean(pack.medicineStrength),
          batchNumber: pack.batchNumber || undefined,
          manufactureDate: pack.manufactureDate || undefined,
          expiryDate: pack.expiryDate || undefined,
          expiryFormatPreference: nextDateFormat,
          serialNumber: pack.serialNumber || undefined,
          barcodeData: pack.barcodeData || undefined,
          isManuallyEntered: pack.isManuallyEntered,
          isNameSearch: !pack.registrationNumber,
          allowAutomatedScan: true,
          preferConsumerVerdicts: true,
          officialCheck: nextOfficialCheck,
        }),
      });

      const data = await response.json();
      if (response.ok && data.success && data.result) {
        setPackSession({
          officialCheck: nextOfficialCheck ?? null,
          expiryFormatPreference: nextDateFormat,
          verdictResult: data.result,
        });
        const refreshed = getPackSession();
        setPack(refreshed);
        setShowOfficialEditorAgain(false);
        setShareReceipt(null);
        setSavedVerificationId('');
      }
    } finally {
      setIsUpdating(false);
    }
  };

  const handleCreateShareReceipt = async () => {
    if (!pack || !pack.verdictResult) return;
    setIsSharing(true);
    setShareError('');
    try {
      const response = await fetch('/api/shares', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scanId: pack.scanId,
          preferConsumerVerdicts: true,
          confirmedPack: {
            registrationNumber: pack.registrationNumber,
            brand: pack.brand,
            productName: pack.productName,
            manufacturer: pack.manufacturer || undefined,
            applicant: pack.applicant || undefined,
            category: pack.category || 'other',
            medicineStrength: pack.medicineStrength || undefined,
            dosageForm: pack.dosageForm || undefined,
            batchNumber: pack.batchNumber || undefined,
            expiryDate: pack.expiryDate || undefined,
            expiryFormatPreference: pack.expiryFormatPreference,
            isManuallyEntered: pack.isManuallyEntered,
            isNumberConfirmedByUser: Boolean(pack.registrationNumber),
            isIdentityConfirmedByUser: Boolean(pack.productName || pack.brand),
            isStrengthConfirmedByUser: Boolean(pack.medicineStrength),
            officialCheck: pack.officialCheck ?? pack.verdictResult.officialCheck ?? undefined,
          },
        }),
      });
      const data = await response.json();
      if (response.ok && data.success && data.shareUrl) {
        setShareReceipt({
          shareUrl: data.shareUrl,
          expiresAt: data.expiresAt,
          evidenceLabel: pack.verdictResult.evidenceLabel,
        });
      } else {
        setShareError('Could not create a share link right now. Try again shortly.');
      }
    } catch {
      setShareError('Could not create a share link right now. Try again shortly.');
    } finally {
      setIsSharing(false);
    }
  };

  const handleSaveResult = async () => {
    if (!pack || !pack.verdictResult || savedVerificationId) return;
    setIsSavingResult(true);
    setSaveError('');
    try {
      const response = await fetch('/api/verifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmedInputs: {
            registrationNumber: pack.registrationNumber,
            isNumberConfirmedByUser: pack.isNumberConfirmed,
            brand: pack.brand,
            productName: pack.productName,
            manufacturer: pack.manufacturer || undefined,
            applicant: pack.applicant || undefined,
            activeIngredients: pack.activeIngredients || undefined,
            dosageForm: pack.dosageForm || undefined,
            countryOfManufacture: pack.countryOfManufacture || undefined,
            isIdentityConfirmedByUser: pack.isIdentityConfirmed,
            category: pack.category,
            medicineStrength: pack.medicineStrength || undefined,
            isStrengthConfirmedByUser: pack.isStrengthConfirmed,
            batchNumber: pack.batchNumber || undefined,
            manufactureDate: pack.manufactureDate || undefined,
            expiryDate: pack.expiryDate || undefined,
            expiryFormatPreference: pack.expiryFormatPreference,
            serialNumber: pack.serialNumber || undefined,
            barcodeData: pack.barcodeData || undefined,
            isManuallyEntered: pack.isManuallyEntered,
            isNameSearch: !pack.registrationNumber,
            officialCheck: pack.officialCheck ?? pack.verdictResult.officialCheck ?? undefined,
          },
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success || !data.id) {
        setSaveError(data.error || 'Could not save this result. Please retry.');
        return;
      }
      addSavedHistoryId(data.id);
      setSavedVerificationId(data.id);
    } catch {
      setSaveError('Could not reach saved results. Check your connection and retry.');
    } finally {
      setIsSavingResult(false);
    }
  };

  // Honest empty state when no active check exists
  if (!pack || !pack.verdictResult) {
    return (
      <AppShell
        hideNav={true}
        headerProps={{
          title: 'Packaging check',
          backHref: '/',
        }}
      >
        <Stack gap="loose" className="tl-mt-2">
          <div className="tl-caption tl-text-muted">No active check</div>

          <div>
            <h1 className="tl-title-1">No active check found</h1>
            <p className="tl-body tl-text-muted tl-mt-1">
              TrueLabel compares packaging details when you scan a pack or enter its printed details.
            </p>
          </div>

          <Surface>
            <div className="tl-body tl-text-muted tl-mb-2">
              Start a check to compare printed packaging details against available NAFDAC records and public alerts.
            </div>
            <div className="tl-stack-tight">
              <Button variant="primary" fullWidth onClick={() => router.push('/scan/capture')}>
                Scan product
              </Button>
              <Button variant="secondary" fullWidth onClick={() => router.push('/review/enter')}>
                Enter details manually
              </Button>
            </div>
          </Surface>
        </Stack>
      </AppShell>
    );
  }

  const result = pack.verdictResult;
  const evidence = (result as typeof result & { evidence?: AggregatedVerificationEvidence }).evidence;
  const verdictCode = result.verdict;
  const isAlert = verdictCode === 'alert_match' || verdictCode === 'safety_alert';
  const isDiscrepancy =
    verdictCode === 'registration_discrepancy' || verdictCode === 'suspicious_discrepancy';
  const isUnconfirmed =
    verdictCode === 'could_not_confirm' || verdictCode === 'could_not_verify';

  const officialRecord = (
    result as {
      evidence?: {
        registrationResult?: { record?: VerifiedProductRecord };
      };
    }
  ).evidence?.registrationResult?.record;
  const displayRecord = officialRecord || result.registryRecord;
  const userEnteredCheck = pack.officialCheck || result.officialCheck;
  const effectiveCategory =
    pack.category && pack.category !== 'other'
      ? pack.category
      : displayRecord?.category || pack.category || 'other';

  // Server-evaluated expiry summary (with safe pure fallback if session came from an older payload)
  const fallbackDateEval =
    pack.expiryDate && !result.expiryEvaluation
      ? evaluateDateStatus(pack.expiryDate, pack.manufactureDate, undefined, {
          expiryFormatPreference: pack.expiryFormatPreference,
        })
      : null;

  const expirySummary = result.expiryEvaluation || (fallbackDateEval
    ? {
        isExpired: fallbackDateEval.isExpired,
        isAmbiguous: fallbackDateEval.isAmbiguous,
        humanReadableExpiry: fallbackDateEval.humanReadableExpiry,
        ambiguityQuestion: fallbackDateEval.ambiguityQuestion,
        recommendedFormat: fallbackDateEval.recommendedFormat,
        recommendedLabel: fallbackDateEval.recommendedLabel,
        alternativeReadings: fallbackDateEval.alternativeReadings?.map((r) => ({
          format: r.format,
          label: r.label,
          iso: r.date.toISOString(),
          isExpired: r.date.getTime() < Date.now(),
          isInLikelyWindow: r.isInLikelyWindow,
        })),
        serverReferenceDateIso: fallbackDateEval.serverReferenceDateIso,
      }
    : undefined);

  const isPartialCoverageCase =
    Boolean(result.flags?.includes('PARTIAL_SOURCE_NO_MATCH')) ||
    (result.sourceMetadata?.sourceCoverage === 'partial' &&
      !displayRecord &&
      result.evidenceTier !== 'user_entered_official');

  const showOfficialCheckCard =
    Boolean(pack.registrationNumber && pack.registrationNumber.trim()) &&
    (isUnconfirmed || isPartialCoverageCase || showOfficialEditorAgain);

  // Verified official sources only (unverified entries never render)
  const verifiedSources = getVerifiedOfficialSources();
  const alertsSource = verifiedSources.find((s) => s.id === 'alerts');
  const masSource = verifiedSources.find((s) => s.id === 'mas');
  const reportSources = verifiedSources.filter((s) => s.kind === 'report');

  // Locally parsed GS1 barcode fields
  const traceParsed = (
    result as {
      evidence?: {
        traceabilityResult?: {
          parsedData?: { gtin?: string; batchNumber?: string; expiryDate?: string; serialNumber?: string };
        };
      };
    }
  ).evidence?.traceabilityResult?.parsedData;
  const barcodeGtin = traceParsed?.gtin || pack.parsedGtin;
  const barcodeBatch = traceParsed?.batchNumber || pack.parsedBatch;
  const barcodeExpiry = traceParsed?.expiryDate || pack.parsedExpiry;
  const barcodeSerial = traceParsed?.serialNumber || pack.parsedSerial;
  const hasBarcodeInput = Boolean(pack.barcodeData && pack.barcodeData.trim());

  const cleanHeading = getCleanVerdictHeading(verdictCode, result.displayLabel);

  return (
    <AppShell
      hideNav={true}
      headerProps={{
        title: 'Packaging check',
        backHref: '/',
      }}
    >
      <Stack gap="default" className="tl-mt-2">
        <div className="tl-caption tl-text-muted">
          {pack.isManuallyEntered ? 'Result. Typed number' : 'Result. Photo scan'}
        </div>

        <h1 className="tl-display">What we found</h1>

        {/* 1. EXPIRED NOTICE & AMBIGUOUS DATE FORMAT PROMPT (ABOVE VERDICT) */}
        {expirySummary?.isAmbiguous && expirySummary.alternativeReadings && (
          <div
            role="region"
            aria-label="Confirm the expiry date format"
            data-testid="ambiguous-expiry-prompt"
            style={{
              padding: 'var(--space-2)',
              borderRadius: 'var(--radius-card)',
              border: '1px solid var(--color-verdict-status-3-border)',
              backgroundColor: 'var(--color-verdict-status-3-bg)',
              color: 'var(--color-verdict-status-3-text)',
            }}
          >
            <div className="tl-label-bold">Confirm the expiry date format</div>
            <p className="tl-body tl-mt-1">
              {expirySummary.ambiguityQuestion ||
                `Choose how "${pack.expiryDate}" is printed on the pack.`}
            </p>
            {expirySummary.recommendedLabel && (
              <p className="tl-caption tl-mt-1">
                Pre-selected date: <strong>{expirySummary.recommendedLabel}</strong> (server check date:{' '}
                {formatIsoDateShort(expirySummary.serverReferenceDateIso)}).
              </p>
            )}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 'var(--space-1)',
                marginTop: 'var(--space-2)',
              }}
            >
              {expirySummary.alternativeReadings.map((cand) => (
                <label
                  key={cand.format}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 'var(--space-1)',
                    minHeight: 'var(--size-target)',
                    padding: 'var(--space-1) var(--space-2)',
                    borderRadius: 'var(--radius-control)',
                    border: '1px solid var(--color-border-strong)',
                    backgroundColor: 'var(--color-page)',
                    color: 'var(--color-text)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="radio"
                    name="expiry-format-choice"
                    value={cand.format}
                    checked={selectedDateFormat === cand.format}
                    onChange={() => setSelectedDateFormat(cand.format)}
                  />
                  <span>
                    {cand.label} ({cand.format === 'DDMMYY' || cand.format === 'DDMMYYYY' ? 'day-month-year' : 'year-month-day'})
                  </span>
                </label>
              ))}
              <Button
                type="button"
                variant="secondary"
                fullWidth
                loading={isUpdating}
                onClick={() => runVerificationUpdate({ expiryFormatPreference: selectedDateFormat })}
              >
                Confirm date
              </Button>
            </div>
          </div>
        )}

        {expirySummary?.isExpired && !expirySummary.isAmbiguous && (
          <div
            role="alert"
            data-testid="expired-pack-notice"
            style={{
              padding: 'var(--space-2)',
              borderRadius: 'var(--radius-card)',
              border: '2px solid var(--color-verdict-status-4-border)',
              backgroundColor: 'var(--color-verdict-status-4-bg)',
              color: 'var(--color-verdict-status-4-text)',
            }}
          >
            <div className="tl-label-bold">Expired date on pack</div>
            <p className="tl-body tl-mt-1">
              The expiry date we read ({expirySummary.humanReadableExpiry}, checked on{' '}
              {formatIsoDateShort(expirySummary.serverReferenceDateIso)}) has passed. Do not use an expired product.
            </p>
          </div>
        )}

        {/* Low OCR confidence notice */}
        {!pack.isManuallyEntered &&
          typeof pack.ocrConfidence === 'number' &&
          pack.ocrConfidence < 0.7 && (
            <Surface>
              <p className="tl-caption">
                <strong>Low reading confidence:</strong> Some text in the photo was hard to read clearly. Check what we read below or choose{' '}
                <button
                  type="button"
                  onClick={handleEditDetails}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: 'var(--color-link)',
                    fontWeight: 600,
                    textDecoration: 'underline',
                    cursor: 'pointer',
                  }}
                >
                  Edit details
                </button>
                .
              </p>
            </Surface>
          )}

        {/* 2. VERDICT */}
        <VerdictSlip
          verdict={verdictCode}
          title={cleanHeading}
          body={result.explanation || result.summary}
          showCaveat={result.mandatoryCaveat}
          caveatText={
            result.evidenceTier === 'user_entered_official'
              ? 'A registration number can be copied onto another pack. Compare this pack with what NAFDAC shows.'
              : undefined
          }
        >
          {result.evidenceLabel && (
            <p
              className="tl-caption tl-mt-1"
              data-testid="verdict-evidence-label"
              style={{ fontWeight: 600 }}
            >
              {result.evidenceLabel}
            </p>
          )}
        </VerdictSlip>

        <NumberPlate value={pack.registrationNumber || 'No number entered'} />

        <Surface>
          <div className="tl-label-bold tl-mb-1">Checks and source status</div>
          {evidence?.registrationResult ? (
            <>
              <SpecRow
                term="Registration records"
                value={
                  evidence.registrationResult.status === 'matched'
                    ? `${evidence.registrationResult.providerName}: a record was found`
                    : evidence.registrationResult.status === 'not_found'
                      ? `${evidence.registrationResult.providerName}: no match in a partial source`
                      : `${evidence.registrationResult.providerName}: unavailable`
                }
              />
              <SpecRow term="Record source coverage" value={evidence.registrationResult.sourceCoverage} />
            </>
          ) : (
            <SpecRow term="Registration records" value="No registration source result was returned" />
          )}
          {evidence?.alertResult ? (
            <>
              <SpecRow
                term="Safety alerts"
                value={
                  evidence.alertResult.status === 'no_alert'
                    ? 'No matching alert found in the checked index'
                    : evidence.alertResult.status === 'alert_found'
                      ? 'A matching alert was found'
                      : evidence.alertResult.status === 'brand_advisory_only'
                        ? 'A brand advisory was found; no batch match was confirmed'
                        : 'Could not complete the current alert check'
                }
              />
              <SpecRow term="Alert index freshness" value={formatIsoDateShort(evidence.alertResult.indexFreshnessDate)} />
              {evidence.alertResult.status === 'unavailable' && (
                <p className="tl-caption tl-text-muted" role="note">
                  No conclusion about current recalls can be made from this unavailable or stale source.
                </p>
              )}
            </>
          ) : (
            <SpecRow term="Safety alerts" value="The alert source check was not completed" />
          )}
          <SpecRow
            term="Physical item authentication"
            value={
              evidence?.authenticationResult?.status === 'authenticated'
                ? `Code response received from ${evidence.authenticationResult.providerName}`
                : evidence?.authenticationResult
                  ? `Not confirmed: ${evidence.authenticationResult.status}`
                  : 'Not performed by an authorized item-level provider'
            }
          />
          {evidence?.traceabilityResult && (
            <SpecRow
              term="Barcode / GTIN"
              value={
                evidence.traceabilityResult.status === 'structure_valid' ||
                evidence.traceabilityResult.status === 'parsed_only'
                  ? 'Structure parsed only; item authentication was not performed'
                  : evidence.traceabilityResult.status
              }
            />
          )}
        </Surface>

        {/* Recall notice details when alert matched */}
        {isAlert && result.matchedAlert && (
          <Surface>
            <div className="tl-label-bold tl-mb-1">NAFDAC recall or alert notice</div>
            <SpecRow term="Alert reference" value={result.matchedAlert.alertNumber || 'Official notice'} />
            <SpecRow term="Notice title" value={result.matchedAlert.title} />
            <SpecRow
              term="Matched detail"
              value={`${result.matchedAlert.matchedField === 'batch_number' ? 'Batch number' : 'Pack name'}: ${result.matchedAlert.matchedValue}`}
            />
          </Surface>
        )}

        {/* Discrepancy details when number problem triggered */}
        {isDiscrepancy && result.discrepancies && result.discrepancies.length > 0 && (
          <Surface>
            <div className="tl-label-bold tl-mb-1">Why this number was flagged</div>
            {result.discrepancies.map((disc, idx) => (
              <SpecRow key={idx} term={`Note ${idx + 1}`} value={disc} />
            ))}
          </Surface>
        )}

        {/* Mandatory pharmacist notice on medicine packs */}
        {effectiveCategory === 'medicine' && (
          <div className="tl-caveat" role="note">
            For questions about how to use this medicine, ask a pharmacist. Do not rely on this app to change the directions on the pack.
          </div>
        )}

        {/* 3. CHECK IT ON NAFDAC CARD */}
        {showOfficialCheckCard && (
          <OfficialCheckCard
            registrationNumber={pack.registrationNumber}
            category={effectiveCategory}
            onSubmitOfficialCheck={(input) => runVerificationUpdate({ officialCheck: input })}
            onEvent={logOfficialEvent}
            isSubmitting={isUpdating}
            usePrimaryAction={true}
          />
        )}

        {!showOfficialCheckCard &&
          result.evidenceTier === 'user_entered_official' &&
          Boolean(pack.registrationNumber?.trim()) && (
            <Button
              type="button"
              variant="ghost"
              fullWidth
              onClick={() => setShowOfficialEditorAgain(true)}
            >
              Update what NAFDAC showed
            </Button>
          )}

        {/* 4. WHAT WE READ */}
        <Surface>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 'var(--space-1)',
              marginBottom: 'var(--space-1)',
            }}
          >
            <h2 className="tl-label-bold" style={{ margin: 0 }}>
              What we read from the pack
            </h2>
            <button
              onClick={handleEditDetails}
              type="button"
              className="tl-btn tl-btn-ghost"
              style={{
                minHeight: 'var(--size-target)',
                padding: '0 var(--space-1)',
              }}
            >
              Edit details
            </button>
          </div>
          {pack.brand && <SpecRow term="Brand" value={pack.brand} />}
          {pack.productName && <SpecRow term="Product name" value={pack.productName} />}
          {pack.manufacturer && <SpecRow term="Manufacturer" value={pack.manufacturer} />}
          {pack.applicant && <SpecRow term="Applicant" value={pack.applicant} />}
          <SpecRow term="Category" value={toSentenceCategory(effectiveCategory)} />
          {pack.activeIngredients && <SpecRow term="Active ingredients" value={pack.activeIngredients} />}
          {pack.dosageForm && <SpecRow term="Dosage form" value={pack.dosageForm} />}
          {pack.medicineStrength && <SpecRow term="Strength" value={pack.medicineStrength} />}
          {pack.batchNumber && <SpecRow term="Batch / code" value={pack.batchNumber} />}
          {pack.expiryDate && (
            <SpecRow
              term="Expiry date"
              value={
                expirySummary?.isAmbiguous
                  ? `${pack.expiryDate} (confirm format above)`
                  : expirySummary?.humanReadableExpiry &&
                      expirySummary.humanReadableExpiry !== 'Not specified'
                    ? `${expirySummary.humanReadableExpiry} (printed: ${pack.expiryDate})`
                    : pack.expiryDate
              }
            />
          )}
        </Surface>

        {effectiveCategory === 'medicine' && pack.directions && (
          <Surface>
            <h2 className="tl-label-bold" style={{ margin: 0 }}>
              Printed directions on the pack
            </h2>
            <p className="tl-body tl-mt-1" style={{ whiteSpace: 'pre-line' }}>
              {pack.directions}
            </p>
          </Surface>
        )}

        {displayRecord && (
          <Surface>
            <h2 className="tl-label-bold tl-mb-1" style={{ margin: 0 }}>
              NAFDAC record details
            </h2>
            <SpecRow term="Product name" value={displayRecord.productName} />
            {displayRecord.brand && <SpecRow term="Brand" value={displayRecord.brand} />}
            <SpecRow term="NAFDAC number" value={displayRecord.registrationNumber} />
            {displayRecord.manufacturer && (
              <SpecRow term="Manufacturer" value={displayRecord.manufacturer} />
            )}
            {(officialRecord?.applicant || displayRecord.applicant) && (
              <SpecRow
                term="Applicant Name"
                value={officialRecord?.applicant || displayRecord.applicant || ''}
              />
            )}
            <SpecRow
              term="Registration status"
              value={
                displayRecord.status === 'active'
                  ? 'Active'
                  : displayRecord.status === 'ongoing_renewal'
                    ? 'Ongoing Renewal'
                    : displayRecord.status === 'inactive'
                      ? 'Inactive or expired'
                      : 'Not specified'
              }
            />
            {displayRecord.sourceName && <SpecRow term="Source" value={displayRecord.sourceName} />}
          </Surface>
        )}

        {!displayRecord && userEnteredCheck?.outcome === 'found' && (
          <Surface>
            <h2 className="tl-label-bold tl-mb-1" style={{ margin: 0 }}>
              NAFDAC details you entered
            </h2>
            {userEnteredCheck.productName && (
              <SpecRow term="Product Name" value={userEnteredCheck.productName} />
            )}
            {(userEnteredCheck.manufacturer ||
              (userEnteredCheck.registerSearched === 'napams' && userEnteredCheck.maker)) && (
              <SpecRow
                term="Manufacturer"
                value={userEnteredCheck.manufacturer || userEnteredCheck.maker || ''}
              />
            )}
            {(userEnteredCheck.applicant ||
              (userEnteredCheck.registerSearched === 'greenbook' && userEnteredCheck.maker)) && (
              <SpecRow
                term="Applicant Name"
                value={userEnteredCheck.applicant || userEnteredCheck.maker || ''}
              />
            )}
            {userEnteredCheck.productCategory && (
              <SpecRow term="Product Category" value={userEnteredCheck.productCategory} />
            )}
            {userEnteredCheck.productSource && (
              <SpecRow term="Product Source" value={userEnteredCheck.productSource} />
            )}
            {userEnteredCheck.activeIngredient && (
              <SpecRow term="Active Ingredient" value={userEnteredCheck.activeIngredient} />
            )}
            {userEnteredCheck.strength && (
              <SpecRow term="Strength" value={userEnteredCheck.strength} />
            )}
            {userEnteredCheck.dosageForm && (
              <SpecRow term="Form" value={userEnteredCheck.dosageForm} />
            )}
            {userEnteredCheck.roa && (
              <SpecRow term="ROA" value={userEnteredCheck.roa} />
            )}
            {userEnteredCheck.dateApproved && (
              <SpecRow
                term={userEnteredCheck.registerSearched === 'greenbook' ? 'Approval Date' : 'Date Approved'}
                value={userEnteredCheck.dateApproved}
              />
            )}
            {userEnteredCheck.status && (
              <SpecRow
                term="Status"
                value={
                  userEnteredCheck.status === 'ongoing_renewal'
                    ? 'Ongoing Renewal'
                    : toSentenceCategory(userEnteredCheck.status)
                }
              />
            )}
            {userEnteredCheck.expiresOn && (
              <SpecRow term="Expiry Date" value={userEnteredCheck.expiresOn} />
            )}
            {result.evidenceLabel && (
              <p className="tl-caption tl-text-muted tl-mt-1">{result.evidenceLabel}</p>
            )}
          </Surface>
        )}

        {(barcodeGtin || hasBarcodeInput) && (
          <Surface>
            <h2 className="tl-label-bold tl-mb-1" style={{ margin: 0 }}>
              Barcode details read from the pack
            </h2>
            {barcodeGtin && <SpecRow term="GTIN" value={barcodeGtin} />}
            {barcodeBatch && <SpecRow term="Batch / lot (barcode)" value={barcodeBatch} />}
            {barcodeExpiry && <SpecRow term="Expiry (barcode)" value={barcodeExpiry} />}
            {barcodeSerial && <SpecRow term="Serial number" value={barcodeSerial} />}
            {!barcodeGtin && hasBarcodeInput && (
              <p className="tl-body tl-mt-1">
                The barcode text could not be parsed as a valid GS1 identifier.
              </p>
            )}
            <p className="tl-caption tl-text-muted tl-mt-1">
              TrueLabel parsed the barcode structure locally and did not query an external traceability database.
            </p>
          </Surface>
        )}

        {/* 5. OTHER WAYS TO CHECK */}
        <Surface>
          <div className="tl-stack-tight" style={{ gap: 'var(--space-2)' }}>
            <h2 className="tl-label-bold" style={{ margin: 0 }}>
              Other ways to check
            </h2>

            {result.flags?.includes('ALERT_ON_BRAND') && (
              <div
                style={{
                  padding: 'var(--space-1) var(--space-2)',
                  borderRadius: 'var(--radius-control)',
                  border: '1px solid var(--color-verdict-status-3-border)',
                  backgroundColor: 'var(--color-verdict-status-3-bg)',
                  color: 'var(--color-verdict-status-3-text)',
                }}
              >
                <FlagIcon size={16} className="tl-mr-1" />
                <strong>Alert on this brand:</strong> A public NAFDAC notice mentions this brand, though this specific batch or pack name did not match.
              </div>
            )}

            {result.flags?.includes('LOOKALIKE_NAME') && (
              <div
                style={{
                  padding: 'var(--space-1) var(--space-2)',
                  borderRadius: 'var(--radius-control)',
                  border: '1px solid var(--color-verdict-status-3-border)',
                  backgroundColor: 'var(--color-verdict-status-3-bg)',
                  color: 'var(--color-verdict-status-3-text)',
                }}
              >
                <FlagIcon size={16} className="tl-mr-1" />
                <strong>Similar spelling notice:</strong> The printed brand name closely resembles a known brand with different spelling.
              </div>
            )}

            {result.authenticationNotice && (
              <div
                style={{
                  padding: 'var(--space-1) var(--space-2)',
                  borderRadius: 'var(--radius-control)',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-surface-sunken)',
                }}
              >
                <div className="tl-label-bold">
                  Scratch-code SMS service ({result.authenticationNotice.providerName})
                </div>
                {result.authenticationNotice.shortcode && (
                  <p className="tl-body tl-mt-1">
                    SMS shortcode: <strong>{result.authenticationNotice.shortcode}</strong>
                  </p>
                )}
                <p className="tl-caption tl-mt-1">{result.authenticationNotice.instructions}</p>
                <p className="tl-caption tl-text-muted tl-mt-1">
                  {result.authenticationNotice.disclaimer}
                </p>
              </div>
            )}

            {effectiveCategory === 'medicine' && !result.authenticationNotice && masSource && masSource.url && (
              <div>
                <p className="tl-caption tl-text-muted">
                  Some medicines carry a scratch-off SMS panel under NAFDAC’s Mobile Authentication Service. Follow the shortcode printed next to the panel if present.
                </p>
                <a
                  href={masSource.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Read ${masSource.label} guide, opens in a new tab`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    minHeight: 'var(--size-target)',
                    color: 'var(--color-link)',
                    fontWeight: 600,
                    textDecoration: 'underline',
                  }}
                >
                  Read {masSource.label} guide
                </a>
              </div>
            )}

            {alertsSource && alertsSource.url && (
              <div>
                <p className="tl-caption tl-text-muted">
                  TrueLabel checked its curated recall index. You can also browse NAFDAC’s published alerts directly.
                </p>
                <a
                  href={alertsSource.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Browse ${alertsSource.label}, opens in a new tab`}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    minHeight: 'var(--size-target)',
                    color: 'var(--color-link)',
                    fontWeight: 600,
                    textDecoration: 'underline',
                  }}
                >
                  Browse {alertsSource.label}
                </a>
              </div>
            )}

            <div>
              <Button
                type="button"
                variant="secondary"
                fullWidth
                loading={isSavingResult}
                disabled={Boolean(savedVerificationId)}
                onClick={handleSaveResult}
              >
                {savedVerificationId ? 'Saved to history' : 'Save this result'}
              </Button>
              {savedVerificationId && (
                <p className="tl-caption tl-mt-1">
                  <Link href="/history" style={{ color: 'var(--color-link)' }}>View saved results</Link>
                </p>
              )}
              {saveError && <p className="tl-caption tl-mt-1" role="alert">{saveError}</p>}
            </div>
            <div>
              <Button
                type="button"
                variant="secondary"
                fullWidth
                loading={isSharing}
                onClick={handleCreateShareReceipt}
              >
                Share this check
              </Button>
              {shareError && (
                <p className="tl-caption tl-mt-1" role="alert">
                  {shareError}
                </p>
              )}
              {shareReceipt && (
                <div
                  data-testid="share-receipt-box"
                  style={{
                    marginTop: 'var(--space-1)',
                    padding: 'var(--space-2)',
                    borderRadius: 'var(--radius-control)',
                    border: '1px solid var(--color-border)',
                    backgroundColor: 'var(--color-surface-sunken)',
                  }}
                >
                  <div className="tl-label-bold">Share receipt ready</div>
                  {shareReceipt.evidenceLabel && (
                    <p className="tl-caption tl-mt-1" style={{ fontWeight: 600 }}>
                      {shareReceipt.evidenceLabel}
                    </p>
                  )}
                  <p className="tl-caption tl-mt-1" style={{ wordBreak: 'break-all' }}>
                    <a href={shareReceipt.shareUrl} style={{ color: 'var(--color-link)' }}>
                      {shareReceipt.shareUrl}
                    </a>
                  </p>
                  <p className="tl-caption tl-text-muted tl-mt-1">
                    Read-only link · Expires {formatIsoDateShort(shareReceipt.expiresAt)}
                  </p>
                </div>
              )}
            </div>
          </div>
        </Surface>

        {/* 6. REPORT & FOOTER */}
        <Surface>
          <div className="tl-stack-tight" style={{ gap: 'var(--space-1)' }}>
            <h2 className="tl-label-bold" style={{ margin: 0 }}>
              Report a concern
            </h2>
            <p className="tl-caption tl-text-muted">
              If the printed details conflict with NAFDAC’s register or match a recall notice, report the pack directly to NAFDAC or submit a note here.
            </p>
            {reportSources.map(
              (rep) =>
                rep.url && (
                  <a
                    key={rep.id}
                    href={rep.url}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      minHeight: 'var(--size-target)',
                      color: 'var(--color-link)',
                      fontWeight: 600,
                      textDecoration: 'underline',
                    }}
                  >
                    {rep.label}
                  </a>
                )
            )}
            <Link
              href="/report"
              className="tl-btn tl-btn-secondary tl-w-full"
              style={{
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                minHeight: 'var(--size-target)',
              }}
            >
              Report a concern
            </Link>
          </div>
        </Surface>

        <p className="tl-caption tl-text-muted" style={{ textAlign: 'center', margin: 'var(--space-1) 0' }}>
          Checked against TrueLabel&apos;s reference list. It covers only some products. Last updated{' '}
          {formatIsoDateShort(result.sourceMetadata?.lastVerifiedAt)}.
        </p>

        <Stack gap="tight" className="tl-mt-2">
          <Button
            variant={showOfficialCheckCard ? 'secondary' : 'primary'}
            fullWidth
            onClick={handleCheckAnother}
          >
            Check another product
          </Button>

          <Button variant="ghost" fullWidth onClick={handleClose}>
            Close
          </Button>
        </Stack>
      </Stack>
    </AppShell>
  );
}
