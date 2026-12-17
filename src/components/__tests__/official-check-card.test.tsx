import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { OfficialCheckCard } from '../verdict/OfficialCheckCard';

describe('OfficialCheckCard and NAFDAC result sheet', () => {
  beforeEach(() => {
    cleanup();
    window.sessionStorage.clear();
  });

  it('renders NAPAMS link for food with opens-in-a-new-tab accessible name and noopener noreferrer', () => {
    render(
      <OfficialCheckCard
        registrationNumber="A1-7128"
        category="food"
        onSubmitOfficialCheck={vi.fn()}
      />
    );

    const link = screen.getByRole('link', { name: /Open NAFDAC's register, opens in a new tab/i });
    expect(link.getAttribute('href')).toBe('https://registration.nafdac.gov.ng/Home#verify');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('renders Greenbook link for medicine', () => {
    render(
      <OfficialCheckCard
        registrationNumber="04-0411"
        category="medicine"
        onSubmitOfficialCheck={vi.fn()}
      />
    );

    const link = screen.getByRole('link', { name: /Open the NAFDAC Greenbook, opens in a new tab/i });
    expect(link.getAttribute('href')).toBe('https://greenbook.nafdac.gov.ng/');
  });

  it('copies number to clipboard, shows Number copied toast, persists step in sessionStorage, and falls back to Press and hold', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const { unmount } = render(
      <OfficialCheckCard
        registrationNumber="A1-7128"
        category="food"
        onSubmitOfficialCheck={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Copy A1-7128/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('A1-7128'));
    expect(screen.getByText(/Number copied/i)).not.toBeNull();
    expect(window.sessionStorage.getItem('tl_official_check_step:A1-7128')).toBe('2');

    unmount();

    // Reloading keeps step 2; clipboard failure shows Press and hold fallback
    writeText.mockRejectedValueOnce(new Error('Permission denied'));
    render(
      <OfficialCheckCard
        registrationNumber="A1-7128"
        category="food"
        onSubmitOfficialCheck={vi.fn()}
      />
    );
    expect(screen.getByText(/Step 2 of 3/i)).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Copy A1-7128/i }));
    await waitFor(() =>
      expect(screen.getByText(/Press and hold to copy the number above/i)).not.toBeNull()
    );
  });

  it('validates found & not_found sheet inputs via Zod before submitting', async () => {
    const onSubmit = vi.fn();
    render(
      <OfficialCheckCard
        registrationNumber="A1-7128"
        category="food"
        onSubmitOfficialCheck={onSubmit}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /I have the result/i }));

    // Empty "found" submission shows validation error
    fireEvent.click(screen.getByRole('button', { name: /Apply result/i }));
    expect(screen.getByRole('alert').textContent ?? '').toMatch(/product name/i);
    expect(onSubmit).not.toHaveBeenCalled();

    // Switch to No record found without ticking exact checkbox -> blocked
    fireEvent.click(screen.getByLabelText(/No record found/i));
    fireEvent.click(screen.getByRole('button', { name: /Apply result/i }));
    expect(screen.getByRole('alert').textContent ?? '').toMatch(/Confirm that you typed the exact/i);

    // Tick exact number confirmation and submit -> calls handler cleanly
    fireEvent.click(screen.getByLabelText(/I typed exactly A1-7128 and NAFDAC showed no record/i));
    fireEvent.click(screen.getByRole('button', { name: /Apply result/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      outcome: 'not_found',
      registerSearched: 'napams',
      exactNumberConfirmed: true,
    });
  });

  it('aligns NAPAMS vs Greenbook fields separately without conflating Manufacturer and Applicant Name', async () => {
    const onNapamsSubmit = vi.fn();
    const { unmount } = render(
      <OfficialCheckCard
        registrationNumber="A1-7128"
        category="food"
        onSubmitOfficialCheck={onNapamsSubmit}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /I have the result/i }));
    expect(screen.getByLabelText(/Manufacturer \(shown on NAPAMS\)/i)).not.toBeNull();
    expect(screen.queryByLabelText(/Applicant Name/i)).toBeNull();
    expect(screen.queryByLabelText(/ROA/i)).toBeNull();

    fireEvent.change(screen.getByLabelText(/Product Name \(shown on NAPAMS\)/i), {
      target: { value: "McVitie's Digestives" },
    });
    fireEvent.change(screen.getByLabelText(/Manufacturer \(shown on NAPAMS\)/i), {
      target: { value: 'pladis Foods Nigeria Ltd' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Apply result/i }));
    await waitFor(() => expect(onNapamsSubmit).toHaveBeenCalledTimes(1));
    expect(onNapamsSubmit.mock.calls[0]?.[0]).toMatchObject({
      outcome: 'found',
      registerSearched: 'napams',
      manufacturer: 'pladis Foods Nigeria Ltd',
    });
    expect(onNapamsSubmit.mock.calls[0]?.[0].applicant).toBeUndefined();

    unmount();

    // Medicine -> Greenbook fields (Applicant Name + Ongoing Renewal status, NO Manufacturer or Product Source)
    const onGreenbookSubmit = vi.fn();
    render(
      <OfficialCheckCard
        registrationNumber="B4-0953"
        category="medicine"
        onSubmitOfficialCheck={onGreenbookSubmit}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /I have the result/i }));
    expect(screen.getByLabelText(/Applicant Name \(shown on Greenbook\)/i)).not.toBeNull();
    expect(screen.queryByLabelText(/Manufacturer \(shown on NAPAMS\)/i)).toBeNull();
    expect(screen.queryByLabelText(/Product Source/i)).toBeNull();

    fireEvent.change(screen.getByLabelText(/Product Name \(shown on Greenbook\)/i), {
      target: { value: 'Amatem 20/120 Softgel' },
    });
    fireEvent.change(screen.getByLabelText(/Applicant Name \(shown on Greenbook\)/i), {
      target: { value: 'Elbe Pharma Nigeria Limited' },
    });
    fireEvent.change(screen.getByLabelText(/Status \(shown on Greenbook\)/i), {
      target: { value: 'ongoing_renewal' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Apply result/i }));

    await waitFor(() => expect(onGreenbookSubmit).toHaveBeenCalledTimes(1));
    expect(onGreenbookSubmit.mock.calls[0]?.[0]).toMatchObject({
      outcome: 'found',
      registerSearched: 'greenbook',
      applicant: 'Elbe Pharma Nigeria Limited',
      status: 'ongoing_renewal',
    });
    expect(onGreenbookSubmit.mock.calls[0]?.[0].manufacturer).toBeUndefined();
  });
});
