import { AwsClient } from 'aws4fetch'

const bucket = 'mingle-files'
export interface StorageTarget {
  /** Address of the bucket, without a trailing slash. */
  url: string
  signer: AwsClient
}
/**
 * The one file store named by the S3_* settings. Only a Supabase project or a Cloudflare R2 account is
 * accepted, so a wrong address never receives a company's files or a signed request.
 */
export function storageTarget(env: Record<string, string | undefined>): StorageTarget {
  const setting = (name: string) => {
    const value = env[name]
    if (!value) throw Error('Missing setting ' + name)
    return value
  }
  const endpoint = new URL(setting('S3_ENDPOINT'))
  const path = endpoint.pathname.replace(/\/$/, '')
  const plain =
    endpoint.protocol === 'https:' &&
    !(endpoint.port || endpoint.username || endpoint.password || endpoint.search || endpoint.hash)
  const r2 = /^[0-9a-f]{32}\.r2\.cloudflarestorage\.com$/.test(endpoint.hostname) && path === ''
  const supabase = endpoint.hostname.endsWith('.supabase.co') && path === '/storage/v1/s3'
  if (!plain || !(r2 || supabase)) throw Error('Invalid setting S3_ENDPOINT')
  return {
    url: `${endpoint.origin}${path}/${bucket}`,
    signer: new AwsClient({
      accessKeyId: setting('S3_ACCESS_KEY_ID'),
      secretAccessKey: setting('S3_SECRET_ACCESS_KEY'),
      // R2 has one region. A region left over from the previous store would fail every request.
      region: r2 ? 'auto' : setting('S3_REGION'),
      service: 's3',
      retries: 0,
    }),
  }
}
