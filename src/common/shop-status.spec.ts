import { rentPlan, shopStatus } from '../contract';
import {
  paidThroughFor,
  settleShopStatus,
  statusAfterReactivate,
  TRIAL_MS,
} from './shop-status';

const now = new Date('2026-06-15T12:00:00.000Z');
const today = '2026-06-15';

describe('shop day status', () => {
  it('keeps a live trial and a paid-through day that is still current', () => {
    expect(
      settleShopStatus(
        {
          status: shopStatus.trial,
          trialEndsAt: new Date('2026-06-20T12:00:00.000Z'),
          paidThrough: null,
        },
        now,
      ),
    ).toBe(shopStatus.trial);

    expect(
      settleShopStatus(
        {
          status: shopStatus.active,
          trialEndsAt: new Date('2026-05-01T12:00:00.000Z'),
          paidThrough: today,
        },
        now,
      ),
    ).toBe(shopStatus.active);
  });

  it('sets past_due when the trial has ended or paidThrough is before today', () => {
    expect(
      settleShopStatus(
        {
          status: shopStatus.trial,
          trialEndsAt: new Date('2026-06-01T12:00:00.000Z'),
          paidThrough: null,
        },
        now,
      ),
    ).toBe(shopStatus.past_due);

    expect(
      settleShopStatus(
        {
          status: shopStatus.active,
          trialEndsAt: new Date('2026-05-01T12:00:00.000Z'),
          paidThrough: '2026-06-14',
        },
        now,
      ),
    ).toBe(shopStatus.past_due);

    expect(
      settleShopStatus(
        {
          status: shopStatus.suspended,
          trialEndsAt: new Date('2026-05-01T12:00:00.000Z'),
          paidThrough: '2026-06-14',
        },
        now,
      ),
    ).toBe(shopStatus.suspended);
  });

  it('reactivates to trial, active, or past_due from the dates alone', () => {
    expect(
      statusAfterReactivate(
        {
          trialEndsAt: new Date('2026-06-20T12:00:00.000Z'),
          paidThrough: null,
        },
        now,
      ),
    ).toBe(shopStatus.trial);

    expect(
      statusAfterReactivate(
        {
          trialEndsAt: new Date('2026-05-01T12:00:00.000Z'),
          paidThrough: today,
        },
        now,
      ),
    ).toBe(shopStatus.active);

    expect(
      statusAfterReactivate(
        {
          trialEndsAt: new Date('2026-06-01T12:00:00.000Z'),
          paidThrough: null,
        },
        now,
      ),
    ).toBe(shopStatus.past_due);

    expect(
      statusAfterReactivate(
        {
          trialEndsAt: new Date('2026-06-20T12:00:00.000Z'),
          paidThrough: '2026-06-14',
        },
        now,
      ),
    ).toBe(shopStatus.past_due);
  });

  it('counts paid-through from today and does not keep leftover trial days', () => {
    expect(paidThroughFor(rentPlan.monthly, now)).toBe('2026-07-15');
    expect(paidThroughFor(rentPlan.intro, now)).toBe('2026-12-15');
    expect(paidThroughFor(rentPlan.yearly, now)).toBe('2027-06-15');
    expect(TRIAL_MS).toBe(14 * 24 * 60 * 60 * 1000);
  });
});
