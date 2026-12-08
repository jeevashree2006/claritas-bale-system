/** Standard response envelope used by every endpoint: { success, data, message } */
export const ok = (res, data = null, message = 'OK', status = 200) => res.status(status).json({ success: true, data, message });

/** Error with an HTTP status; thrown in services and handled by errorHandler. */
export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** Wraps an async route handler so rejected promises reach the error handler. */
export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
