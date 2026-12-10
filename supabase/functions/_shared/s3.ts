// The media bucket through its S3 API: Cloudflare R2, or Supabase Storage's S3 endpoint, picked only by the S3_* secrets.
// Path-style URLs ({S3_ENDPOINT}/{S3_BUCKET}/{key}) work on both.
import { AwsClient } from 'npm:aws4fetch@1.0.20';

const env = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
};
// Built per call, so a missing secret fails the request that needs it rather than the whole function at boot.
const client = () =>
  new AwsClient({
    accessKeyId: env('S3_ACCESS_KEY_ID'),
    secretAccessKey: env('S3_SECRET_ACCESS_KEY'),
    region: env('S3_REGION'),
    service: 's3',
  });
const bucket = () => `${env('S3_ENDPOINT').replace(/\/+$/, '')}/${env('S3_BUCKET')}`;

/**
 * A URL that lets whoever holds it GET or PUT one object for `seconds`. Every header passed is signed (aws4fetch
 * leaves content-type and content-length out unless told otherwise), so a PUT must send exactly these.
 */
export async function presign(method: 'GET' | 'PUT', key: string, seconds: number, headers: Record<string, string> = {}) {
  const url = new URL(`${bucket()}/${key}`);
  url.searchParams.set('X-Amz-Expires', String(seconds));
  const signed = await client().sign(url, { method, headers, aws: { signQuery: true, allHeaders: true } });
  return signed.url;
}

/** One page of keys under a prefix, and the token for the next page (undefined on the last one). */
export async function list(prefix: string, token?: string) {
  const url = new URL(bucket());
  url.searchParams.set('list-type', '2');
  url.searchParams.set('prefix', prefix);
  if (token) url.searchParams.set('continuation-token', token);
  const res = await client().fetch(url);
  if (!res.ok) throw new Error(`list ${prefix}: ${res.status}`);
  const xml = await res.text();
  // Our keys are uuids, digits, dots and slashes, so there is nothing to unescape.
  return {
    keys: [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1]),
    next: xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1],
  };
}

/** The size of one object, or null when there is none. */
export async function head(key: string) {
  const res = await client().fetch(`${bucket()}/${key}`, { method: 'HEAD' });
  await res.body?.cancel();
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`head ${key}: ${res.status}`);
  return Number(res.headers.get('content-length'));
}

/** Deletes one object. Already gone counts as done. */
export async function remove(key: string) {
  const res = await client().fetch(`${bucket()}/${key}`, { method: 'DELETE' });
  await res.body?.cancel();
  if (!res.ok && res.status !== 404) throw new Error(`delete ${key}: ${res.status}`);
}
