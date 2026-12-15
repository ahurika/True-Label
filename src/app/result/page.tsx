'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell, Stack } from '@/components/layout';
import { Button, NumberPlate, SpecRow, Surface } from '@/components/ui';
import { VerdictSlip } from '@/components/verdict';
import { FlagIcon } from '@/components/icons';
import { getPackSession, resetPackSession, PackSessionData } from '@/lib/session/pack-store';
import type { StructuredVerificationSummary } from '@/domain/verification/result-mapper';
import type { VerifiedProductRecord } from '@/domain/providers/types';

function formatRegistrationLabel(status: StructuredVerificationSummary['registrationStatus']): string {
  switch (status) {
    case 'REGISTERED':
      return 'Registered product record matched';
    case 'REGISTRATION_MISMATCH':
      return 'Registration mismatch — details conflict';
    case 'EXPIRED_REGISTRATION':
      return 'Expired registration in official records';
    case 'NOT_FOUND':
      return 'Product not found in checked sources';
    case 'SOURCE_UNAVAILABLE':
      return 'Official registration lookup unavailable';
    case 'INSUFFICIENT_INFORMATION':
      return 'Insufficient pack information';
  }
}

function formatAuthenticityLabel(status: StructuredVerificationSummary['authenticityStatus']): string {
  switch (status) {
    case 'AUTHENTICITY_CONFIRMED':
      return 'Product authentication confirmed';
    case 'SUSPICIOUS':
      return 'Suspicious — requires further investigation';
    case 'AUTHENTICITY_UNCONFIRMED':
      return 'Physical authenticity unconfirmed';
  }
}

function formatConsistencyBadge(status: 'match' | 'mismatch' | 'missing' | 'not_applicable'): {
  text: string;
  color: string;
  bg: string;
} {
  switch (status) {
    case 'match':
      return { text: 'Matches record', color: '#1e293b', bg: '#f1f5f9' };
    case 'mismatch':
      return { text: 'Conflict / mismatch', color: '#991b1b', bg: '#fef2f2' };
    case 'missing':
      return { text: 'Not on scan', color: '#854d0e', bg: '#fefce8' };
    default:
      return { text: 'Checked', color: '#475569', bg: '#f8fafc' };
  }
}

function formatSourceStatus(status: string): string {
  switch (status) {
    case 'available':
      return 'Checked live';
    case 'cached':
      return 'Checked (cached)';
    case 'not_configured':
      return 'Not connected';
    case 'rate_limited':
      return 'Rate limit reached';
    case 'timeout':
      return 'Timed out';
    default:
      return 'Temporarily unavailable';
  }
}

/**
 * Screen D01: The Available Evidence (PRD v4.0 & Consumer Overhaul)
 * Clean, consumer-centric result view displaying authoritative verdict and plain-language summary.
 * Purged of developer jargon.
 * Concludes with clear primary actions: "Check Another Product" and "Close".
 */
export default function ResultPage() {
  const router = useRouter();
  const [pack, setPack] = useState<PackSessionData | null>(null);

  useEffect(() => {
    const session = getPackSession();
    if (session.hasActiveScan && session.verdictResult) {
      setPack(session);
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

  // If no active scan result exists, render honest empty state
  if (!pack || !pack.verdictResult) {
    return (
      <AppShell
        hideNav={true}
        headerProps={{
          title: 'Verification Result',
          backHref: '/',
        }}
      >
        <Stack gap="loose" className="tl-mt-2">
          <div className="tl-caption tl-text-muted">No Verification Result Available</div>

          <div>
            <h1 className="tl-title-1">No active check found</h1>
            <p className="tl-body tl-text-muted tl-mt-1">
              TrueLabel evaluates packaging evidence when you photograph a pack or type its details.
            </p>
          </div>

          <div className="tl-surface" style={{ textAlign: 'center', padding: '32px 16px' }}>
            <div className="tl-body tl-text-muted tl-mb-2">
              Start a new check to compare packaging against official records and public safety alerts.
            </div>
            <div className="tl-stack-tight">
              <Button variant="primary" fullWidth onClick={() => router.push('/scan/capture')}>
                Scan Product
              </Button>
              <Button variant="secondary" fullWidth onClick={() => router.push('/review/enter')}>
                Enter Details Manually
              </Button>
            </div>
          </div>
        </Stack>
      </AppShell>
    );
  }

  const result = pack.verdictResult;
  const verdictCode = result.verdict;
  const isAlert = verdictCode === 'alert_match' || verdictCode === 'safety_alert';
  const isDiscrepancy =
    verdictCode === 'registration_discrepancy' || verdictCode === 'suspicious_discrepancy';
  const isPositive =
    verdictCode === 'registry_match' ||
    verdictCode === 'registration_verified' ||
    verdictCode === 'authentication_confirmed';

  // Structured backend verification state (keeps registration separate from authenticity)
  const structured = (result as { structured?: StructuredVerificationSummary }).structured;
  const officialRecord = (
    result as {
      evidence?: {
        registrationResult?: { record?: VerifiedProductRecord };
      };
    }
  ).evidence?.registrationResult?.record;
  const displayRecord = officialRecord || result.registryRecord;
  const effectiveCategory =
    pack.category && pack.category !== 'other'
      ? pack.category
      : displayRecord?.category || pack.category || 'other';
  const isNrnOnlyLookup = Boolean(
    pack.registrationNumber && !pack.productName && !pack.brand && !pack.manufacturer
  );

  const regStateLabel = structured ? formatRegistrationLabel(structured.registrationStatus) : null;
  const authStateLabel = structured ? formatAuthenticityLabel(structured.authenticityStatus) : null;
  const authIsConfirmed = structured?.authenticityStatus === 'AUTHENTICITY_CONFIRMED';
  const authIsSuspicious = structured?.authenticityStatus === 'SUSPICIOUS';

  // Locally parsed GS1 barcode fields (structural parse only, never traceability proof)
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

  return (
    <AppShell
      hideNav={true}
      headerProps={{
        title: 'Verification Result',
        backHref: '/',
      }}
    >
      <Stack gap="default" className="tl-mt-2">
        <div className="tl-caption tl-text-muted">
          Official Evidence Check · {pack.isManuallyEntered ? 'Manual Entry' : 'Packaging Scan'}
        </div>

        <h1 className="tl-display">The available evidence</h1>

        {/* Optional Non-Blocking Low OCR Confidence Notice */}
        {!pack.isManuallyEntered &&
          typeof pack.ocrConfidence === 'number' &&
          pack.ocrConfidence < 0.7 && (
            <div className="tl-callout tl-callout-warning" style={{ fontSize: '13px' }}>
              <strong>Low reading confidence:</strong> Some text in the photo was hard to read clearly. If any field below looks wrong, tap{' '}
              <button
                type="button"
                onClick={handleEditDetails}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: 'inherit',
                  fontWeight: 700,
                  textDecoration: 'underline',
                  cursor: 'pointer',
                }}
              >
                Edit details
              </button>{' '}
              to correct it and re-check.
            </div>
          )}

        {/* Official Verdict Slip with Mandatory Copied-Number Caveat on Positive Verdict */}
        <VerdictSlip
          verdict={verdictCode}
          title={result.displayLabel}
          body={result.explanation || result.summary}
          showCaveat={result.mandatoryCaveat}
        />

        {/* Confirmed / Scanned Registration Number Plate */}
        <NumberPlate value={pack.registrationNumber || 'NO NUMBER PROVIDED'} />

        {/* Separate Official Registration vs Independent Authenticity Status */}
        {structured && (
          <Surface>
            <div className="tl-label-bold tl-mb-1">Registration vs. Physical Authenticity</div>
            <div className="tl-stack-tight" style={{ fontSize: '14px', lineHeight: '1.5' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  backgroundColor:
                    structured.registrationStatus === 'REGISTRATION_MISMATCH' ||
                    structured.registrationStatus === 'EXPIRED_REGISTRATION'
                      ? '#fef2f2'
                      : '#f8fafc',
                  border: '1px solid var(--tl-color-border-subtle, #cbd5e1)',
                }}
              >
                <span className="tl-text-muted">Official registration</span>
                <strong style={{ color: '#0f172a', textAlign: 'right' }}>{regStateLabel}</strong>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '8px 10px',
                  borderRadius: '6px',
                  backgroundColor: authIsConfirmed
                    ? '#ecfdf5'
                    : authIsSuspicious
                      ? '#fef2f2'
                      : '#f1f5f9',
                  border: '1px solid var(--tl-color-border-subtle, #cbd5e1)',
                }}
              >
                <span className="tl-text-muted">Physical authenticity</span>
                <strong
                  style={{
                    color: authIsConfirmed ? '#166534' : authIsSuspicious ? '#991b1b' : '#334155',
                    textAlign: 'right',
                  }}
                >
                  {authStateLabel}
                </strong>
              </div>
              {!authIsConfirmed && (
                <div className="tl-caption tl-text-muted">
                  Official NAFDAC registration confirms the product record exists. It does not prove physical contents inside this pack are authentic without an authorized pack-level authentication check.
                </div>
              )}
            </div>
          </Surface>
        )}

        {/* Consumer-Friendly Plain Language Evidence Summary */}
        <Surface>
          <div className="tl-label-bold tl-mb-1">Verification Summary</div>
          <div className="tl-stack-tight" style={{ fontSize: '14px', lineHeight: '1.5' }}>
            <div>
              <span className="tl-text-muted">What was checked: </span>
              <span>Available official NAFDAC registration records and public safety alerts.</span>
            </div>
            <div>
              <span className="tl-text-muted">Finding: </span>
              <span>{result.explanation || result.summary}</span>
            </div>
            <div>
              <span className="tl-text-muted">Important to note: </span>
              {isPositive ? (
                <span>
                  A registered number can be copied onto fake packaging. Always check physical tamper seals, print quality, and package condition.
                </span>
              ) : isAlert ? (
                <span>
                  This item matches a published safety recall or warning notice. Do not consume or sell this item.
                </span>
              ) : isDiscrepancy ? (
                <span>
                  Official records disagree with details printed on this pack. Exercise caution before using this product.
                </span>
              ) : (
                <span>
                  Public registries do not include every legitimately registered product. Not finding a record is NOT proof that the product is unregistered or fake.
                </span>
              )}
            </div>
          </div>
        </Surface>

        {/* Official NAFDAC Product Record (Retrieved Automatically from NAFDAC Number / Registry) */}
        {displayRecord && (
          <Surface>
            <div className="tl-label-bold tl-mb-1">
              {verdictCode === 'could_not_verify' && !pack.registrationNumber
                ? 'Possible matching official record found'
                : 'Official NAFDAC Product Record'}
            </div>
            <SpecRow term="Product name" value={displayRecord.productName} />
            {displayRecord.brand && <SpecRow term="Brand" value={displayRecord.brand} />}
            <SpecRow term="NAFDAC number" value={displayRecord.registrationNumber} />
            {(officialRecord?.applicant || displayRecord.manufacturer) && (
              <SpecRow
                term="Manufacturer / Holder"
                value={officialRecord?.applicant || displayRecord.manufacturer || ''}
              />
            )}
            <SpecRow
              term="Registration status"
              value={
                displayRecord.status === 'active'
                  ? 'Active'
                  : displayRecord.status === 'inactive'
                    ? 'Inactive or Expired'
                    : 'Status unspecified'
              }
            />
            {displayRecord.category && (
              <SpecRow term="Category" value={displayRecord.category.toUpperCase()} />
            )}
            {officialRecord?.activeIngredients && (
              <SpecRow term="Active ingredients" value={officialRecord.activeIngredients} />
            )}
            {officialRecord?.dosageForm && (
              <SpecRow term="Dosage form" value={officialRecord.dosageForm} />
            )}
            {officialRecord?.strength && (
              <SpecRow term="Strength" value={officialRecord.strength} />
            )}
            {officialRecord?.fieldProvenance?.approvalDate && (
              <SpecRow term="Approval date" value={officialRecord.fieldProvenance.approvalDate} />
            )}
            {displayRecord.registeredUntil && (
              <SpecRow term="Registration expiry" value={displayRecord.registeredUntil} />
            )}
            {displayRecord.sourceName && (
              <SpecRow term="Official source" value={displayRecord.sourceName} />
            )}
            {isNrnOnlyLookup && isPositive && (
              <p className="tl-caption tl-text-muted tl-mt-1">
                This NAFDAC number is registered to the product above. Compare the product name, strength, and manufacturer printed on your physical pack against these details. A matching registration number does not verify physical contents inside the pack.
              </p>
            )}
            {verdictCode === 'could_not_verify' && !pack.registrationNumber && (
              <p className="tl-caption tl-text-muted tl-mt-1">
                Compare the NAFDAC registration number above against what is physically printed on your pack, then tap &ldquo;Edit details&rdquo; to enter the printed number.
              </p>
            )}
          </Surface>
        )}

        {/* Product Information Submitted / Scanned */}
        <Surface>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '8px',
            }}
          >
            <div className="tl-label-bold">Submitted / Scanned Pack Details</div>
            <button
              onClick={handleEditDetails}
              type="button"
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--tl-color-primary, #1e40af)',
                cursor: 'pointer',
                fontSize: '13px',
                fontWeight: 600,
                textDecoration: 'underline',
              }}
            >
              Edit details
            </button>
          </div>
          {pack.brand && <SpecRow term="Brand" value={pack.brand} />}
          {pack.productName && <SpecRow term="Product name" value={pack.productName} />}
          {pack.manufacturer && <SpecRow term="Manufacturer" value={pack.manufacturer} />}
          {pack.applicant && <SpecRow term="Applicant / Holder" value={pack.applicant} />}
          {effectiveCategory && <SpecRow term="Category" value={effectiveCategory.toUpperCase()} />}
          {pack.activeIngredients && <SpecRow term="Active ingredients" value={pack.activeIngredients} />}
          {pack.dosageForm && <SpecRow term="Dosage form" value={pack.dosageForm} />}
          {pack.medicineStrength && <SpecRow term="Strength" value={pack.medicineStrength} />}
          {pack.countryOfManufacture && (
            <SpecRow term="Country of manufacture" value={pack.countryOfManufacture} />
          )}
          {pack.batchNumber && <SpecRow term="Batch / code" value={pack.batchNumber} />}
          {pack.serialNumber && <SpecRow term="Serial number" value={pack.serialNumber} />}
          {pack.expiryDate && <SpecRow term="Expiry date" value={pack.expiryDate} />}
          {isNrnOnlyLookup && (
            <p className="tl-caption tl-text-muted tl-mt-1">
              You searched using only the NAFDAC number. Compare your pack against the Official NAFDAC Product Record above.
            </p>
          )}
        </Surface>

        {/* Packaging Consistency Comparison */}
        {structured && structured.consistencyChecks.length > 0 && (
          <Surface>
            <div className="tl-label-bold tl-mb-1">Packaging Consistency Check</div>
            <div className="tl-stack-tight" style={{ fontSize: '13px', lineHeight: '1.45' }}>
              {structured.consistencyChecks.map((item, idx) => {
                const badge = formatConsistencyBadge(item.status);
                return (
                  <div
                    key={`${item.field}-${idx}`}
                    style={{
                      padding: '8px 0',
                      borderBottom:
                        idx < structured.consistencyChecks.length - 1
                          ? '1px solid var(--tl-color-border-subtle, #e2e8f0)'
                          : 'none',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                        marginBottom: '2px',
                      }}
                    >
                      <strong>{item.label}</strong>
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 600,
                          padding: '2px 6px',
                          borderRadius: '4px',
                          color: badge.color,
                          backgroundColor: badge.bg,
                        }}
                      >
                        {badge.text}
                      </span>
                    </div>
                    <div className="tl-text-muted">{item.detail}</div>
                  </div>
                );
              })}
            </div>
          </Surface>
        )}

        {/* Batch & Expiry Observations */}
        {structured && structured.batchExpiryObservation.observations.length > 0 && (
          <Surface>
            <div className="tl-label-bold tl-mb-1">Batch &amp; Expiry Observations</div>
            <div className="tl-stack-tight" style={{ fontSize: '13px', lineHeight: '1.45' }}>
              {structured.batchExpiryObservation.observations.map((obs, idx) => (
                <div key={idx} className="tl-text-muted">
                  • {obs}
                </div>
              ))}
            </div>
          </Surface>
        )}

        {/* Barcode & Packaging Identifiers Card */}
        {(barcodeGtin || hasBarcodeInput) && (
          <Surface>
            <div className="tl-label-bold tl-mb-1">Barcode details read from the pack</div>
            {barcodeGtin && <SpecRow term="GTIN" value={barcodeGtin} />}
            {barcodeBatch && <SpecRow term="Batch / lot (barcode)" value={barcodeBatch} />}
            {barcodeExpiry && <SpecRow term="Expiry (barcode)" value={barcodeExpiry} />}
            {barcodeSerial && <SpecRow term="Serial number" value={barcodeSerial} />}
            {!barcodeGtin && hasBarcodeInput && (
              <p className="tl-body tl-mt-1">
                The barcode text provided could not be read as a valid GS1 code. No barcode check was completed.
              </p>
            )}
            <p className="tl-caption tl-text-muted tl-mt-1">
              TrueLabel only checked that the barcode is correctly formed. It did not look this barcode up in any GS1 or
              NAFDAC traceability system, so it does not show that the pack is registered or traceable, or verify its contents.
            </p>
          </Surface>
        )}

        {/* SMS Authentication Guidance Card */}
        {result.authenticationNotice && (
          <Surface>
            <div className="tl-label-bold tl-mb-1">
              SMS Authentication Service ({result.authenticationNotice.providerName})
            </div>
            <div className="tl-stack-tight" style={{ fontSize: '14px', lineHeight: '1.5' }}>
              <div>
                <span className="tl-text-muted">SMS Shortcode: </span>
                {result.authenticationNotice.shortcode ? (
                  <strong style={{ fontSize: '15px' }}>{result.authenticationNotice.shortcode}</strong>
                ) : (
                  <span>Check pack scratch sticker</span>
                )}
              </div>
              <div>
                <span className="tl-text-muted">Instructions: </span>
                <span>{result.authenticationNotice.instructions}</span>
              </div>
              <div
                className="tl-callout tl-callout-info"
                style={{
                  marginTop: '8px',
                  fontSize: '12px',
                  backgroundColor: 'var(--tl-color-neutral-bg, #f8fafc)',
                  borderColor: 'var(--tl-color-border-subtle, #cbd5e1)',
                  padding: '8px 12px',
                  borderWidth: '1px',
                  borderStyle: 'solid',
                  borderRadius: '4px',
                }}
              >
                <strong>Verification Notice: </strong>
                <span>{result.authenticationNotice.disclaimer}</span>
              </div>
            </div>
          </Surface>
        )}

        {/* Verbatim Directions & Mandatory Pharmacist Notice for Medicines */}
        {effectiveCategory === 'medicine' && (
          <>
            {pack.directions && (
              <Surface>
                <div className="tl-label-bold">Verbatim Printed Directions</div>
                <p className="tl-body tl-mt-1" style={{ whiteSpace: 'pre-line' }}>
                  {pack.directions}
                </p>
              </Surface>
            )}
            <div className="tl-caveat">
              <strong>Mandatory pharmacist notice:</strong> For questions about how to use this medicine, ask a licensed pharmacist or doctor. Do not rely on this app to change the directions on the pack.
            </div>
          </>
        )}

        {/* Recall Details for Safety Alert */}
        {isAlert && result.matchedAlert && (
          <Surface>
            <div className="tl-label-bold tl-mb-1">NAFDAC Safety Alert / Recall</div>
            <SpecRow term="Alert Reference" value={result.matchedAlert.alertNumber || 'Official Recall Alert'} />
            <SpecRow term="Recall Title" value={result.matchedAlert.title || 'Contaminated Product Warning'} />
            <SpecRow
              term="Matched evidence"
              value={`${result.matchedAlert.matchedField === 'batch_number' ? 'Batch number' : 'Product name'}: ${result.matchedAlert.matchedValue}`}
            />
          </Surface>
        )}

        {/* Discrepancy Details for Discrepancy Verdict */}
        {isDiscrepancy && result.discrepancies && result.discrepancies.length > 0 && (
          <Surface>
            <div className="tl-label-bold tl-mb-1">Discrepancy Details</div>
            {result.discrepancies.map((disc, idx) => (
              <SpecRow key={idx} term={`Detail ${idx + 1}`} value={disc} />
            ))}
          </Surface>
        )}

        {/* Consumer Advisories */}
        {result.flags && result.flags.length > 0 && (
          <div className="tl-stack-tight">
            {result.flags.includes('ALERT_ON_BRAND') && (
              <div className="tl-callout tl-callout-warning" style={{ fontSize: '13px' }}>
                <FlagIcon size={18} className="tl-mr-1" />
                <strong>Brand Advisory:</strong> A public NAFDAC alert mentions this brand, but this specific product name or batch was not identified as contaminated or recalled.
              </div>
            )}
            {result.flags.includes('LOOKALIKE_NAME') && (
              <div className="tl-callout tl-callout-warning" style={{ fontSize: '13px' }}>
                <FlagIcon size={18} className="tl-mr-1" />
                <strong>Lookalike Warning:</strong> Printed brand name closely resembles a registered brand name with slight spelling differences.
              </div>
            )}
            {result.flags.includes('EXPIRED_PRODUCT') && (
              <div className="tl-callout tl-callout-danger" style={{ fontSize: '13px' }}>
                <strong>Product Expired:</strong> Printed expiry date has passed. Do not consume or use expired products.
              </div>
            )}
            {result.flags.includes('DATE_ISSUE') && (
              <div className="tl-callout tl-callout-warning" style={{ fontSize: '13px' }}>
                <strong>Date Warning:</strong> The printed manufacture or expiry date appears inconsistent.
              </div>
            )}
          </div>
        )}

        {/* Sources Consulted & Last Verification Timestamp */}
        {structured && structured.sourcesConsulted.length > 0 && (
          <Surface>
            <div className="tl-label-bold tl-mb-1">Sources Consulted</div>
            <div className="tl-stack-tight" style={{ fontSize: '13px', lineHeight: '1.45' }}>
              {structured.sourcesConsulted.map((src, idx) => (
                <div
                  key={`${src.sourceId}-${idx}`}
                  style={{
                    padding: '6px 0',
                    borderBottom:
                      idx < structured.sourcesConsulted.length - 1
                        ? '1px solid var(--tl-color-border-subtle, #e2e8f0)'
                        : 'none',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                    <strong>{src.sourceName}</strong>
                    <span className="tl-text-muted">{formatSourceStatus(src.availabilityStatus)}</span>
                  </div>
                  <div className="tl-caption tl-text-muted">
                    Checked {new Date(src.checkedAt).toLocaleString()}
                    {src.recordReference ? ` · Ref: ${src.recordReference}` : ''}
                    {src.errorMessage ? ` · ${src.errorMessage}` : ''}
                  </div>
                </div>
              ))}
            </div>
          </Surface>
        )}

        {/* Honest Official Source Reference */}
        <div className="tl-caption tl-text-muted" style={{ textAlign: 'center', margin: '8px 0' }}>
          Checked automatically inside TrueLabel against available official NAFDAC records and public safety alerts.
        </div>

        {/* Exactly Two Primary Footer Actions */}
        <Stack gap="tight" className="tl-mt-2">
          <Button variant="primary" fullWidth onClick={handleCheckAnother}>
            Check Another Product
          </Button>

          <Button variant="secondary" fullWidth onClick={handleClose}>
            Close
          </Button>
        </Stack>
      </Stack>
    </AppShell>
  );
}
