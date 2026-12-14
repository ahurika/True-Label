'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell, Stack } from '@/components/layout';
import { Button } from '@/components/ui';
import { FormField, RegistrationNumberInput, TextInput } from '@/components/forms';
import { getPackSession, setPackSession } from '@/lib/session/pack-store';
import { ProductCategory } from '@/domain/types';

/**
 * Screen C05: Enter packaging details manually (PRD v4.0 & Consumer Overhaul)
 * Allows flexible searching by product name, manufacturer/applicant, NAFDAC number,
 * batch/lot, or MAS scratch PIN.
 * No mandatory NAFDAC number gate.
 * Directly triggers verification and navigates straight to /result.
 */
export default function EnterDetailsPage() {
  const router = useRouter();

  const [regNo, setRegNo] = useState('');
  const [brand, setBrand] = useState('');
  const [product, setProduct] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [batch, setBatch] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [category, setCategory] = useState<ProductCategory>('medicine');
  const [medicineStrength, setMedicineStrength] = useState('');
  const [scratchCode, setScratchCode] = useState('');
  const [barcodeData, setBarcodeData] = useState('');
  const [masProvider, setMasProvider] = useState<
    'unknown' | 'sproxil' | 'mpedigree' | 'pharmasecure' | 'savante' | 'kezzler'
  >('unknown');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    const session = getPackSession();
    if (session.hasActiveScan) {
      if (session.registrationNumber) setRegNo(session.registrationNumber);
      if (session.brand) setBrand(session.brand);
      if (session.productName) setProduct(session.productName);
      if (session.manufacturer) setManufacturer(session.manufacturer);
      if (session.batchNumber) setBatch(session.batchNumber);
      if (session.expiryDate) setExpiryDate(session.expiryDate);
      if (session.category) setCategory(session.category);
      if (session.medicineStrength) setMedicineStrength(session.medicineStrength);
      if (session.barcodeData) setBarcodeData(session.barcodeData);
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    const trimmedRegNo = regNo.trim().toUpperCase();
    const trimmedBrand = brand.trim();
    const trimmedProduct = product.trim();
    const trimmedManufacturer = manufacturer.trim();
    const trimmedBatch = batch.trim();
    const trimmedExpiry = expiryDate.trim();
    const trimmedStrength = medicineStrength.trim();
    const trimmedScratch = scratchCode.trim();

    // Verify at least one meaningful search term is provided
    if (
      !trimmedRegNo &&
      !trimmedProduct &&
      !trimmedBrand &&
      !trimmedManufacturer &&
      !trimmedScratch
    ) {
      setErrorMessage(
        'Please enter a product name, brand, manufacturer, or NAFDAC registration number to verify.'
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const isNameSearch = !trimmedRegNo;
      const currentSession = getPackSession();

      // Update session with entered data
      setPackSession({
        registrationNumber: trimmedRegNo,
        brand: trimmedBrand,
        productName: trimmedProduct,
        manufacturer: trimmedManufacturer,
        batchNumber: trimmedBatch,
        expiryDate: trimmedExpiry,
        category,
        medicineStrength: trimmedStrength,
        barcodeData: barcodeData.trim(),
        hasActiveScan: true,
        isManuallyEntered: true,
        isNumberConfirmed: Boolean(trimmedRegNo),
        isIdentityConfirmed: Boolean(trimmedProduct || trimmedBrand),
        isStrengthConfirmed: Boolean(trimmedStrength),
        verdictResult: null,
      });

      // Execute verification query
      const response = await fetch('/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scanId: currentSession.scanId,
          registrationNumber: trimmedRegNo,
          isNumberConfirmedByUser: Boolean(trimmedRegNo),
          brand: trimmedBrand,
          productName: trimmedProduct,
          manufacturer: trimmedManufacturer,
          applicant: currentSession.applicant || undefined,
          activeIngredients: currentSession.activeIngredients || undefined,
          dosageForm: currentSession.dosageForm || undefined,
          countryOfManufacture: currentSession.countryOfManufacture || undefined,
          isIdentityConfirmedByUser: Boolean(trimmedProduct || trimmedBrand),
          category,
          medicineStrength: trimmedStrength,
          isStrengthConfirmedByUser: Boolean(trimmedStrength),
          batchNumber: trimmedBatch,
          manufactureDate: currentSession.manufactureDate || undefined,
          expiryDate: trimmedExpiry,
          serialNumber: currentSession.serialNumber || undefined,
          barcodeData: barcodeData.trim(),
          authenticationCode: category === 'medicine' ? trimmedScratch : undefined,
          masProvider: category === 'medicine' && masProvider !== 'unknown' ? masProvider : undefined,
          isManuallyEntered: true,
          isNameSearch,
          allowAutomatedScan: true,
          preferConsumerVerdicts: true,
        }),
      });

      const data = await response.json();
      if (response.ok && data.success && data.result) {
        const traceParsed = data.result?.evidence?.traceabilityResult?.parsedData;
        setPackSession({
          verdictResult: data.result,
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

      router.push('/result');
    } catch (err: unknown) {
      console.error('[EnterDetailsPage] Submission error:', err);
      // Even if network fails, route to result to show honest service unavailable state
      router.push('/result');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AppShell
      headerProps={{
        title: 'Type printed details',
        backHref: '/',
      }}
    >
      <form onSubmit={handleSubmit}>
        <Stack gap="default" className="tl-mt-2">
          <div className="tl-caption tl-text-muted">Direct Packaging Verification</div>

          <div>
            <h1 className="tl-title-1">Enter product details</h1>
            <p className="tl-body tl-text-muted tl-mt-1">
              Search by product name, manufacturer, printed NAFDAC number, or scratch PIN.
            </p>
          </div>

          {errorMessage && (
            <div
              className="tl-surface"
              style={{
                borderColor: 'var(--tl-color-negative-border, #fca5a5)',
                backgroundColor: 'var(--tl-color-negative-bg, #fef2f2)',
                color: 'var(--tl-color-negative-text, #991b1b)',
                padding: '12px 16px',
              }}
            >
              {errorMessage}
            </div>
          )}

          <FormField
            label="Product Category"
            hint="Select the category that matches this pack"
            htmlFor="category"
          >
            <select
              id="category"
              value={category}
              onChange={(e) => setCategory(e.target.value as ProductCategory)}
              className="tl-input"
              style={{ width: '100%', height: '44px', padding: '0 12px' }}
            >
              <option value="medicine">Medicine (Pharmaceuticals / Drugs)</option>
              <option value="food">Packaged Food</option>
              <option value="beverage">Beverage &amp; Drinks</option>
              <option value="water">Bottled / Sachet Water</option>
              <option value="cosmetic">Cosmetics &amp; Skincare</option>
              <option value="toothpaste">Toothpaste &amp; Oral Hygiene</option>
              <option value="household">Household Chemical / Cleaning (Alert check only)</option>
              <option value="other">Other Commercial Pack</option>
            </select>
          </FormField>

          <FormField
            label="Product Name"
            hint="Name of the product printed on the packaging (e.g. Paracetamol 500mg, Semovita)"
            htmlFor="product"
          >
            <TextInput
              id="product"
              value={product}
              onChange={(e) => setProduct(e.target.value)}
              placeholder="e.g. Paracetamol Tablets 500mg"
            />
          </FormField>

          <FormField
            label="Brand Name (Optional)"
            hint="The brand or trademark on the front of the pack"
            htmlFor="brand"
          >
            <TextInput
              id="brand"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              placeholder="e.g. Emzor, Golden Penny, Chi"
            />
          </FormField>

          <FormField
            label="Manufacturer or Applicant (Optional)"
            hint="Name of the pharmaceutical company or manufacturing plant"
            htmlFor="manufacturer"
          >
            <TextInput
              id="manufacturer"
              value={manufacturer}
              onChange={(e) => setManufacturer(e.target.value)}
              placeholder="e.g. Emzor Pharmaceutical Industries Ltd"
            />
          </FormField>

          <FormField
            label="NAFDAC Registration Number (Optional)"
            hint="Printed registration number (e.g. 04-0411, A0-1234, 01-0812)"
            htmlFor="regNo"
          >
            <RegistrationNumberInput
              id="regNo"
              value={regNo}
              onChange={(e) => setRegNo(e.target.value.toUpperCase())}
              placeholder="e.g. 04-0411 (leave blank if unreadable)"
            />
          </FormField>

          {category === 'medicine' && (
            <FormField
              label="Medicine Strength (Optional)"
              hint="Active strength printed on the carton or blister pack"
              htmlFor="strength"
            >
              <TextInput
                id="strength"
                value={medicineStrength}
                onChange={(e) => setMedicineStrength(e.target.value)}
                placeholder="e.g. 500mg, 20mg/120mg"
              />
            </FormField>
          )}

          <FormField
            label="Batch or Lot Number (Optional)"
            hint="Printed manufacturing batch code (used to check public recall notices)"
            htmlFor="batch"
          >
            <TextInput
              id="batch"
              value={batch}
              onChange={(e) => setBatch(e.target.value)}
              placeholder="e.g. B2024-X9, EMZ-9988"
            />
          </FormField>

          <FormField
            label="GS1 Barcode / DataMatrix (Optional)"
            hint="Printed 13/14-digit GTIN or full barcode text (e.g. 06151100000002)"
            htmlFor="barcodeData"
          >
            <TextInput
              id="barcodeData"
              value={barcodeData}
              onChange={(e) => setBarcodeData(e.target.value)}
              placeholder="e.g. 06151100000002 or (01)..."
            />
          </FormField>

          {category === 'medicine' && (
            <>
              <FormField
                label="MAS Scratch Code / PIN (Optional)"
                hint="If this medicine has a NAFDAC scratch-off security label, enter the PIN"
                htmlFor="scratchCode"
              >
                <TextInput
                  id="scratchCode"
                  value={scratchCode}
                  onChange={(e) => setScratchCode(e.target.value)}
                  placeholder="e.g. 12-digit scratch PIN"
                />
              </FormField>

              {scratchCode.trim() && (
                <FormField
                  label="MAS Provider on Pack (Optional)"
                  hint="Select the provider printed next to the scratch sticker"
                  htmlFor="masProvider"
                >
                  <select
                    id="masProvider"
                    value={masProvider}
                    onChange={(e) =>
                      setMasProvider(
                        e.target.value as
                          | 'unknown'
                          | 'sproxil'
                          | 'mpedigree'
                          | 'pharmasecure'
                          | 'savante'
                          | 'kezzler'
                      )
                    }
                    className="tl-input"
                    style={{ width: '100%', height: '44px', padding: '0 12px' }}
                  >
                    <option value="unknown">Auto-detect from pack (Recommended)</option>
                    <option value="sproxil">Sproxil (Shortcode: 38353)</option>
                    <option value="mpedigree">mPedigree (Shortcode: 1393)</option>
                    <option value="pharmasecure">PharmaSecure (Shortcode: 38351)</option>
                    <option value="savante">Savanté (Shortcode: 38120)</option>
                    <option value="kezzler">Kezzler / UBQ-t (Shortcode: 20966)</option>
                  </select>
                </FormField>
              )}
            </>
          )}

          <FormField
            label="Expiry Date (Optional)"
            hint="Printed expiration date on the packaging"
            htmlFor="expiry"
          >
            <TextInput
              id="expiry"
              type="text"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              placeholder="e.g. 2027-12-31 or 12/2027"
            />
          </FormField>

          <div className="tl-mt-3">
            <Button
              type="submit"
              variant="primary"
              fullWidth
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Verifying Records...' : 'Verify Product'}
            </Button>
          </div>
        </Stack>
      </form>
    </AppShell>
  );
}
