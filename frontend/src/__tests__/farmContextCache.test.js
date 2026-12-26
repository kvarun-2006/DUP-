import { describe, it, expect, beforeEach } from 'vitest';
import {
  getCachedFarmContext,
  setCachedFarmContext,
  clearCachedFarmContext,
} from '../services/farmContextCache';

describe('farmContextCache', () => {
  beforeEach(() => {
    clearCachedFarmContext();
  });

  it('normalizes Indian phone formats to the same cache key', () => {
    const ctx = { success: true, crop: { crop_name: 'Bengal Gram' } };
    setCachedFarmContext('+91 93470-25781', ctx);

    expect(getCachedFarmContext('9347025781')).toEqual(ctx);
    expect(getCachedFarmContext('09347025781')).toEqual(ctx);
  });

  it('isolates cached context between different farmers', () => {
    setCachedFarmContext('9347025781', { success: true, crop: { crop_name: 'Bengal Gram' } });
    setCachedFarmContext('9876543210', { success: true, crop: { crop_name: 'Maize' } });

    expect(getCachedFarmContext('9347025781').crop.crop_name).toBe('Bengal Gram');
    expect(getCachedFarmContext('9876543210').crop.crop_name).toBe('Maize');
  });

  it('clears only the targeted farmer cache or all caches', () => {
    setCachedFarmContext('9347025781', { success: true, crop: { crop_name: 'Bengal Gram' } });
    setCachedFarmContext('9876543210', { success: true, crop: { crop_name: 'Maize' } });

    clearCachedFarmContext('9347025781');
    expect(getCachedFarmContext('9347025781')).toBeNull();
    expect(getCachedFarmContext('9876543210').crop.crop_name).toBe('Maize');

    clearCachedFarmContext();
    expect(getCachedFarmContext('9876543210')).toBeNull();
  });

  it('ignores failed context responses', () => {
    setCachedFarmContext('9347025781', { success: false, crop: null });
    expect(getCachedFarmContext('9347025781')).toBeNull();
  });
});
