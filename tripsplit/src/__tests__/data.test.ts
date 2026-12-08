import { describe, it, expect } from 'vitest';
import type { Trip } from '../types';
import {
  splitEqual,
  balances,
  settlement,
  memberName,
  demoTrip
} from '../lib/data';

describe('TripSplit expense calculations', () => {
  it('splits an expense equally between members', () => {
    expect(splitEqual(900, ['aman', 'riya', 'karan'])).toEqual([
      { memberId: 'aman', amount: 300 },
      { memberId: 'riya', amount: 300 },
      { memberId: 'karan', amount: 300 }
    ]);
  });

  it('distributes remaining paise without losing money', () => {
    const result = splitEqual(100, ['aman', 'riya', 'karan']);

    expect(result.map(s => s.amount)).toEqual([34, 33, 33]);
    expect(result.reduce((sum, s) => sum + s.amount, 0)).toBe(100);
  });

  it('returns an empty array when there are no members', () => {
    expect(splitEqual(500, [])).toEqual([]);
  });

  it('calculates member balances correctly', () => {
    const trip: Trip = {
      ...demoTrip,
      members: demoTrip.members.slice(0, 3),
      expenses: [{
        id: 'test-expense',
        title: 'Hotel',
        amount: 900,
        category: 'Stay',
        date: '2026-12-08',
        paidBy: 'aman',
        splits: [
          { memberId: 'aman', amount: 300 },
          { memberId: 'riya', amount: 300 },
          { memberId: 'karan', amount: 300 }
        ],
        createdAt: new Date().toISOString()
      }]
    };

    expect(balances(trip)).toEqual({
      aman: 600,
      riya: -300,
      karan: -300
    });
  });

  it('creates correct settlements between members', () => {
    const trip: Trip = {
      ...demoTrip,
      members: demoTrip.members.slice(0, 3),
      expenses: [{
        id: 'test-expense',
        title: 'Hotel',
        amount: 900,
        category: 'Stay',
        date: '2026-12-08',
        paidBy: 'aman',
        splits: [
          { memberId: 'aman', amount: 300 },
          { memberId: 'riya', amount: 300 },
          { memberId: 'karan', amount: 300 }
        ],
        createdAt: new Date().toISOString()
      }]
    };

    expect(settlement(trip)).toEqual([
      { from: 'riya', to: 'aman', amount: 300 },
      { from: 'karan', to: 'aman', amount: 300 }
    ]);
  });

  it('keeps total settlement amounts balanced', () => {
    const result = settlement(demoTrip);

    const totalPaid = result.reduce((sum, item) => sum + item.amount, 0);
    const totalDebt = Object.values(balances(demoTrip))
      .filter(value => value < 0)
      .reduce((sum, value) => sum - value, 0);

    expect(totalPaid).toBe(totalDebt);
  });

  it('returns the correct member name', () => {
    expect(memberName(demoTrip, 'aman')).toBe('Aman');
  });

  it('returns Unknown for an invalid member ID', () => {
    expect(memberName(demoTrip, 'unknown')).toBe('Unknown');
  });
});
