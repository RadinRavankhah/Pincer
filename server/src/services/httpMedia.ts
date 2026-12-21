import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { notFound } from '../errors'

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.json': 'application/json',
}

export function mimeForFile(filePath: string): string {
  const match = /\.[A-Za-z0-9]+$/.exec(filePath)
  const ext = match ? match[0].toLowerCase() : ''
  return MIME[ext] ?? 'application/octet-stream'
}

export type ParsedRange = { start: number; end: number } | null | 'invalid'

/**
 * Parses a single `Range: bytes=…` header against a file size. Returns null when there is
 * no range, `'invalid'` for malformed/unsatisfiable ranges (→ 416), or inclusive bounds.
 */
export function parseRangeHeader(header: string | undefined, size: number): ParsedRange {
  if (header === undefined || header.trim() === '') return null
  if (size <= 0) return 'invalid'
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  if (!match) return 'invalid'
  const rawStart = match[1] ?? ''
  const rawEnd = match[2] ?? ''
  if (rawStart === '' && rawEnd === '') return 'invalid'

  if (rawStart === '') {
    const suffix = Number(rawEnd)
    if (!Number.isInteger(suffix) || suffix <= 0) return 'invalid'
    const start = Math.max(0, size - suffix)
    return { start, end: size - 1 }
  }

  const start = Number(rawStart)
  if (!Number.isInteger(start) || start < 0 || start >= size) return 'invalid'
  let end = rawEnd === '' ? size - 1 : Number(rawEnd)
  if (!Number.isInteger(end) || end < start) return 'invalid'
  if (end >= size) end = size - 1
  return { start, end }
}

/** Streams a media file with `Accept-Ranges`, single-range 206 support, and JSON 416. */
export async function sendMediaFile(
  request: FastifyRequest,
  reply: FastifyReply,
  filePath: string,
): Promise<FastifyReply> {
  let size = 0
  try {
    const info = await stat(filePath)
    if (!info.isFile()) throw new Error('not a file')
    size = info.size
  } catch {
    throw notFound('file_missing', 'That file is not on disk anymore.')
  }

  reply.header('Accept-Ranges', 'bytes')
  reply.header('Content-Type', mimeForFile(filePath))

  const range = parseRangeHeader(
    typeof request.headers.range === 'string' ? request.headers.range : undefined,
    size,
  )
  if (range === 'invalid') {
    return reply
      .code(416)
      .header('Content-Type', 'application/json; charset=utf-8')
      .header('Content-Range', `bytes */${size}`)
      .send({ error: 'range_not_satisfiable' })
  }

  if (request.method === 'HEAD') {
    return reply.header('Content-Length', size).send()
  }

  if (range) {
    return reply
      .code(206)
      .header('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
      .header('Content-Length', range.end - range.start + 1)
      .send(createReadStream(filePath, { start: range.start, end: range.end }))
  }

  return reply.header('Content-Length', size).send(createReadStream(filePath))
}
