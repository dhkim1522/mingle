import { TransferBudget } from './transfers'

// Two pictures are decoded at once in the whole server, so uploads never take every thread or the memory.
const decoders = new TransferBudget(2)

/**
 * Decodes a picture once there is room, and stops waiting after `wait`. Without an answer in time there is none.
 * The room is taken until the decoder itself ends, so one that hangs still counts.
 */
export async function decoding<T>(job: () => Promise<T>, wait = 5000, room = decoders) {
  const until = performance.now() + wait
  const release = await room.take(1, wait)
  if (!release) return
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), Math.max(0, until - performance.now()))
  })
  return Promise.race([job().finally(release), late]).finally(() => clearTimeout(timer))
}

/** What the first bytes say, whatever the name is. An SVG or anything else that has to be drawn is none of these. */
export function pictureFormat(file: Buffer) {
  if (file.toString('hex', 0, 8) === '89504e470d0a1a0a') return 'png'
  if (file.toString('hex', 0, 3) === 'ffd8ff') return 'jpeg'
  if (/^GIF8[79]a$/.test(file.toString('latin1', 0, 6))) return 'gif'
  if (file.toString('latin1', 0, 4) === 'RIFF' && file.toString('latin1', 8, 12) === 'WEBP') return 'webp'
}
