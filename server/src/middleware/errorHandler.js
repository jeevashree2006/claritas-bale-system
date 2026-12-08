import { env } from '../config/env.js';

// mysql2 / network error codes that mean "the database can't be used right now"
const DB_DOWN_CODES = [
  'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EHOSTUNREACH', 'PROTOCOL_CONNECTION_LOST',
  'ER_ACCESS_DENIED_ERROR', 'ER_DBACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR', 'ER_NO_SUCH_TABLE',
  'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED', 'HANDSHAKE_SSL_ERROR',
];

export function notFound(req, res) {
  res.status(404).json({ success: false, data: null, message: `Route not found: ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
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
