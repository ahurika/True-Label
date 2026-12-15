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
  /** Render the primary filled button here (keeps one filled button per screen). */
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

  // Entry sheet form state
  const [outcome, setOutcome] = useState<OfficialCheckOutcome>('found');
  const [registerSearched, setRegisterSearched] = useState<OfficialRegisterId>(
    registerInfo?.expectedRegister || (category === 'medicine' ? 'greenbook' : 'napams')
  );
  const [productName, setProductName] = useState('');
  const [maker, setMaker] = useState('');
  const [status, setStatus] = useState<OfficialRecordStatusInput>('active');
  const [expiresOn, setExpiresOn] = useState('');
  const [exactNumberConfirmed, setExactNumberConfirmed] = useState(false);
  const [formError, setFormError] = useState('');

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

  // Only verified official sources from src/data/officialSources.ts may render
  if (!registerInfo || !regNoClean) {
    return null;
  }

  const { source, expectedRegister } = registerInfo;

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
      // Selectable text fallback so user can press and hold to copy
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

    const payload: OfficialCheckInput = {
      outcome,
      registerSearched,
      productName: outcome === 'found' ? productName.trim() : undefined,
      maker: outcome === 'found' ? maker.trim() : undefined,
      status: outcome === 'found' ? status : undefined,
      expiresOn: outcome === 'found' && expiresOn.trim() ? expiresOn.trim() : undefined,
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

  return (
    <Surface>
      <div className="tl-stack-tight" style={{ gap: 'var(--space-2)' }}>
        <div>
          <h2 className="tl-label-bold" style={{ margin: 0 }}>
            Check it on NAFDAC’s register
          </h2>
          <p className="tl-caption tl-text-muted tl-mt-1">
            TrueLabel’s local list does not include every product. Look up {regNoClean} yourself on NAFDAC’s site, then tell TrueLabel what it showed.
          </p>
        </div>

        {/* Selectable number box (never claims number is prefilled on NAFDAC's site) */}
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

        {copyFallbackVisible && (
          <p className="tl-caption" role="status">
            Press and hold to copy the number above, then paste it into NAFDAC’s search box.
          </p>
        )}

        {/* Step 1: Copy number */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
          <Button
            type="button"
            variant="secondary"
            fullWidth
            onClick={handleCopyNumber}
          >
            {copied ? `1. Copied ${regNoClean} — copy again` : `1. Copy ${regNoClean}`}
          </Button>

          {/* Step 2: Open NAFDAC's register in new tab */}
          <a
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleOpenRegister}
            aria-label={`2. Open ${source.shortLabel} (opens in a new tab)`}
            className="tl-btn tl-btn-secondary tl-w-full"
            style={{
              textDecoration: 'none',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 'var(--size-target)',
            }}
          >
            2. Open {source.shortLabel} (opens in a new tab)
          </a>

          {/* Step 3: I have the result */}
          <Button
            type="button"
            variant={usePrimaryAction && !sheetOpen ? 'primary' : 'secondary'}
            fullWidth
            onClick={() => setSheetOpen(true)}
            aria-expanded={sheetOpen}
          >
            3. I have the result
          </Button>
        </div>

        <div className="tl-caption tl-text-muted">
          Step {step} of 3 · You type the number on NAFDAC’s site yourself (it is not prefilled).
        </div>
      </div>

      {/* Result entry dialog / bottom sheet */}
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
                Result shown on NAFDAC’s site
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

            {outcome === 'found' && (
              <div className="tl-stack-tight" style={{ gap: 'var(--space-2)' }}>
                <FormField
                  label="Product name shown by NAFDAC"
                  htmlFor="official-product-name"
                >
                  <TextInput
                    id="official-product-name"
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    placeholder="Enter exact product name from NAFDAC"
                  />
                </FormField>

                <FormField
                  label="Manufacturer or applicant shown by NAFDAC"
                  htmlFor="official-maker"
                >
                  <TextInput
                    id="official-maker"
                    value={maker}
                    onChange={(e) => setMaker(e.target.value)}
                    placeholder="Enter company or applicant name"
                  />
                </FormField>

                <FormField
                  label="Registration status shown (if any)"
                  htmlFor="official-status"
                >
                  <select
                    id="official-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as OfficialRecordStatusInput)}
                    className="tl-input"
                    style={{ width: '100%', minHeight: 'var(--size-target)', padding: '0 var(--space-1)' }}
                  >
                    <option value="active">Active / registered</option>
                    <option value="expired">Expired</option>
                    <option value="inactive">Inactive / cancelled</option>
                    <option value="unknown">Not shown</option>
                  </select>
                </FormField>

                <FormField
                  label="Registration expiry date shown (optional)"
                  htmlFor="official-expires-on"
                >
                  <TextInput
                    id="official-expires-on"
                    value={expiresOn}
                    onChange={(e) => setExpiresOn(e.target.value)}
                    placeholder="e.g. 31/12/2027"
                  />
                </FormField>
              </div>
            )}

            {outcome === 'not_found' && (
              <div className="tl-stack-tight" style={{ gap: 'var(--space-1)' }}>
                <p className="tl-caption tl-text-muted">
                  Check that every letter, digit, and hyphen matches the pack.
                  {category === 'medicine'
                    ? ' For medicines, also check the NAFDAC Greenbook.'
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
