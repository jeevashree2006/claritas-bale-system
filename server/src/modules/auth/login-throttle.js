import { ApiError } from '../../utils/http.js';

/**
 * In-memory sign-in throttle (test defect D-03). No extra dependency.
 *  - 5 failed attempts for the same email from the same IP within 15 min → that pair is blocked
 *    until the window passes.
 *  - 30 failed attempts from one IP within 15 min (password spraying across emails) → IP blocked.
 * A successful sign-in clears the email/IP counter. Counters live in this API process only;
 * behind a load balancer use a shared store instead.
 */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_ACCOUNT = 5;
const MAX_PER_IP = 30;

const failures = new Map(); // key → array of failure timestamps

const recent = (key, now) => {
  const list = (failures.get(key) || []).filter((t) => now - t < WINDOW_MS);
  if (list.length) failures.set(key, list); else failures.delete(key);
  return list;
};

const keys = (ip, email) => ({ account: `acct|${ip}|${String(email).trim().toLowerCase()}`, ip: `ip|${ip}` });

/** Throws 429 (with Retry-After) when this IP / email pair is currently blocked. */
export function assertLoginAllowed(req, res, email) {
  const now = Date.now();
  const k = keys(req.ip, email);
  const acct = recent(k.account, now);
  const ip = recent(k.ip, now);
  let blockedUntil = 0;
  if (acct.length >= MAX_PER_ACCOUNT) blockedUntil = Math.max(blockedUntil, acct[acct.length - MAX_PER_ACCOUNT] + WINDOW_MS);
  if (ip.length >= MAX_PER_IP) blockedUntil = Math.max(blockedUntil, ip[ip.length - MAX_PER_IP] + WINDOW_MS);
  if (blockedUntil > now) {
    const secs = Math.ceil((blockedUntil - now) / 1000);
    res.set('Retry-After', String(secs));
    throw new ApiError(429, `Too many failed sign-in attempts. Try again in ${Math.ceil(secs / 60)} minute(s).`);
  }
}

export function recordLoginFailure(req, email) {
  const now = Date.now();
  const k = keys(req.ip, email);
  for (const key of [k.account, k.ip]) failures.set(key, [...recent(key, now), now]);
  if (failures.size > 10000) { // keep memory bounded
    for (const key of failures.keys()) { recent(key, now); if (failures.size <= 5000) break; }
  }
}

export function clearLoginFailures(req, email) {
  failures.delete(keys(req.ip, email).account);
}
