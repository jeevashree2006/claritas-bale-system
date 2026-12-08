// Material In – validation rules that need no database.  Run: npm test   (from /server)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate } from '../src/utils/validate.js';
import { ApiError } from '../src/utils/http.js';
import { BILL_SCHEMA, checkBillQuantities, billTotals } from '../src/modules/purchases/bills.service.js';
import { CONVERSION_SCHEMA, checkConversionQuantities } from '../src/modules/inventory/assemblies.service.js';
import { normaliseDate, checkHeaders } from '../src/modules/documents/report-validators.js';

const bill = (over = {}) => ({
  bill_no: 'B-1001', bill_date: '2026-12-01', vendor_id: 1, warehouse_id: 1, grade_id: 1,
  received_qty: 1000, rejected_qty: 50, rate_per_kg: 20, ...over,
});
const conversion = (over = {}) => ({
  conversion_date: '2026-12-01', warehouse_id: 1, machine_id: 1, grade_id: 1,
  loose_qty: 10000, baled_qty: 9700, operator_name: 'Ravi', ...over,
});
const fieldError = (fn, field) => {
  try { fn(); } catch (err) {
    assert.ok(err instanceof ApiError, 'expected ApiError');
    assert.equal(err.status, 400);
    assert.ok(err.details?.[field], `expected an error on "${field}", got ${JSON.stringify(err.details)}`);
    return;
  }
  assert.fail(`expected a validation error on "${field}"`);
};

test('bill totals: 1000 received − 50 rejected at ₹20 → 950 kg, ₹19,000', () => {
  const d = validate(bill(), BILL_SCHEMA);
  assert.deepEqual(billTotals(d), { accepted_qty: 950, total_amount: 19000 });
});

test('bill: rejected quantity defaults to 0', () => {
  const d = validate(bill({ rejected_qty: '' }), BILL_SCHEMA);
  assert.equal(d.rejected_qty, 0);
});

test('bill: required fields, positive quantities and rate', () => {
  fieldError(() => validate(bill({ bill_no: '' }), BILL_SCHEMA), 'bill_no');
  fieldError(() => validate(bill({ vendor_id: '' }), BILL_SCHEMA), 'vendor_id');
  fieldError(() => validate(bill({ received_qty: 0 }), BILL_SCHEMA), 'received_qty');
  fieldError(() => validate(bill({ received_qty: 'abc' }), BILL_SCHEMA), 'received_qty');
  fieldError(() => validate(bill({ rejected_qty: -1 }), BILL_SCHEMA), 'rejected_qty');
  fieldError(() => validate(bill({ rate_per_kg: 0 }), BILL_SCHEMA), 'rate_per_kg');
  fieldError(() => validate(bill({ bill_date: '2026-02-30' }), BILL_SCHEMA), 'bill_date');
});

test('bill: rejected cannot exceed received; date cannot be in the future', () => {
  fieldError(() => checkBillQuantities(validate(bill({ rejected_qty: 1001 }), BILL_SCHEMA)), 'rejected_qty');
  fieldError(() => checkBillQuantities(validate(bill({ bill_date: '2099-01-01' }), BILL_SCHEMA)), 'bill_date');
  assert.doesNotThrow(() => checkBillQuantities(validate(bill({ rejected_qty: 1000 }), BILL_SCHEMA)));
});

test('conversion: baled cannot exceed loose; machine and operator required', () => {
  fieldError(() => checkConversionQuantities(validate(conversion({ baled_qty: 10001 }), CONVERSION_SCHEMA)), 'baled_qty');
  fieldError(() => validate(conversion({ machine_id: '' }), CONVERSION_SCHEMA), 'machine_id');
  fieldError(() => validate(conversion({ operator_name: '  ' }), CONVERSION_SCHEMA), 'operator_name');
  fieldError(() => checkConversionQuantities(validate(conversion({ conversion_date: '2099-01-01' }), CONVERSION_SCHEMA)), 'conversion_date');
  assert.doesNotThrow(() => checkConversionQuantities(validate(conversion(), CONVERSION_SCHEMA)));
});

test('CSV dates: DD-MM-YYYY, DD/MM/YYYY and YYYY-MM-DD all normalise', () => {
  assert.equal(normaliseDate('05-12-2026'), '2026-12-05');
  assert.equal(normaliseDate('5/12/2026'), '2026-12-05');
  assert.equal(normaliseDate('2026-12-05'), '2026-12-05');
  assert.equal(normaliseDate('Dec 5'), 'Dec 5'); // left as is → rejected later by the date rule
});

test('CSV headers: missing required columns are reported', () => {
  assert.equal(checkHeaders('PURCHASE', ['bill_no', 'bill_date', 'vendor_code', 'warehouse_code', 'grade_code', 'received_qty', 'rejected_qty', 'rate_per_kg', 'remarks']), null);
  const msg = checkHeaders('PURCHASE', ['bill_no', 'bill_date']);
  assert.match(msg, /Missing required column/);
  assert.match(msg, /vendor_code/);
});

test('vendor-style fields: email, phone and GSTIN formats', () => {
  const schema = { email: { type: 'email' }, phone: { type: 'phone' }, gst: { type: 'gstin' } };
  assert.doesNotThrow(() => validate({ email: 'a@b.in', phone: '+91 98450 12345', gst: '29ABCDE1234F1Z5' }, schema));
  fieldError(() => validate({ email: 'not-an-email' }, schema), 'email');
  fieldError(() => validate({ phone: '12' }, schema), 'phone');
  fieldError(() => validate({ gst: '29ABCDE1234' }, schema), 'gst');
});
