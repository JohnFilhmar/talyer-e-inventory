import logger from './logger.js';

/**
 * The part of a detailed error that is safe to log: which field, which code,
 * which rule. Anything else an entry carries (ids, names) stays in the reply.
 */
const loggable = (entry) =>
  entry && typeof entry === 'object'
    ? { field: entry.field, code: entry.code, message: entry.message }
    : { message: String(entry) };

class ApiResponse {
  /**
   * Send success response
   * @param {Object} res - Express response object
   * @param {Number} statusCode - HTTP status code
   * @param {String} message - Success message
   * @param {Object|Array} data - Response data
   * @param {Object} meta - Additional metadata (pagination, etc.)
   */
  static success(res, statusCode = 200, message = 'Success', data = null, meta = {}) {
    const response = {
      success: true,
      message,
      ...(data !== null && { data }),
      meta: {
        timestamp: new Date().toISOString(),
        ...meta
      }
    };

    return res.status(statusCode).json(response);
  }

  /**
   * Send error response
   * @param {Object} res - Express response object
   * @param {Number} statusCode - HTTP status code
   * @param {String} message - Error message
   * @param {Array} errors - Array of detailed errors
   */
  static error(res, statusCode = 500, message = 'An error occurred', errors = []) {
    // pino-http records only the status code, so a refusal could not be
    // explained from the logs. Log 4xx replies with their reason: the message
    // and each detail's field, code and rule, never the submitted values.
    if (statusCode >= 400 && statusCode < 500) {
      logger.warn(
        {
          reqId: res.req?.id,
          status: statusCode,
          reason: message,
          ...(errors.length > 0 && { errors: errors.map(loggable) }),
        },
        'request refused'
      );
    }

    const response = {
      success: false,
      message,
      ...(errors.length > 0 && { errors }),
      meta: {
        timestamp: new Date().toISOString()
      }
    };

    return res.status(statusCode).json(response);
  }

  /**
   * Send paginated response
   * @param {Object} res - Express response object
   * @param {Array} data - Array of items
   * @param {Number} page - Current page number
   * @param {Number} limit - Items per page
   * @param {Number} total - Total number of items
   * @param {String} message - Success message
   */
  static paginate(res, data, page, limit, total, message = 'Data retrieved successfully') {
    const totalPages = Math.ceil(total / limit);

    const response = {
      success: true,
      message,
      data,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: totalPages
      },
      meta: {
        timestamp: new Date().toISOString()
      }
    };

    return res.status(200).json(response);
  }
}

export default ApiResponse;
