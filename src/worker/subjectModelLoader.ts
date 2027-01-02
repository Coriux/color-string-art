export interface ModelSource {
  url: string
  expectedBytes: number
  expectedSha256: string
  cacheName: string
  fetchModel: (url: string) => Promise<Response>
  cacheStorage: CacheStorage | undefined
}

async function sha256Of(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function readWithProgress(response: Response, total: number, onProgress: (loaded: number, total: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const reader = response.body?.getReader()
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer())
    onProgress(bytes.byteLength, total)
    return bytes
  }
  const chunks: Uint8Array[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.byteLength
    onProgress(loaded, total)
  }
  const bytes = new Uint8Array(loaded)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

export async function loadModelBytes(source: ModelSource, onProgress: (loaded: number, total: number) => void): Promise<ArrayBuffer> {
  const cache = source.cacheStorage ? await source.cacheStorage.open(source.cacheName) : undefined
  const cached = await cache?.match(source.url)
  if (cached) {
    const cachedBytes = await cached.arrayBuffer()
    if ((await sha256Of(cachedBytes)) === source.expectedSha256) return cachedBytes
    await cache?.delete(source.url)
  }
  const response = await source.fetchModel(source.url)
  if (!response.ok) throw new Error(`Model download failed (HTTP ${response.status})`)
  const announced = Number(response.headers.get('content-length'))
  const total = Number.isFinite(announced) && announced > 0 ? announced : source.expectedBytes
  const bytes = await readWithProgress(response, total, onProgress)
  if (bytes.byteLength !== source.expectedBytes) throw new Error(`Model download incomplete (${bytes.byteLength} of ${source.expectedBytes} bytes)`)
  if ((await sha256Of(bytes.buffer)) !== source.expectedSha256) throw new Error('Model download damaged (checksum mismatch)')
  try {
    await cache?.put(source.url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.byteLength) } }))
  } catch {
    return bytes.buffer
  }
  return bytes.buffer
}
