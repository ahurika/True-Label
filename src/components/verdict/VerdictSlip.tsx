import React from 'react';
import { VerdictType, VerdictIcon } from './VerdictIcon';
import { Caveat } from '../feedback/Caveat';
import { getVerdictTitle, requiresCopiedNumberCaveat, VerdictNumber } from '@/domain/verdict-types';
import { VerdictCode } from '@/domain/types';

export interface VerdictSlipProps extends React.HTMLAttributes<HTMLDivElement> {
  verdict: VerdictType;
  verdictNumber?: VerdictNumber;
  title?: string;
  body?: string;
  showCaveat?: boolean;
  caveatText?: string;
}

/**
 * VerdictSlip renders exactly one evidence-based verdict state.
 * Uses strict approved terminology and definitions in accordance with PRD v4.0:
 * 1. Authentication confirmed (authentication_confirmed)
 * 2. Matches a NAFDAC safety alert (safety_alert / alert_match)
 * 3. Registration discrepancy detected (suspicious_discrepancy / registration_discrepancy)
 * 4. Verification service temporarily unavailable (service_unavailable)
 * 5. Could not verify from available records (could_not_verify / could_not_confirm)
 * 6. Official registration record matches (registration_verified / registry_match)
 */
export const VerdictSlip: React.FC<VerdictSlipProps> = ({
  verdict,
  verdictNumber,
  title,
  body,
  showCaveat,
  caveatText,
  className = '',
  children,
  ...props
}) => {
  const displayTitle =
    title ||
    (verdictNumber ? getVerdictTitle(verdictNumber) : getVerdictTitle(verdict as VerdictCode));

  const shouldShowCaveat =
    showCaveat !== undefined
      ? showCaveat
      : verdictNumber
      ? requiresCopiedNumberCaveat(verdictNumber)
      : requiresCopiedNumberCaveat(verdict as VerdictCode);

  // Normalize data attribute for CSS token styling
  const tokenVerdict =
    verdict === 'registry_match' ||
    verdict === 'registered' ||
    verdict === 'registration_verified' ||
    verdict === 'authentication_confirmed'
      ? 'registered'
      : verdict === 'alert_match' || verdict === 'alert' || verdict === 'safety_alert'
      ? 'alert'
      : verdict === 'registration_discrepancy' ||
        verdict === 'number-problem' ||
        verdict === 'suspicious_discrepancy'
      ? 'number-problem'
      : 'unconfirmed';

  return (
    <div
      className={`tl-verdict-slip ${className}`.trim()}
      data-verdict={tokenVerdict}
      {...props}
    >
      <div className="tl-verdict-slip-title">
        <VerdictIcon verdict={verdict} size={28} />
        <span>{displayTitle}</span>
      </div>
      {body && <p className="tl-verdict-slip-body">{body}</p>}
      {children}
      {shouldShowCaveat && <Caveat text={caveatText} className="tl-mt-2" />}
    </div>
  );
};
