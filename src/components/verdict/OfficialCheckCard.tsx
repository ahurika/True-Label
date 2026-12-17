'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Surface, Button } from '@/components/ui';
import { FormField, TextInput } from '@/components/forms';
import { ProductCategory } from '@/domain/types';
import { getOfficialRegisterForCategory } from '@/data/officialSources';
import {
  OfficialCheckInput,
  OfficialCheckInputSchema,
  OfficialCheckOutcome,
  OfficialRecordStatusInput,
  OfficialRegisterId,
} from '@/domain/official-check';

export interface OfficialCheckCardProps {
  registrationNumber: string;
  category: ProductCategory;
  onSubmitOfficialCheck: (input: OfficialCheckInput) => Promise<void> | void;
  onEvent?: (type: 'official_check_opened' | 'official_result_entered') => void;
  isSubmitting?: boolean;
  /** Render the primary filled 64 px button on Step 2 (keeps one filled button per screen). */
  usePrimaryAction?: boolean;
}

type CheckStep = 1 | 2 | 3;

function getStepStorageKey(regNo: string): string {
  return `tl_official_check_step:${regNo.trim().toUpperCase() || 'unknown'}`;
}

export const OfficialCheckCard: React.FC<OfficialCheckCardProps> = ({
  registrationNumber,
  category,
  onSubmitOfficialCheck,
  onEvent,
  isSubmitting = false,
  usePrimaryAction = true,
}) => {
  const registerInfo = getOfficialRegisterForCategory(category);
  const regNoClean = registrationNumber.trim().toUpperCase();
  const sheetTitleId = useId();
  const selectableNumberRef = useRef<HTMLDivElement>(null);

  const [step, setStep] = useState<CheckStep>(1);
  const [copied, setCopied] = useState(false);
  const [copyFallbackVisible, setCopyFallbackVisible] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [showOptionalFields, setShowOptionalFields] = useState(false);

  // Entry sheet form state — strictly separated by register (NAPAMS vs Greenbook)
  const [outcome, setOutcome] = useState<OfficialCheckOutcome>('found');
  const [registerSearched, setRegisterSearched] = useState<OfficialRegisterId>(
    registerInfo?.expectedRegister || (category === 'medicine' ? 'greenbook' : 'napams')
  );
  const [productName, setProductName] = useState('');
  // NAPAMS-specific fields
  const [manufacturer, setManufacturer] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [productSource, setProductSource] = useState('');
  // Greenbook-specific fields
  const [applicant, setApplicant] = useState('');
  const [status, setStatus] = useState<OfficialRecordStatusInput>('active');
  const [dosageForm, setDosageForm] = useState('');
  const [roa, setRoa] = useState('');
  const [strength, setStrength] = useState('');
  // Shared optional fields with register-specific labels
  const [productCategory, setProductCategory] = useState('');
  const [dateApproved, setDateApproved] = useState('');
  const [activeIngredient, setActiveIngredient] = useState('');

  const [exactNumberConfirmed, setExactNumberConfirmed] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    setRegisterSearched(
      registerInfo?.expectedRegister || (category === 'medicine' ? 'greenbook' : 'napams')
    );
  }, [category, registerInfo?.expectedRegister]);

  // Restore step progress across page reloads
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = window.sessionStorage.getItem(getStepStorageKey(regNoClean));
      if (saved === '1' || saved === '2' || saved === '3') {
        setStep(Number(saved) as CheckStep);
      }
    } catch {
      // sessionStorage unavailable
    }
  }, [regNoClean]);

  const updateStep = (next: CheckStep) => {
    setStep(next);
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(getStepStorageKey(regNoClean), String(next));
      } catch {
        // ignore storage failures
      }
    }
  };

  if (!registerInfo || !registerInfo.source.url || !regNoClean) {
    return null;
  }

  const { source, expectedRegister } = registerInfo;
  const openButtonLabel =
    expectedRegister === 'greenbook'
      ? 'Open the NAFDAC Greenbook'
      : "Open NAFDAC's register";
  const openAccessibleLabel = `${openButtonLabel}, opens in a new tab`;

  const handleCopyNumber = async () => {
    setCopyFallbackVisible(false);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(regNoClean);
        setCopied(true);
        updateStep(step < 2 ? 2 : step);
        return;
      }
      throw new Error('Clipboard API unavailable');
    } catch {
      if (selectableNumberRef.current && typeof window !== 'undefined') {
        const selection = window.getSelection();
        if (selection) {
          const range = document.createRange();
          range.selectNodeContents(selectableNumberRef.current);
          selection.removeAllRanges();
          selection.addRange(range);
        }
      }
      setCopyFallbackVisible(true);
      updateStep(step < 2 ? 2 : step);
    }
  };

  const handleOpenRegister = () => {
    updateStep(3);
    onEvent?.('official_check_opened');
  };

  const handleSheetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    const isNapams = registerSearched === 'napams';

    const payload: OfficialCheckInput = {
      outcome,
      registerSearched,
      productName: outcome === 'found' ? productName.trim() : undefined,
      manufacturer:
        outcome === 'found' && isNapams && manufacturer.trim()
          ? manufacturer.trim()
          : undefined,
      applicant:
        outcome === 'found' && !isNapams && applicant.trim()
          ? applicant.trim()
          : undefined,
      productCategory:
        outcome === 'found' && productCategory.trim() ? productCategory.trim() : undefined,
      productSource:
        outcome === 'found' && isNapams && productSource.trim()
          ? productSource.trim()
          : undefined,
      dateApproved:
        outcome === 'found' && dateApproved.trim() ? dateApproved.trim() : undefined,
      expiresOn:
        outcome === 'found' && isNapams && expiresOn.trim() ? expiresOn.trim() : undefined,
      activeIngredient:
        outcome === 'found' && activeIngredient.trim() ? activeIngredient.trim() : undefined,
      dosageForm:
        outcome === 'found' && !isNapams && dosageForm.trim() ? dosageForm.trim() : undefined,
      roa: outcome === 'found' && !isNapams && roa.trim() ? roa.trim() : undefined,
      strength:
        outcome === 'found' && !isNapams && strength.trim() ? strength.trim() : undefined,
      status: outcome === 'found' && !isNapams ? status : undefined,
      exactNumberConfirmed: outcome === 'not_found' ? exactNumberConfirmed : undefined,
      enteredAt: new Date().toISOString(),
    };

    const validated = OfficialCheckInputSchema.safeParse(payload);
    if (!validated.success) {
      setFormError(validated.error.issues[0]?.message || 'Check your entries and try again.');
      return;
    }

    onEvent?.('official_result_entered');
    await onSubmitOfficialCheck(validated.data);
    setSheetOpen(false);
  };

  const step2Filled = usePrimaryAction && !sheetOpen;

  return (
    <Surface data-testid="official-check-card">
      <div className="tl-stack-tight" style={{ gap: 'var(--space-2)' }}>
        <div>
          <h2 className="tl-label-bold" style={{ margin: 0 }}>
            Check it on NAFDAC
          </h2>
          <p className="tl-caption tl-text-muted tl-mt-1">
            NAFDAC&apos;s own register can answer this. It takes about a minute.
          </p>
        </div>

        <div
          ref={selectableNumberRef}
          tabIndex={0}
          aria-label={`Registration number to copy: ${regNoClean}`}
          style={{
            padding: 'var(--space-1) var(--space-2)',
            borderRadius: 'var(--radius-control)',
            border: '1px solid var(--color-border)',
            backgroundColor: 'var(--color-surface-sunken)',
            fontWeight: 700,
            fontSize: 'var(--text-label-bold)',
            letterSpacing: '0.04em',
            textAlign: 'center',
            userSelect: 'all',
          }}
        >
          {regNoClean}
        </div>

        {copied && !copyFallbackVisible && (
          <p className="tl-caption" role="status">
            Number copied
          </p>
        )}

        {copyFallbackVisible && (
          <p className="tl-caption" role="status">
            Press and hold to copy the number above, then paste it into NAFDAC&apos;s search box.
          </p>
        )}

        <ol
          style={{
            listStylePosition: 'inside',
            padding: 0,
            margin: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-2)',
          }}
        >
          <li>
            <span className="tl-caption tl-text-muted">Copy the number</span>
            <div style={{ marginTop: 'var(--space-1)' }}>
              <Button
                type="button"
                variant="secondary"
                fullWidth
                onClick={handleCopyNumber}
              >
                Copy {regNoClean}
              </Button>
            </div>
          </li>

          <li>
            <span className="tl-caption tl-text-muted">{source.helperText}</span>
            <div style={{ marginTop: 'var(--space-1)' }}>
              <a
                href={source.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleOpenRegister}
                aria-label={openAccessibleLabel}
                className={`tl-btn ${step2Filled ? 'tl-btn-primary' : 'tl-btn-secondary'} tl-w-full`}
                style={{
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  minHeight: 'var(--size-target-lg)',
                }}
              >
                {openButtonLabel}
              </a>
            </div>
          </li>

          <li>
            <span className="tl-caption tl-text-muted">Tell us what NAFDAC showed</span>
            <div style={{ marginTop: 'var(--space-1)' }}>
              <Button
                type="button"
                variant="secondary"
                fullWidth
                onClick={() => setSheetOpen(true)}
                aria-expanded={sheetOpen}
              >
                I have the result
              </Button>
            </div>
          </li>
        </ol>

        <div className="tl-caption tl-text-muted">
          Step {step} of 3 · You paste or type the number on NAFDAC&apos;s site yourself.
        </div>
      </div>

      {sheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={sheetTitleId}
          style={{
            marginTop: 'var(--space-2)',
            padding: 'var(--space-2)',
            borderRadius: 'var(--radius-card)',
            border: '2px solid var(--color-border-strong)',
            backgroundColor: 'var(--color-page)',
          }}
        >
          <form onSubmit={handleSheetSubmit} className="tl-stack-tight" style={{ gap: 'var(--space-2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-1)' }}>
              <h3 id={sheetTitleId} className="tl-label-bold" style={{ margin: 0 }}>
                What did NAFDAC show?
              </h3>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="tl-btn tl-btn-ghost"
                style={{ minHeight: 'var(--size-target)', minWidth: 'var(--size-target)', padding: '0 var(--space-1)' }}
                aria-label="Close NAFDAC result form"
              >
                Close
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                style={{
                  padding: 'var(--space-1) var(--space-2)',
                  borderRadius: 'var(--radius-control)',
                  border: '1px solid var(--color-verdict-status-3-border)',
                  backgroundColor: 'var(--color-verdict-status-3-bg)',
                  color: 'var(--color-verdict-status-3-text)',
                  fontSize: 'var(--text-caption)',
                }}
              >
                {formError}
              </div>
            )}

            <FormField
              label="Which NAFDAC register did you search?"
              hint={
                expectedRegister === 'greenbook'
                  ? 'Medicines belong on NAFDAC Greenbook.'
                  : 'Food, drinks and non-drug items belong on the NAFDAC register (NAPAMS).'
              }
              htmlFor="official-register-select"
            >
              <select
                id="official-register-select"
                value={registerSearched}
                onChange={(e) => setRegisterSearched(e.target.value as OfficialRegisterId)}
                className="tl-input"
                style={{ width: '100%', minHeight: 'var(--size-target)', padding: '0 var(--space-1)' }}
              >
                <option value="napams">NAFDAC register (NAPAMS)</option>
                <option value="greenbook">NAFDAC Greenbook (medicines)</option>
              </select>
            </FormField>

            <fieldset style={{ border: 'none', padding: 0, margin: 0 }}>
              <legend className="tl-label-bold" style={{ marginBottom: 'var(--space-1)' }}>
                Result shown on NAFDAC&apos;s site
              </legend>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
                {(
                  [
                    { value: 'found', label: 'Found a record' },
                    { value: 'not_found', label: 'No record found' },
                    { value: 'unclear', label: 'I could not tell' },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.value}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--space-1)',
                      minHeight: 'var(--size-target)',
                      padding: 'var(--space-1) var(--space-2)',
                      borderRadius: 'var(--radius-control)',
                      border: '1px solid var(--color-border)',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="radio"
                      name="nafdac-outcome"
                      value={opt.value}
                      checked={outcome === opt.value}
                      onChange={() => setOutcome(opt.value)}
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            {outcome === 'found' && registerSearched === 'napams' && (
              <div className="tl-stack-tight" style={{ gap: 'var(--space-2)' }}>
                <div className="tl-caption tl-text-muted">
                  NAFDAC No. checked: <strong>{regNoClean}</strong>
                </div>

                <FormField
                  label="Product Name (shown on NAPAMS)"
                  htmlFor="official-product-name"
                >
                  <TextInput
                    id="official-product-name"
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    placeholder="Enter Product Name from NAPAMS"
                  />
                </FormField>

                <FormField
                  label="Manufacturer (shown on NAPAMS)"
                  htmlFor="official-maker"
                >
                  <TextInput
                    id="official-maker"
                    value={manufacturer}
                    onChange={(e) => setManufacturer(e.target.value)}
                    placeholder="e.g. pladis Foods Nigeria Ltd"
                  />
                </FormField>

                <FormField
                  label="Expiry Date (registration expiry on NAPAMS, optional)"
                  hint="5-year registration certificate expiry shown by NAPAMS (e.g. 2031-10-26)"
                  htmlFor="official-expires-on"
                >
                  <TextInput
                    id="official-expires-on"
                    value={expiresOn}
                    onChange={(e) => setExpiresOn(e.target.value)}
                    placeholder="e.g. 2031-10-26"
                  />
                </FormField>

                <button
                  type="button"
                  onClick={() => setShowOptionalFields((v) => !v)}
                  className="tl-btn tl-btn-ghost"
                  style={{ minHeight: 'var(--size-target)', justifyContent: 'flex-start', padding: '0 var(--space-1)' }}
                  aria-expanded={showOptionalFields}
                >
                  {showOptionalFields
                    ? 'Hide additional NAPAMS fields'
                    : 'Add optional NAPAMS fields (Date Approved, Category, Source, Active Ingredient)'}
                </button>

                {showOptionalFields && (
                  <div className="tl-stack-tight" style={{ gap: 'var(--space-2)' }}>
                    <FormField
                      label="Date Approved (optional)"
                      htmlFor="official-date-approved"
                    >
                      <TextInput
                        id="official-date-approved"
                        value={dateApproved}
                        onChange={(e) => setDateApproved(e.target.value)}
                        placeholder="e.g. 2026-10-27"
                      />
                    </FormField>

                    <FormField
                      label="Product Category (optional)"
                      htmlFor="official-product-category"
                    >
                      <TextInput
                        id="official-product-category"
                        value={productCategory}
                        onChange={(e) => setProductCategory(e.target.value)}
                        placeholder="e.g. Food"
                      />
                    </FormField>

                    <FormField
                      label="Product Source (optional)"
                      htmlFor="official-product-source"
                    >
                      <TextInput
                        id="official-product-source"
                        value={productSource}
                        onChange={(e) => setProductSource(e.target.value)}
                        placeholder="e.g. Nigerian Products"
                      />
                    </FormField>

                    <FormField
                      label="Active Ingredient (optional)"
                      htmlFor="official-active-ingredient"
                    >
                      <TextInput
                        id="official-active-ingredient"
                        value={activeIngredient}
                        onChange={(e) => setActiveIngredient(e.target.value)}
                        placeholder="Ingredients shown on NAPAMS"
                      />
                    </FormField>
                  </div>
                )}
              </div>
            )}

            {outcome === 'found' && registerSearched === 'greenbook' && (
              <div className="tl-stack-tight" style={{ gap: 'var(--space-2)' }}>
                <div className="tl-caption tl-text-muted">
                  NRN checked: <strong>{regNoClean}</strong>
                </div>

                <FormField
                  label="Product Name (shown on Greenbook)"
                  htmlFor="official-product-name"
                >
                  <TextInput
                    id="official-product-name"
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    placeholder="e.g. Amatem 20/120 Softgel"
                  />
                </FormField>

                <FormField
                  label="Applicant Name (shown on Greenbook)"
                  hint="Nigerian registration holder listed by Greenbook (distinct from physical manufacturing site)"
                  htmlFor="official-applicant"
                >
                  <TextInput
                    id="official-applicant"
                    value={applicant}
                    onChange={(e) => setApplicant(e.target.value)}
                    placeholder="e.g. Elbe Pharma Nigeria Limited"
                  />
                </FormField>

                <FormField
                  label="Status (shown on Greenbook)"
                  htmlFor="official-status"
                >
                  <select
                    id="official-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as OfficialRecordStatusInput)}
                    className="tl-input"
                    style={{ width: '100%', minHeight: 'var(--size-target)', padding: '0 var(--space-1)' }}
                  >
                    <option value="active">Active</option>
                    <option value="ongoing_renewal">Ongoing Renewal</option>
                    <option value="expired">Expired</option>
                    <option value="inactive">Inactive / withdrawn</option>
                    <option value="unknown">Not shown</option>
                  </select>
                </FormField>

                <button
                  type="button"
                  onClick={() => setShowOptionalFields((v) => !v)}
                  className="tl-btn tl-btn-ghost"
                  style={{ minHeight: 'var(--size-target)', justifyContent: 'flex-start', padding: '0 var(--space-1)' }}
                  aria-expanded={showOptionalFields}
                >
                  {showOptionalFields
                    ? 'Hide additional Greenbook fields'
                    : 'Add optional Greenbook fields (Active Ingredient, Strength, Form, ROA, Approval Date)'}
                </button>

                {showOptionalFields && (
                  <div className="tl-stack-tight" style={{ gap: 'var(--space-2)' }}>
                    <FormField
                      label="Active Ingredient (optional)"
                      htmlFor="official-active-ingredient"
                    >
                      <TextInput
                        id="official-active-ingredient"
                        value={activeIngredient}
                        onChange={(e) => setActiveIngredient(e.target.value)}
                        placeholder="e.g. Artemether, Lumefantrine"
                      />
                    </FormField>

                    <FormField
                      label="Strength (optional)"
                      htmlFor="official-strength"
                    >
                      <TextInput
                        id="official-strength"
                        value={strength}
                        onChange={(e) => setStrength(e.target.value)}
                        placeholder="e.g. 20 mg, 120 mg"
                      />
                    </FormField>

                    <FormField
                      label="Form (optional)"
                      htmlFor="official-form"
                    >
                      <TextInput
                        id="official-form"
                        value={dosageForm}
                        onChange={(e) => setDosageForm(e.target.value)}
                        placeholder="e.g. Capsule"
                      />
                    </FormField>

                    <FormField
                      label="ROA — Route of administration (optional)"
                      htmlFor="official-roa"
                    >
                      <TextInput
                        id="official-roa"
                        value={roa}
                        onChange={(e) => setRoa(e.target.value)}
                        placeholder="e.g. Oral"
                      />
                    </FormField>

                    <FormField
                      label="Approval Date (optional)"
                      htmlFor="official-date-approved"
                    >
                      <TextInput
                        id="official-date-approved"
                        value={dateApproved}
                        onChange={(e) => setDateApproved(e.target.value)}
                        placeholder="e.g. 2021-02-25"
                      />
                    </FormField>

                    <FormField
                      label="Product Category (optional)"
                      htmlFor="official-product-category"
                    >
                      <TextInput
                        id="official-product-category"
                        value={productCategory}
                        onChange={(e) => setProductCategory(e.target.value)}
                        placeholder="e.g. Drugs"
                      />
                    </FormField>
                  </div>
                )}
              </div>
            )}

            {outcome === 'not_found' && (
              <div className="tl-stack-tight" style={{ gap: 'var(--space-1)' }}>
                <p className="tl-caption tl-text-muted">
                  Check that the number was typed exactly.
                  {category === 'medicine'
                    ? ' For medicines, also search the Greenbook.'
                    : ''}
                </p>
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 'var(--space-1)',
                    minHeight: 'var(--size-target)',
                    padding: 'var(--space-1)',
                    borderRadius: 'var(--radius-control)',
                    border: '1px solid var(--color-border)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={exactNumberConfirmed}
                    onChange={(e) => setExactNumberConfirmed(e.target.checked)}
                    style={{ marginTop: 'var(--space-half)' }}
                  />
                  <span>
                    I typed exactly {regNoClean} and NAFDAC showed no record.
                  </span>
                </label>
              </div>
            )}

            <Button type="submit" variant="primary" fullWidth loading={isSubmitting}>
              Apply result
            </Button>
          </form>
        </div>
      )}
    </Surface>
  );
};
