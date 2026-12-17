 'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { z } from 'zod';
import { AppShell, Stack } from '@/components/layout';
import { Button, SpecRow, Surface } from '@/components/ui';
import { addSavedHistoryId, getSavedHistoryIds } from '@/lib/client/history';

const SavedSummarySchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  registrationNumber: z.string().nullable(),
  brand: z.string().nullable(),
  productName: z.string().nullable(),
  category: z.string(),
  verdict: z.string(),
  reasonCode: z.string(),
  summary: z.string(),
});

const SavedDetailSchema = SavedSummarySchema.extend({
  confirmedInputs: z.record(z.unknown()),
  resultPayload: z.record(z.unknown()),
});

type SavedSummary = z.infer<typeof SavedSummarySchema>;
type SavedDetail = z.infer<typeof SavedDetailSchema>;

function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function formatSavedDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('en-GB');
}

/**
 * Screen: Local history (optional under §10.9, off by default)
 */
export default function HistoryPage() {
  const [items, setItems] = useState<SavedSummary[]>([]);
  const [selected, setSelected] = useState<SavedDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    let active = true;
    const loadSavedItems = async () => {
      const ids = getSavedHistoryIds().map((item) => item.id);
      if (!ids.length) {
        setIsLoading(false);
        return;
      }
      try {
        const response = await fetch(`/api/verifications?ids=${encodeURIComponent(ids.join(','))}`, {
          cache: 'no-store',
        });
        const data: unknown = await response.json();
        const parsed = z.object({ success: z.boolean(), items: z.array(SavedSummarySchema).optional() }).safeParse(data);
        if (!response.ok || !parsed.success || !parsed.data.success) {
          throw new Error('Saved results are unavailable right now.');
        }
        if (active) setItems(parsed.data.items || []);
      } catch {
        if (active) setErrorMessage('Saved results could not be loaded. Check your connection and retry.');
      } finally {
        if (active) setIsLoading(false);
      }
    };
    void loadSavedItems();
    return () => { active = false; };
  }, []);

  const loadDetail = async (id: string) => {
    setIsLoadingDetail(true);
    setErrorMessage('');
    try {
      const response = await fetch(`/api/verifications?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
      const data: unknown = await response.json();
      const parsed = z.object({ success: z.boolean(), item: SavedDetailSchema.optional() }).safeParse(data);
      if (!response.ok || !parsed.success || !parsed.data.success || !parsed.data.item) {
        throw new Error('Saved result not found.');
      }
      setSelected(parsed.data.item);
      addSavedHistoryId(id);
    } catch {
      setErrorMessage('This saved result could not be retrieved. It may have expired or the database may be unavailable.');
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const resultPayload = selected?.resultPayload;
  const evidence = resultPayload?.evidence && typeof resultPayload.evidence === 'object'
    ? resultPayload.evidence as Record<string, unknown>
    : undefined;
  const registration = evidence?.registrationResult && typeof evidence.registrationResult === 'object'
    ? evidence.registrationResult as Record<string, unknown>
    : undefined;
  const alerts = evidence?.alertResult && typeof evidence.alertResult === 'object'
    ? evidence.alertResult as Record<string, unknown>
    : undefined;

  return (
    <AppShell
      headerProps={{
        title: 'Check History',
        backHref: '/',
      }}
    >
      <Stack gap="default" className="tl-mt-2">
        <div>
          <h1 className="tl-title-1">Saved results</h1>
          <p className="tl-body tl-text-muted tl-mt-1">Saved documentary checks, without packaging photos.</p>
        </div>
        {errorMessage && <p className="tl-alert" role="alert">{errorMessage}</p>}
        {isLoading ? (
          <p className="tl-body tl-text-muted" aria-live="polite">Loading saved results...</p>
        ) : items.length ? (
          <div className="tl-stack-tight">
            {items.map((item) => (
              <Surface key={item.id}>
                <div className="tl-stack-tight">
                  <div className="tl-label-bold">{item.productName || item.brand || 'Product check'}</div>
                  <p className="tl-caption tl-text-muted">{item.verdict} · {formatSavedDate(item.createdAt)}</p>
                  <Button
                    type="button"
                    variant="secondary"
                    fullWidth
                    disabled={isLoadingDetail}
                    onClick={() => void loadDetail(item.id)}
                  >
                    {isLoadingDetail && selected?.id === item.id ? 'Loading result...' : 'Open saved result'}
                  </Button>
                </div>
              </Surface>
            ))}
          </div>
        ) : (
          <Surface>
            <p className="tl-body tl-text-muted">No saved checks on this device yet.</p>
          </Surface>
        )}

        {selected && resultPayload && (
          <Surface>
            <div className="tl-stack-tight">
              <h2 className="tl-title-2">{readText(resultPayload.displayLabel) || selected.verdict}</h2>
              <p className="tl-body">{readText(resultPayload.summary) || selected.summary}</p>
              <SpecRow term="Product" value={selected.productName || 'Not provided'} />
              <SpecRow term="Brand" value={selected.brand || 'Not provided'} />
              <SpecRow term="Category" value={selected.category} />
              <SpecRow term="Registration number" value={selected.registrationNumber || 'Not read'} />
              <SpecRow term="Registration source status" value={readText(registration?.status) || 'Not available'} />
              <SpecRow term="Safety alert check" value={readText(alerts?.status) || 'Not available'} />
              <SpecRow term="Alert index freshness" value={readText(alerts?.indexFreshnessDate) || 'Not reported'} />
              <p className="tl-caption tl-text-muted">Saved {formatSavedDate(selected.createdAt)}</p>
            </div>
          </Surface>
        )}

        {isLoadingDetail && <p className="tl-body tl-text-muted" aria-live="polite">Retrieving saved evidence...</p>}

        <Link href="/scan" className="tl-w-full">
          <Button variant="primary" fullWidth>Start a check</Button>
        </Link>
      </Stack>
    </AppShell>
  );
}
