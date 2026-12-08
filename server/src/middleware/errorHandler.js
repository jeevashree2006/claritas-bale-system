import { env } from '../config/env.js';

// mysql2 / network error codes that mean "the database can't be used right now"
const DB_DOWN_CODES = [
  'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EHOSTUNREACH', 'PROTOCOL_CONNECTION_LOST',
  'ER_ACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR', 'ER_NO_SUCH_TABLE',
  'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED', 'HANDSHAKE_SSL_ERROR',
];

const DB_CONSTRAINT_ERRORS = {
  ER_DUP_ENTRY: { status: 409, message: 'A record with the same unique value already exists' },
  ER_NO_REFERENCED_ROW_2: { status: 400, message: 'A selected reference (vendor, warehouse, grade, machine…) does not exist' },
  ER_ROW_IS_REFERENCED_2: { status: 409, message: 'This record is used by other records and cannot be removed' },
  ER_CHECK_CONSTRAINT_VIOLATED: { status: 400, message: 'One of the values breaks a data rule (check quantities)' },
  ER_TRUNCATED_WRONG_VALUE: { status: 400, message: 'One of the values has the wrong format' },
  ER_DATA_TOO_LONG: { status: 400, message: 'One of the values is too long' },
};

export function notFound(req, res) {
  res.status(404).json({ success: false, data: null, message: `Route not found: ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  // Constraint errors from MySQL become readable client errors instead of 500s
  const mapped = DB_CONSTRAINT_ERRORS[err.code];
  if (mapped && !err.status) {
    return res.status(mapped.status).json({ success: false, data: null, message: mapped.message });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, data: null, message: 'Request body is not valid JSON' });
  }
  const status = err.status || 500;
  if (status >= 500) console.error('[error]', err);
  const dbDown = DB_DOWN_CODES.includes(err.code);
  res.status(dbDown ? 503 : status).json({
    success: false,
    data: null,
    message: dbDown ? 'Database is not reachable. Check DB settings in server/.env.' : status >= 500 ? 'Something went wrong on the server' : err.message,
    ...(err.details ? { details: err.details } : {}),
    ...(env.nodeEnv === 'development' && status >= 500 ? { error: err.message } : {}),
  });
}
