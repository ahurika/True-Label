/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it } from 'vitest';
import { getPackSession, resetPackSession, setPackSession } from '../pack-store';

describe('pack session image retention', () => {
  beforeEach(() => {
    resetPackSession();
  });

  it('keeps captured images in memory without writing them to session storage', () => {
    const image = 'data:image/jpeg;base64,private-image-payload';
    setPackSession({ capturedPreviewUrl: image, additionalImages: [image], brand: 'Example' });

    const stored = JSON.parse(sessionStorage.getItem('truelabel_active_pack') || '{}');
    expect(stored.capturedPreviewUrl).toBeNull();
    expect(stored.additionalImages).toEqual([]);
    expect(JSON.stringify(stored)).not.toContain('private-image-payload');
    expect(getPackSession().capturedPreviewUrl).toBe(image);
    expect(getPackSession().additionalImages).toEqual([image]);
  });

  it('clears image data when the active pack session is reset', () => {
    setPackSession({ capturedPreviewUrl: 'data:image/jpeg;base64,temporary' });
    resetPackSession();

    expect(getPackSession().capturedPreviewUrl).toBeNull();
    expect(getPackSession().additionalImages).toEqual([]);
  });
});