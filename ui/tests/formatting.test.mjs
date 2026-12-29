import test from 'node:test';
import assert from 'node:assert/strict';
import { formatFiatAmount, formatXmrAmount } from '../lib/formatting.ts';

test('XMR expands exponents before trimming fractional zeros', () => {
  assert.equal(formatXmrAmount('1.20E-10'), '0.00000000012');
  assert.equal(formatXmrAmount('1E-12'), '0.000000000001');
  assert.equal(formatXmrAmount('1.00E-10'), '0.0000000001');
  assert.equal(formatXmrAmount(1.2e-10), '0.00000000012');
  assert.equal(formatXmrAmount('1.23456789012345678e+5'), '123456.789012345678');
  assert.equal(formatXmrAmount('1.20e+3'), '1200');
});

test('XMR retains exact decimal digits and whole-number zeros', () => {
  assert.equal(formatXmrAmount('0.000000000120'), '0.00000000012');
  assert.equal(formatXmrAmount('0.100000000000'), '0.1');
  assert.equal(formatXmrAmount('10.000000000000'), '10');
  assert.equal(formatXmrAmount('0.123456789012'), '0.123456789012');
});

test('zero-decimal currencies show no decimals', () => {
  assert.equal(formatFiatAmount(5000, 'JPY'), '¥5,000');
  assert.equal(formatFiatAmount('12000', 'krw'), '₩12,000');
});

test('two-decimal currencies keep two decimals, including whole amounts', () => {
  assert.equal(formatFiatAmount(20, 'USD'), '$20.00');
  assert.equal(formatFiatAmount('19.5', 'EUR'), '€19.50');
});

test('unknown codes and invalid numbers fall back safely', () => {
  assert.equal(formatFiatAmount(3, 'NOTACODE'), '3.00 NOTACODE');
  assert.equal(formatFiatAmount('abc', 'USD'), '');
});
