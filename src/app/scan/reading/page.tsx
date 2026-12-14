'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell, Stack } from '@/components/layout';
import { Button, Surface } from '@/components/ui';
import { LoadingIndicator, StageProgress } from '@/components/feedback';
import { getPackSession, setPackSession } from '@/lib/session/pack-store';

/**
 * Screen B12: Reading the pack & Automatic Verification Flow
 * Performs automatic OCR text extraction, immediately queries verification providers,
 * calculates the deterministic verdict, and routes directly to /result.
 * Zero mandatory confirmation hops on the standard consumer scanning journey.
 */
export default function ReadingPackPage() {
  const router = useRouter();
  const [currentStage, setCurrentStage] = useState<number>(1);
  const [stageDescription, setStageDescription] = useState<string>(
    'Preparing packaging image for secure reading...'
  );
  const [scanError, setScanError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function executeExtractionAndVerification() {
      const session = getPackSession();
      const previewUrl = session.capturedPreviewUrl;

      if (!previewUrl) {
        // No photo in session, route back to camera capture
        router.replace('/scan/capture');
        return;
      }

      try {
        let imageBase64 = previewUrl;
        if (previewUrl.includes(',')) {
          imageBase64 = previewUrl.split(',')[1] || '';
        }

        // Stage 2: Packaging text extraction (no artificial waiting delays)
        if (isMounted) {
          setCurrentStage(2);
          setStageDescription('Reading printed NAFDAC numbers, barcodes, serials, and brand details...');
        }

        const scanResponse = await fetch('/api/scans', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64,
            additionalImages: session.additionalImages || [],
            consentGranted: true,
          }),
        });

        const scanData = await scanResponse.json();

        if (!scanResponse.ok || !scanData.success || !scanData.data) {
          const msg =
            scanData?.message ||
            'Could not read the packaging photo automatically. You can retake the photo or type printed details manually.';
          if (isMounted) {
            setScanError(msg);
          }
          return;
        }

        const ext = scanData.data;

        const regNo = ext.registrationNumber || '';
        const brand = ext.brandName || '';
        const productName = ext.productName || ext.brandName || '';
        const manufacturer = ext.manufacturer || '';
        const applicant = ext.applicant || '';
        const countryOfManufacture = ext.countryOfManufacture || '';
        const category = ext.category || 'other';
        const medicineStrength = ext.strength || '';
        const batchNumber = ext.batchNumber || '';
        const manufactureDate = ext.manufactureDate || '';
        const expiryDate = ext.expiryDate || '';
        const dosageForm = ext.dosageForm || '';
        const activeIngredients = ext.activeIngredients || '';
        const serialNumber = ext.serialNumber || '';
        const barcodeData = ext.barcodeData || session.barcodeData || '';

        if (!regNo && !brand && !productName && !barcodeData) {
          if (isMounted) {
            setScanError(
              'No registration number, brand, barcode, or product name could be read from this image. Please take a clearer photo of the front label or type the details manually.'
            );
          }
          return;
        }

        // Stage 3: Verification against official sources
        if (isMounted) {
          setCurrentStage(3);
          setStageDescription('Checking official NAFDAC records and public safety alerts...');
        }

        // Save scanned details to session
        setPackSession({
          scanId: scanData.scanId,
          registrationNumber: regNo,
          brand,
          productName,
          manufacturer,
          applicant,
          countryOfManufacture,
          batchNumber,
          manufactureDate,
          expiryDate,
          category,
          medicineStrength,
          dosageForm,
          activeIngredients,
          directions: ext.printedDirections || '',
          hasActiveScan: true,
          isManuallyEntered: false,
          isNumberConfirmed: Boolean(regNo),
          isIdentityConfirmed: true,
          isStrengthConfirmed: Boolean(medicineStrength),
          barcodeData,
          serialNumber,
          ocrConfidence: typeof ext.confidenceScore === 'number' ? ext.confidenceScore : undefined,
          verdictResult: null,
        });

        // Automatically query verification engine
        try {
          const verifyResponse = await fetch('/api/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              scanId: scanData.scanId,
              registrationNumber: regNo,
              isNumberConfirmedByUser: Boolean(regNo),
              brand,
              productName,
              manufacturer,
              applicant,
              activeIngredients,
              dosageForm,
              countryOfManufacture,
              isIdentityConfirmedByUser: true,
              category,
              medicineStrength,
              isStrengthConfirmedByUser: Boolean(medicineStrength),
              batchNumber,
              manufactureDate,
              expiryDate,
              serialNumber,
              barcodeData,
              packText: [brand, productName, manufacturer, applicant, ext.printedDirections, serialNumber]
                .filter(Boolean)
                .join(' '),
              allowAutomatedScan: true,
              preferConsumerVerdicts: true,
              isNameSearch: !regNo && Boolean(productName || brand),
            }),
          });

          const verifyData = await verifyResponse.json();
          if (verifyResponse.ok && verifyData.success && verifyData.result) {
            const traceParsed = verifyData.result?.evidence?.traceabilityResult?.parsedData;
            setPackSession({
              verdictResult: verifyData.result,
              ...(traceParsed
                ? {
                    parsedGtin: traceParsed.gtin,
                    parsedBatch: traceParsed.batchNumber,
                    parsedExpiry: traceParsed.expiryDate,
                    parsedSerial: traceParsed.serialNumber,
                  }
                : {}),
            });
          }
        } catch (verifyErr) {
          console.warn('[ReadingPackPage] Auto-verify error:', verifyErr);
        }

        // Direct navigation to Result Page
        if (isMounted) {
          router.replace('/result');
        }
      } catch (err) {
        console.error('[ReadingPackPage] Extraction failure:', err);
        if (isMounted) {
          router.replace('/review/enter');
        }
      }
    }

    executeExtractionAndVerification();

    return () => {
      isMounted = false;
    };
  }, [router]);

  return (
    <AppShell
      headerProps={{
        title: 'Reading pack',
        backHref: '/scan/capture',
      }}
    >
      <Stack gap="loose" className="tl-mt-2">
        <div className="tl-caption tl-text-muted">Automated Packaging Check</div>

        {scanError ? (
          <Stack gap="default">
            <div>
              <h1 className="tl-title-1">Could not read the pack automatically</h1>
              <p className="tl-body tl-text-muted tl-mt-1">{scanError}</p>
            </div>
            <Surface>
              <div className="tl-label-bold">Enter details manually or try again</div>
              <p className="tl-caption tl-text-muted tl-mt-1">
                You can type the product name, brand, or NAFDAC registration number printed on the packaging to run the same official verification check.
              </p>
            </Surface>
            <Stack gap="tight">
              <Link href="/review/enter" className="tl-w-full">
                <Button variant="primary" fullWidth>
                  Enter details manually
                </Button>
              </Link>
              <Link href="/scan/capture" className="tl-w-full">
                <Button variant="secondary" fullWidth>
                  Retake photo
                </Button>
              </Link>
            </Stack>
          </Stack>
        ) : (
          <>
            <div>
              <h1 className="tl-title-1">Verifying packaging</h1>
              <p className="tl-body tl-text-muted tl-mt-1">{stageDescription}</p>
            </div>

            <StageProgress
              stages={[
                {
                  id: 'stage-1',
                  label: '1. Prepare image',
                  state: currentStage === 1 ? 'current' : currentStage > 1 ? 'done' : 'pending',
                },
                {
                  id: 'stage-2',
                  label: '2. Read printed details',
                  state: currentStage === 2 ? 'current' : currentStage > 2 ? 'done' : 'pending',
                },
                {
                  id: 'stage-3',
                  label: '3. Check official records',
                  state: currentStage === 3 ? 'current' : 'pending',
                },
              ]}
            />

            <div
              className="tl-surface"
              style={{
                padding: '48px 24px',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <LoadingIndicator
                text={
                  currentStage === 1
                    ? 'Scanning photo...'
                    : currentStage === 2
                    ? 'Reading printed details...'
                    : 'Checking official records...'
                }
                subtext="Comparing printed registration numbers and batch details against official NAFDAC records."
              />
            </div>
          </>
        )}
      </Stack>
    </AppShell>
  );
}
