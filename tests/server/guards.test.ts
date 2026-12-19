import { describe, expect, test } from 'bun:test';
import { isRecord } from '../../src/shared/guards';

describe('isRecord', () => {
  test('returns true for plain objects and empty objects', () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1, b: 'two' })).toBe(true);
    expect(isRecord(Object.create(null))).toBe(true);
  });

  test('returns false for null, undefined, primitives, functions, and arrays', () => {
    expect(isRecord(null)).toBe(false);
    expect(isRecord(undefined)).toBe(false);
    expect(isRecord('')).toBe(false);
    expect(isRecord('object')).toBe(false);
    expect(isRecord(0)).toBe(false);
    expect(isRecord(42)).toBe(false);
    expect(isRecord(Number.NaN)).toBe(false);
    expect(isRecord(false)).toBe(false);
    expect(isRecord(true)).toBe(false);
    expect(isRecord(Symbol('s'))).toBe(false);
    expect(isRecord(1n)).toBe(false);
    expect(isRecord(() => {})).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord([1, 2, 3])).toBe(false);
  });
});
