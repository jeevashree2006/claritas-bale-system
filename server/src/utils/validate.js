import { ApiError } from './http.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[0-9+\-\s()]{7,20}$/;
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/;

const isBlank = (v) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

function isRealDate(s) {
  const d = new Date(`${s.slice(0, 10)}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s.slice(0, 10);
}

/**
 * Validates and normalises a request body against a small schema.
 * Throws ApiError(400) with { field: message } details when anything is wrong.
 *
 *   const data = validate(req.body, {
 *     name:  { type: 'string', required: true, max: 160, label: 'Vendor name' },
 *     email: { type: 'email' },
 *     qty:   { type: 'number', min: 0 },
 *   });
 *
 * Types: string | email | phone | gstin | number | int | date | datetime | enum | bool | id
 * `partial: true` (option) skips required checks for fields not present – used for updates.
 */
export function validate(body = {}, schema, { partial = false } = {}) {
  const out = {};
  const errors = {};

  for (const [field, rule] of Object.entries(schema)) {
    const label = rule.label || field;
    const raw = body[field];
    const present = Object.prototype.hasOwnProperty.call(body, field);

    if (isBlank(raw)) {
      if (rule.required && !(partial && !present)) errors[field] = `${label} is required`;
      else if (present || !partial) out[field] = rule.default !== undefined ? rule.default : null;
      continue;
    }

    let value = raw;
    switch (rule.type) {
      case 'email':
        value = String(raw).trim().toLowerCase();
        if (!EMAIL.test(value)) errors[field] = `${label} must be a valid email`;
        break;
      case 'phone':
        value = String(raw).trim();
        if (!PHONE.test(value)) errors[field] = `${label} must be a valid phone number`;
        break;
      case 'gstin':
        value = String(raw).trim().toUpperCase();
        if (!GSTIN.test(value)) errors[field] = `${label} must be a valid 15-character GSTIN`;
        break;
      case 'number':
      case 'int':
      case 'id': {
        value = typeof raw === 'string' ? Number(raw.replace(/,/g, '').trim()) : Number(raw);
        if (!Number.isFinite(value)) { errors[field] = `${label} must be a number`; break; }
        if ((rule.type === 'int' || rule.type === 'id') && !Number.isInteger(value)) { errors[field] = `${label} must be a whole number`; break; }
        if (rule.type === 'id' && value <= 0) { errors[field] = `${label} is invalid`; break; }
        if (rule.min !== undefined && value < rule.min) errors[field] = `${label} cannot be less than ${rule.min}`;
        if (rule.gt !== undefined && value <= rule.gt) errors[field] = `${label} must be greater than ${rule.gt}`;
        if (rule.max !== undefined && value > rule.max) errors[field] = `${label} cannot be more than ${rule.max}`;
        if (rule.decimals !== undefined && Math.round(value * 10 ** rule.decimals) !== value * 10 ** rule.decimals) {
          value = Math.round(value * 10 ** rule.decimals) / 10 ** rule.decimals;
        }
        break;
      }
      case 'date':
        value = String(raw).trim().slice(0, 10);
        if (!DATE.test(value) || !isRealDate(value)) errors[field] = `${label} must be a valid date (YYYY-MM-DD)`;
        break;
      case 'datetime':
        value = String(raw).trim().replace('T', ' ');
        if (!DATETIME.test(value) || !isRealDate(value)) errors[field] = `${label} must be a valid date and time`;
        else if (value.length === 16) value += ':00';
        break;
      case 'enum':
        value = String(raw).trim().toUpperCase();
        if (!rule.values.includes(value)) errors[field] = `${label} must be one of: ${rule.values.join(', ')}`;
        break;
      case 'bool':
        value = raw === true || raw === 1 || raw === '1' || raw === 'true';
        break;
      default: // string
        value = String(raw).trim();
        if (rule.uppercase) value = value.toUpperCase();
        if (rule.min !== undefined && value.length < rule.min) errors[field] = `${label} must be at least ${rule.min} characters`;
        if (rule.max !== undefined && value.length > rule.max) errors[field] = `${label} must be at most ${rule.max} characters`;
        if (rule.pattern && !rule.pattern.test(value)) errors[field] = rule.patternMessage || `${label} has an invalid format`;
    }
    out[field] = value;
  }

  if (Object.keys(errors).length) throw new ApiError(400, Object.values(errors)[0], errors);
  return out;
}

/** Parses a positive integer route param (e.g. :id) or throws 400. */
export function parseId(value, label = 'id') {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new ApiError(400, `Invalid ${label}`);
  return id;
}
