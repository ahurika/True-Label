'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell, Stack } from '@/components/layout';
import { Button } from '@/components/ui';
import { PackCamera } from '@/components/camera';
import { setPackSession } from '@/lib/session/pack-store';

/**
 * Screen B03: Frame the packaging
 * Multi-slot camera and upload experience (Front, Back, Batch).
 * Real-time client-side compression (<500 KB target, 1600px long edge).
 */
export default function ScanCapturePage() {
  const router = useRouter();
  const [isProcessing, setIsProcessing] = useState(false);

  const handleCaptureComplete = (images: {
    front: string;
    back?: string;
    batch?: string;
    detectedBarcode?: string;
  }) => {
    setIsProcessing(true);
    const additionals: string[] = [];
    if (images.back) additionals.push(images.back);
    if (images.batch) additionals.push(images.batch);

    // Save real captured photos into ephemeral pack session
    setPackSession({
      capturedPreviewUrl: images.front,
      additionalImages: additionals,
      barcodeData: images.detectedBarcode || '',
      hasActiveScan: true,
      isNumberConfirmed: false,
      isIdentityConfirmed: false,
      isStrengthConfirmed: false,
      verdictResult: null,
    });

    // Navigate directly to automatic reading and verification
    router.push('/scan/reading');
  };

  return (
    <AppShell
      hideNav={true}
      headerProps={{
        title: 'Scan a product',
        backHref: '/',
      }}
    >
      <Stack gap="default" className="tl-mt-2">
        <div className="tl-caption tl-text-muted">Quick Scan · Camera &amp; Barcode</div>

        <div>
          <h1 className="tl-title-1">Point at the pack</h1>
          <p className="tl-body tl-text-muted tl-mt-1">
            Capture the NAFDAC number, barcode, serial number, or product label. Verification runs automatically as soon as you snap or upload.
          </p>
        </div>

        {/* Real Multi-Slot Camera Viewfinder */}
        <PackCamera onCaptureComplete={handleCaptureComplete} isProcessing={isProcessing} />

        <div className="tl-divider" />

        <Stack gap="tight">
          <Link href="/review/enter" className="tl-w-full">
            <Button variant="ghost" fullWidth disabled={isProcessing}>
              Type details manually instead
            </Button>
          </Link>
          <Link href="/help" className="tl-w-full">
            <Button variant="ghost" fullWidth disabled={isProcessing}>
              Photo &amp; lighting guidance
            </Button>
          </Link>
        </Stack>
      </Stack>
    </AppShell>
  );
}
