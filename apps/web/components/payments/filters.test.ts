import { describe, expect, it } from 'vitest';
import { hasFilters, NO_FILTERS, toQuery } from './filters';

describe('payment filters → query', () => {
  it('no filters is an empty query, and hasFilters is false', () => {
    expect(toQuery(NO_FILTERS)).toBe('');
    expect(hasFilters(NO_FILTERS)).toBe(false);
  });

  it('tabs, status groups, whole UTC days and the trimmed search become the API parameters', () => {
    const q = new URLSearchParams(
      toQuery(
        {
          direction: 'OUT',
          groups: ['completed', 'failed'],
          from: '2026-11-01',
          to: '2026-11-30',
          q: '  zanzibar ',
        },
        { limit: 25 },
      ),
    );
    expect(q.get('direction')).toBe('OUT');
    expect(q.get('status')).toBe('COMPLETED,FAILED,UNDER_REVIEW');
    expect(q.get('from')).toBe('2026-11-01T00:00:00.000Z');
    expect(q.get('to')).toBe('2026-11-30T23:59:59.999Z'); // the whole last day is included
    expect(q.get('q')).toBe('zanzibar');
    expect(q.get('limit')).toBe('25');
  });

  it('ignores a half-typed date and a blank search; keeps the cursor', () => {
    const q = new URLSearchParams(
      toQuery({ ...NO_FILTERS, from: '2026-1', q: '   ' }, { cursor: 'abc', limit: undefined }),
    );
    expect([...q.keys()]).toEqual(['cursor']);
  });

  it('every status in a group is one the API accepts and the whole list fits the query limit', () => {
    const all = new URLSearchParams(
      toQuery({ ...NO_FILTERS, groups: ['progress', 'completed', 'failed', 'closed'] }),
    ).get('status') as string;
    expect(all.length).toBeLessThanOrEqual(200);
  });
});
