/**
 * ============================================================================
 * TRUELABEL DOMAIN: NAFDAC MAS (MOBILE AUTHENTICATION SERVICE) PROVIDER
 * Handles pack authentication scratch-off PIN verification.
 * Licensed providers: Sproxil (38353), mPedigree (1393), PharmaSecure (38351),
 * SavantÃ© (38120), Kezzler (20966).
 * ============================================================================
 */

import {
  IPackAuthenticationProvider,
  PackAuthenticationQuery,
  PackAuthenticationResult,
  MasProviderId,
} from './types';

export const NAFDAC_MAS_PROVIDERS: Record<
  MasProviderId,
  { name: string; shortcode: string; description: string }
> = {
  sproxil: {
    name: 'Sproxil Mobile Product Authentication',
    shortcode: '38353',
    description: 'Sproxil Defender / Mobile Authentication Service',
  },
  mpedigree: {
    name: 'mPedigree Goldkeys',
    shortcode: '1393',
    description: 'mPedigree Goldkeys Authentication System',
  },
  pharmasecure: {
    name: 'PharmaSecure psID',
    shortcode: '38351',
    description: 'PharmaSecure psID Code Verification',
  },
  savante: {
    name: 'SavantÃ© Consulting',
    shortcode: '38120',
    description: 'SavantÃ© Mobile Authentication System',
  },
  kezzler: {
    name: 'Kezzler / UBQ-t',
    shortcode: '20966',
    description: 'Kezzler / UBQ-t Mass Serialization',
  },
};

/**
 * MAS applies only to products whose manufacturers have enrolled them with a
 * NAFDAC-licensed provider. TrueLabel cannot establish enrolment for a given pack.
 */
const MAS_PARTICIPATION_NOTE =
  'MAS scratch codes apply only to products enrolled by their manufacturers. Not every medicine carries one, and TrueLabel cannot confirm whether this pack takes part.';

export class NafdacMasAuthenticationProvider implements IPackAuthenticationProvider {
  readonly id = 'provider-nafdac-mas';
  readonly name = 'NAFDAC Mobile Authentication Service (MAS)';


  /**
   * Identifies the MAS provider following strict deterministic precedence:
   * 1. Packaging text detection (OCR / packText)
   * 2. Explicit consumer selection (providerHint)
   * If both are present but conflict, marks as unresolved conflict.
   * If neither is present, marks as unknown provider.
   * Note: Never guesses provider based on brand name heuristics.
   */
  private identifyProvider(query: PackAuthenticationQuery): {
    provider: MasProviderId | 'unknown';
    shortcode?: string;
    name: string;
    selectionSource: 'packaging_evidence' | 'consumer_selected' | 'unresolved';
    conflictReason?: string;
  } {
    // 1. Packaging text detection (OCR / packText)
    let detectedFromText: { provider: MasProviderId; shortcode: string; name: string } | undefined = undefined;
    if (query.packText) {
      const text = query.packText.toLowerCase();
      if (text.includes('sproxil') || text.includes('38353')) {
        detectedFromText = {
          provider: 'sproxil',
          shortcode: NAFDAC_MAS_PROVIDERS.sproxil.shortcode,
          name: NAFDAC_MAS_PROVIDERS.sproxil.name,
        };
      } else if (text.includes('mpedigree') || text.includes('goldkeys') || text.includes('1393')) {
        detectedFromText = {
          provider: 'mpedigree',
          shortcode: NAFDAC_MAS_PROVIDERS.mpedigree.shortcode,
          name: NAFDAC_MAS_PROVIDERS.mpedigree.name,
        };
      } else if (text.includes('pharmasecure') || text.includes('psid') || text.includes('38351')) {
        detectedFromText = {
          provider: 'pharmasecure',
          shortcode: NAFDAC_MAS_PROVIDERS.pharmasecure.shortcode,
          name: NAFDAC_MAS_PROVIDERS.pharmasecure.name,
        };
      } else if (text.includes('savante') || text.includes('38120')) {
        detectedFromText = {
          provider: 'savante',
          shortcode: NAFDAC_MAS_PROVIDERS.savante.shortcode,
          name: NAFDAC_MAS_PROVIDERS.savante.name,
        };
      } else if (text.includes('kezzler') || text.includes('ubq') || text.includes('20966')) {
        detectedFromText = {
          provider: 'kezzler',
          shortcode: NAFDAC_MAS_PROVIDERS.kezzler.shortcode,
          name: NAFDAC_MAS_PROVIDERS.kezzler.name,
        };
      }
    }

    // 2. Explicit consumer selection (providerHint)
    let consumerSelected: { provider: MasProviderId; shortcode: string; name: string } | undefined = undefined;
    if (query.providerHint && query.providerHint !== 'unknown' && NAFDAC_MAS_PROVIDERS[query.providerHint]) {
      const p = NAFDAC_MAS_PROVIDERS[query.providerHint];
      consumerSelected = {
        provider: query.providerHint,
        shortcode: p.shortcode,
        name: p.name,
      };
    }

    // 3. Conflict resolution and selection assignment
    if (detectedFromText && consumerSelected) {
      if (detectedFromText.provider !== consumerSelected.provider) {
        return {
          provider: 'unknown',
          shortcode: undefined,
          name: 'Conflicting Provider Evidence',
          selectionSource: 'unresolved',
          conflictReason: `Packaging text indicates ${detectedFromText.name}, but ${consumerSelected.name} was selected. Check the physical scratch sticker on the pack to confirm the provider.`,
        };
      }
      return {
        ...detectedFromText,
        selectionSource: 'packaging_evidence',
      };
    }

    if (detectedFromText) {
      return {
        ...detectedFromText,
        selectionSource: 'packaging_evidence',
      };
    }

    if (consumerSelected) {
      return {
        ...consumerSelected,
        selectionSource: 'consumer_selected',
      };
    }

    // 4. Provider unknown (no heuristics)
    return {
      provider: 'unknown',
      shortcode: undefined,
      name: 'Unknown MAS Provider',
      selectionSource: 'unresolved',
    };
  }

  async authenticate(query: PackAuthenticationQuery): Promise<PackAuthenticationResult> {
    const startTime = Date.now();
    const checkedAt = new Date().toISOString();
    const code = query.authenticationCode.trim();

    if (!code) {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'invalid_code',
        codeSubmitted: code,
        message: 'No scratch authentication code was provided.',
        checkedAt,
        latencyMs: Date.now() - startTime,
      };
    }

    // MAS applies exclusively to medicines
    if (query.category && query.category !== 'medicine') {
      return {
        providerId: this.id,
        providerName: this.name,
        status: 'unsupported_provider',
        codeSubmitted: process.env.NODE_ENV === 'production' ? '[PROTECTED_PIN]' : code,
        message: `Mobile Authentication Service (MAS) scratch codes apply exclusively to registered medicines. The category '${query.category}' does not use NAFDAC MAS authentication.`,
        authenticatingEntity: 'NAFDAC MAS (Medicines Only)',
        checkedAt,
        latencyMs: Date.now() - startTime,
      };
    }

    const providerInfo = this.identifyProvider(query);

    // 1. Support Mock Codes strictly in Testing and Evaluation (isolated from production)
    if (code.toUpperCase().startsWith('TEST-')) {
      if (process.env.NODE_ENV === 'production') {
        return {
          providerId: this.id,
          providerName: `${this.name} (${providerInfo.name})`,
          status: 'invalid_code',
          codeSubmitted: '[REDACTED]',
          message: 'Invalid scratch PIN. Test codes are not recognized in production.',
          authenticatingEntity: providerInfo.name,
          checkedAt,
          latencyMs: Date.now() - startTime,
        };
      }

      const upper = code.toUpperCase();
      if (upper.includes('PASS') || upper.includes('AUTH')) {
        return {
          providerId: this.id,
          providerName: `${this.name} (${providerInfo.name})`,
          status: 'authenticated',
          codeSubmitted: code,
          message: 'Security scratch PIN verified by provider. Genuine pack security seal confirmed.',
          authenticatingEntity: providerInfo.name,
          checkedAt,
          latencyMs: Date.now() - startTime,
        };
      }
      if (upper.includes('ALREADY') || upper.includes('USED') || upper.includes('STOLEN')) {
        return {
          providerId: this.id,
          providerName: `${this.name} (${providerInfo.name})`,
          status: 'already_verified',
          codeSubmitted: code,
          message: 'Warning: This scratch code was previously verified. A copied or reused code may indicate a falsified pack.',
          authenticatingEntity: providerInfo.name,
          firstVerifiedAt: new Date(Date.now() - 86400000).toISOString(),
          checkedAt,
          latencyMs: Date.now() - startTime,
        };
      }
      return {
        providerId: this.id,
        providerName: `${this.name} (${providerInfo.name})`,
        status: 'invalid_code',
        codeSubmitted: code,
        message: 'Invalid scratch PIN. Code not recognized by security database.',
        authenticatingEntity: providerInfo.name,
        checkedAt,
        latencyMs: Date.now() - startTime,
      };
    }

    // 2. No authorised, documented MAS provider API is available to TrueLabel.
    //    Real scratch PINs are NEVER transmitted to any external endpoint.
    //    A future integration must be added only after written provider documentation,
    //    credentials and a data-processing agreement are in place.

    // 3. Fallback when commercial API keys are not present:
    // Inform consumer how to perform manual external SMS verification using statutory shortcodes.
    if (providerInfo.provider === 'unknown') {
      const msg =
        providerInfo.conflictReason ||
        'The MAS provider could not be determined automatically from packaging text. Check the physical sticker on the pack for the provider name and SMS shortcode.';

      return {
        providerId: this.id,
        providerName: `${this.name} (${providerInfo.name})`,
        status: 'provider_unknown',
        codeSubmitted: process.env.NODE_ENV === 'production' ? '[PROTECTED_PIN]' : code,
        shortcode: undefined,
        message: msg,
        authenticatingEntity: providerInfo.name,
        checkedAt,
        latencyMs: Date.now() - startTime,
        notice: {
          providerId: 'unknown',
          providerName: providerInfo.name,
          shortcode: undefined,
          instructions:
            'Inspect the scratch sticker on the pack for the authentication provider name and the SMS shortcode printed on it. If the pack shows a shortcode, send the scratched PIN to that printed shortcode yourself. If the pack has no scratch sticker, it may not take part in MAS.',
          isAutomatedAuth: false,
          disclaimer:
            'TrueLabel did not check this PIN and did not send it anywhere. ' + MAS_PARTICIPATION_NOTE,
          selectionSource: providerInfo.selectionSource,
        },
      };
    }

    const baseInstructions = `If the scratch sticker on your pack names ${providerInfo.name}, send the scratched PIN by SMS to ${providerInfo.shortcode} yourself, following the instructions printed on the pack. The reply comes directly from the provider, not from TrueLabel.`;
    const instructions =
      providerInfo.selectionSource === 'consumer_selected'
        ? `${baseInstructions} (Note: Provider was selected manually and was not independently verified from packaging text.)`
        : baseInstructions;

    return {
      providerId: this.id,
      providerName: `${this.name} (${providerInfo.name})`,
      status: 'unsupported_provider',
      codeSubmitted: process.env.NODE_ENV === 'production' ? '[PROTECTED_PIN]' : code,
      shortcode: providerInfo.shortcode,
      message: `TrueLabel cannot check this scratch PIN directly because no authorised provider integration is available. To check it, send the PIN by SMS to ${providerInfo.shortcode} yourself. TrueLabel does not automatically authenticate this scratch PIN.`,
      authenticatingEntity: `Manual Carrier SMS (${providerInfo.shortcode})`,
      checkedAt,
      latencyMs: Date.now() - startTime,
      notice: {
        providerId: providerInfo.provider,
        providerName: providerInfo.name,
        shortcode: providerInfo.shortcode,
        instructions,
        isAutomatedAuth: false,
        disclaimer:
          'TrueLabel provides packaging guidance and does not automatically transmit scratch PINs. Verification is carried out directly by the consumer via mobile SMS. ' + MAS_PARTICIPATION_NOTE,
        selectionSource: providerInfo.selectionSource,
      },
    };
  }
}
