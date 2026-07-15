process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
process.env.SUPABASE_KEY = process.env.SUPABASE_KEY || 'test-key';

import test from 'node:test';
import assert from 'node:assert/strict';
import { getCreditAllowanceFromPlan, getTicketCreditCost } from '../src/services/financialService.js';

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
