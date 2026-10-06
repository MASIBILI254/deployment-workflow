process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
process.env.SUPABASE_KEY = process.env.SUPABASE_KEY || 'test-key';

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCreditAllowanceFromPlan,
  getTicketCreditCost,
  getQueuePassTier,
  getQueuePriorityRank,
  canBookQueuePass,
} from '../src/services/financialService.js';

test('getCreditAllowanceFromPlan returns credits from plan limits', () => {
  const plan = {
    limits: {
      credits: 500,
      maxTickets: 100,
    },
  };

  assert.equal(getCreditAllowanceFromPlan(plan), 500);
});

test('getCreditAllowanceFromPlan falls back to zero when credits are not configured', () => {
  const plan = {
    limits: {
      maxTickets: 100,
    },
  };

  assert.equal(getCreditAllowanceFromPlan(plan), 0);
});

test('getTicketCreditCost uses service price when available', () => {
  const service = { price: 250 };

  assert.equal(getTicketCreditCost(service), 250);
});

test('getTicketCreditCost falls back to default when service price is missing', () => {
  const service = { name: 'Consultation' };

  assert.equal(getTicketCreditCost(service), 100);
});

test('getQueuePassTier defines the canonical five-tier pricing model', () => {
  assert.deepEqual(getQueuePassTier('Free Pass'), {
    key: 'free',
    label: 'Free Pass',
    credits: 0,
    rank: 1,
  });

  assert.deepEqual(getQueuePassTier('Premium Pass'), {
    key: 'premium',
    label: 'Premium Pass',
    credits: 10,
    rank: 5,
  });
});

test('getQueuePriorityRank orders premium ahead of free and quick tiers', () => {
  assert.equal(getQueuePriorityRank('free'), 1);
  assert.equal(getQueuePriorityRank('quick'), 2);
  assert.equal(getQueuePriorityRank('easy'), 3);
  assert.equal(getQueuePriorityRank('smart'), 4);
  assert.equal(getQueuePriorityRank('premium'), 5);
});

test('canBookQueuePass blocks free pass from mobile and allows kiosk', () => {
  assert.equal(canBookQueuePass({ name: 'Free Pass' }, 'mobile'), false);
  assert.equal(canBookQueuePass({ name: 'Free Pass' }, 'kiosk'), true);
  assert.equal(canBookQueuePass({ name: 'Premium Pass' }, 'mobile'), true);
});
