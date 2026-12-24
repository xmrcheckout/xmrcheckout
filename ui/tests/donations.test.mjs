import test from 'node:test';
import assert from 'node:assert/strict';
import { isDonationToken } from '../lib/donations.ts';

function withDonationLink(value, check) {
  const saved = [process.env.DONATION_LINK, process.env.NEXT_PUBLIC_DONATION_LINK];
  process.env.DONATION_LINK = value;
  process.env.NEXT_PUBLIC_DONATION_LINK = '';
  try {
    check();
  } finally {
    ['DONATION_LINK', 'NEXT_PUBLIC_DONATION_LINK'].forEach((name, index) => {
      if (saved[index] === undefined) delete process.env[name];
      else process.env[name] = saved[index];
    });
  }
}

test('only the configured donation link counts as the donation page', () => {
  for (const link of ['/pay/Donate_token-1', 'https://checkout.example/pay/Donate_token-1']) {
    withDonationLink(link, () => {
      assert.equal(isDonationToken('Donate_token-1'), true, link);
      assert.equal(isDonationToken('merchant-token'), false, link);
      assert.equal(isDonationToken('token-1'), false, link);
    });
  }
});

test('no payment link is the donation page when donations are off', () => {
  for (const link of ['', 'http://checkout.example/pay/token', 'pay/token']) {
    withDonationLink(link, () => assert.equal(isDonationToken('token'), false, link));
  }
});
