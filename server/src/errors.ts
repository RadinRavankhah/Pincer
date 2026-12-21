export type ErrorDetails = Record<string, unknown>

/** Error with an HTTP status and a stable machine-readable code; the app error handler renders it. */
export class ApiError extends Error {
  readonly statusCode: number
  readonly code: string
  readonly details?: ErrorDetails

  constructor(statusCode: number, code: string, message?: string, details?: ErrorDetails) {
    super(message ?? code)
    this.name = 'ApiError'
    this.statusCode = statusCode
    this.code = code
    this.details = details
  }
}

export const badRequest = (code: string, message?: string, details?: ErrorDetails): ApiError =>
  new ApiError(400, code, message, details)

export const forbidden = (code: string, message?: string): ApiError =>
  new ApiError(403, code, message)

export const notFound = (code: string, message?: string): ApiError =>
  new ApiError(404, code, message)

export const conflict = (code: string, message?: string, details?: ErrorDetails): ApiError =>
  new ApiError(409, code, message, details)
