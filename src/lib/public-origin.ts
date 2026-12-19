import 'server-only'

/**
 * The CRM's public address (e.g. https://crm.svishrealty.com) for links given
 * to outside services. APP_URL wins; otherwise the address the request came
 * in on (behind a proxy, its X-Forwarded headers).
 */
export function publicOrigin(request: Request) {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, '')
  if (configured && /^https?:\/\//.test(configured)) return configured
  const url = new URL(request.url)
  const host = request.headers.get('x-forwarded-host')?.split(',')[0].trim() || request.headers.get('host') || url.host
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0].trim() || url.protocol.replace(':', '')
  return `${proto}://${host}`
}
