import { createHmac } from 'crypto'
import { afterEach, describe, expect, it } from 'vitest'
import type { PropertyItem } from '@/lib/crm-types'
import {
  buildFeedXml,
  cdata,
  feedTime,
  listingReference,
  looksLikeFeedToken,
  portalBlocker,
  type FeedListing,
} from '@/lib/portal-feed'
import { propertyShareText, shareActivityText, sharedPhotoName, shorten } from '@/lib/property-share'
import { sendOpeningTemplate, sendText, setWhatsAppFetchForTests, validSignature } from '@/lib/whatsapp'
import { parseWebhook, statusMovesForward, toWhatsAppNumber, windowOpen } from '@/lib/whatsapp-format'

const property = (over: Partial<PropertyItem> = {}): PropertyItem => ({
  id: 'p1',
  title: 'Marina Vista · Tower 2',
  developer: 'Emaar',
  project: 'Marina Vista',
  area: 'Dubai Marina',
  propertyType: 'apartment',
  bedrooms: 2,
  bathrooms: 2,
  sizeSqft: 1148,
  priceAED: 2_480_000,
  market: 'off-plan',
  status: 'available',
  handover: 'Q4 2027',
  paymentPlan: '80/20',
  permitNumber: '7123456789',
  description: '',
  publishPropertyFinder: false,
  publishBayut: false,
  createdById: null,
  createdBy: '',
  photos: [],
  ...over,
})

describe('sharing a property', () => {
  it('writes the price, size, area and permit in a short message', () => {
    const text = propertyShareText(property({ description: 'Sea views from every room.' }), 'Sara Khan')
    expect(text).toBe(
      [
        'Marina Vista · Tower 2',
        'AED 2,480,000',
        '2 bedrooms · 2 baths · 1,148 sq ft · Apartment',
        'Dubai Marina',
        'Off-plan · Handover Q4 2027 · Payment plan 80/20',
        '',
        'Sea views from every room.',
        '',
        'Permit no. 7123456789',
        'Sara Khan, Svish Realty',
      ].join('\n'),
    )
  })

  it('handles studios, missing details and long descriptions', () => {
    const text = propertyShareText(
      property({
        title: 'JVC Studio',
        project: 'Binghatti Corner',
        bedrooms: 0,
        bathrooms: null,
        sizeSqft: null,
        market: 'ready',
        handover: '',
        paymentPlan: '',
        permitNumber: '',
        description: 'word '.repeat(200),
      }),
    )
    expect(text).toContain('Studio · Apartment')
    expect(text).toContain('Binghatti Corner, Dubai Marina')
    expect(text).not.toContain('Permit')
    expect(text.endsWith('Svish Realty')).toBe(true)
    const description = text.split('\n\n')[1]
    expect(description.length).toBeLessThanOrEqual(281)
    expect(description.endsWith('…')).toBe(true)
  })

  it('names photo files and the timeline note', () => {
    expect(sharedPhotoName(property(), 0, 'image/jpeg')).toBe('marina-vista-tower-2-1.jpg')
    expect(sharedPhotoName({ title: '***' }, 2, 'image/webp')).toBe('property-3.webp')
    expect(shareActivityText(property())).toBe('Shared Marina Vista · Tower 2 (AED 2,480,000)')
    expect(shorten('a short line', 100)).toBe('a short line')
  })
})

const listing = (over: Partial<FeedListing> = {}): FeedListing => ({
  id: '4f2a9c01-b7d3-4e2a-9c01-b7d34e2a9c01',
  title: 'Marina Vista · Tower 2',
  area: 'Dubai Marina',
  project: 'Marina Vista',
  developer: 'Emaar',
  propertyType: 'apartment',
  bedrooms: 2,
  bathrooms: 2,
  sizeSqft: 1148,
  priceAED: 2_480_000,
  market: 'off-plan',
  status: 'available',
  handover: 'Q4 2027',
  permitNumber: '7123456789',
  description: 'Sea views & a <big> balcony ]]> nice',
  publishPropertyFinder: true,
  publishBayut: false,
  updatedAt: new Date('2026-12-19T10:05:09Z'),
  photoIds: ['ph1', 'ph2'],
  agent: { id: 'u1', name: 'Sara Khan', email: 'sara@example.com' },
  ...over,
})

describe('portal feed', () => {
  it('gives each property a stable reference', () => {
    expect(listingReference('4f2a9c01-b7d3-4e2a-9c01-b7d34e2a9c01')).toBe('SR-4F2A9C01B7')
  })

  it('lists only ticked, available properties with a permit number', () => {
    expect(portalBlocker(listing(), 'property-finder')).toBeNull()
    expect(portalBlocker(listing(), 'bayut')).toBe('Not ticked for this portal')
    expect(portalBlocker(listing({ permitNumber: ' ' }), 'property-finder')).toBe('Needs a permit number')
    expect(portalBlocker(listing({ status: 'reserved' }), 'property-finder')).toBe('Only available properties are listed')
  })

  it('writes the XML portals read', () => {
    const xml = buildFeedXml(
      [
        listing(),
        listing({ id: 'aaaaaaaa-0000-0000-0000-000000000000', title: 'Sold one', status: 'sold' }),
        listing({ id: 'bbbbbbbb-0000-0000-0000-000000000000', title: 'Bayut only', publishPropertyFinder: false, publishBayut: true }),
        listing({
          id: 'cccccccc-0000-0000-0000-000000000000',
          title: 'Studio office',
          propertyType: 'office',
          bedrooms: 0,
          market: 'ready',
          photoIds: [],
          agent: null,
        }),
      ],
      'property-finder',
      (id) => `https://crm.example.com/api/portal-feed/pf_x/photos/${id}`,
      new Date('2026-12-19T12:00:00Z'),
    )
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<list last_update="2026-12-19 16:00:00" listing_count="2">')).toBe(true)
    expect(xml).toContain('<reference_number><![CDATA[SR-4F2A9C01B7]]></reference_number>')
    expect(xml).toContain('<permit_number><![CDATA[7123456789]]></permit_number>')
    expect(xml).toContain('<offering_type><![CDATA[RS]]></offering_type>')
    expect(xml).toContain('<property_type><![CDATA[AP]]></property_type>')
    expect(xml).toContain('<price>2480000</price>')
    expect(xml).toContain('<community><![CDATA[Dubai Marina]]></community>')
    expect(xml).toContain('<completion_status><![CDATA[off_plan]]></completion_status>')
    expect(xml).toContain('<email><![CDATA[sara@example.com]]></email>')
    expect(xml).toContain('<url last_update="2026-12-19 14:05:09"><![CDATA[https://crm.example.com/api/portal-feed/pf_x/photos/ph1]]></url>')
    // CDATA cannot be broken out of.
    expect(xml).toContain('<![CDATA[Sea views & a <big> balcony ]]]]><![CDATA[> nice]]>')
    // Commercial, studio, no photos, no agent.
    expect(xml).toContain('<offering_type><![CDATA[CS]]></offering_type>')
    expect(xml).toContain('<property_type><![CDATA[OF]]></property_type>')
    expect(xml).toContain('<bedroom>0</bedroom>')
    expect(xml).not.toContain('Sold one')
    expect(xml).not.toContain('Bayut only')
    expect(buildFeedXml([listing()], 'bayut', (id) => id)).toContain('listing_count="0"')
  })

  it('formats times in Dubai and checks tokens', () => {
    expect(feedTime(new Date('2026-12-31T22:30:00Z'))).toBe('2027-01-01 02:30:00')
    expect(cdata('a\u0000b')).toBe('<![CDATA[ab]]>')
    expect(looksLikeFeedToken(`pf_${'a'.repeat(32)}`)).toBe(true)
    expect(looksLikeFeedToken(`by_${'a'.repeat(32)}`)).toBe(true)
    expect(looksLikeFeedToken(`xx_${'a'.repeat(32)}`)).toBe(false)
    expect(looksLikeFeedToken('pf_short')).toBe(false)
  })
})

describe('WhatsApp numbers and the 24-hour window', () => {
  it('turns numbers into the international form', () => {
    expect(toWhatsAppNumber('050 123 4567')).toBe('971501234567')
    expect(toWhatsAppNumber('50 123 4567')).toBe('971501234567')
    expect(toWhatsAppNumber('+971 50 123 4567')).toBe('971501234567')
    expect(toWhatsAppNumber('00971501234567')).toBe('971501234567')
    expect(toWhatsAppNumber('+91 98765 43210')).toBe('919876543210')
    expect(toWhatsAppNumber('12345')).toBeNull()
    expect(toWhatsAppNumber('')).toBeNull()
  })

  it('knows when free text is allowed', () => {
    const now = new Date('2026-12-19T12:00:00Z')
    expect(windowOpen(new Date('2026-12-18T12:30:00Z'), now)).toBe(true)
    expect(windowOpen(new Date('2026-12-18T11:59:00Z'), now)).toBe(false)
    expect(windowOpen(null, now)).toBe(false)
  })

  it('never moves a delivery state backwards', () => {
    expect(statusMovesForward('sent', 'delivered')).toBe(true)
    expect(statusMovesForward('read', 'delivered')).toBe(false)
    expect(statusMovesForward('delivered', 'failed')).toBe(true)
  })
})

describe('WhatsApp webhook', () => {
  const payload = (phoneNumberId = 'PN1') => ({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'WABA',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '97140000000', phone_number_id: phoneNumberId },
              contacts: [{ profile: { name: 'Priya' }, wa_id: '971501234567' }],
              messages: [
                { from: '971501234567', id: 'wamid.1', timestamp: '1766145600', type: 'text', text: { body: 'Yes, Saturday works' } },
                { from: '971501234567', id: 'wamid.2', timestamp: '1766145660', type: 'image', image: { caption: 'my ID' } },
                { from: '971501234567', id: 'wamid.3', timestamp: '1766145660', type: 'interactive', interactive: { button_reply: { title: 'Call me' } } },
              ],
              statuses: [
                { id: 'wamid.out', status: 'read', timestamp: '1766145700', recipient_id: '971501234567' },
                { id: 'wamid.out2', status: 'failed', timestamp: '1766145700', errors: [{ code: 131026, title: 'Message undeliverable' }] },
                { id: 'wamid.out3', status: 'deleted' },
              ],
            },
          },
        ],
      },
    ],
  })

  it('reads replies and delivery updates', () => {
    const { messages, statuses } = parseWebhook(payload(), 'PN1')
    expect(messages.map((m) => m.text)).toEqual(['Yes, Saturday works', '[Photo] my ID', 'Call me'])
    expect(messages[0]).toMatchObject({ id: 'wamid.1', from: '971501234567', profileName: 'Priya' })
    expect(messages[0].at.toISOString()).toBe('2025-12-19T12:00:00.000Z')
    expect(statuses).toEqual([
      expect.objectContaining({ id: 'wamid.out', status: 'read', error: '' }),
      expect.objectContaining({ id: 'wamid.out2', status: 'failed', error: 'Message undeliverable' }),
    ])
  })

  it('ignores other business numbers and junk', () => {
    expect(parseWebhook(payload('OTHER'), 'PN1').messages).toHaveLength(0)
    expect(parseWebhook(null)).toEqual({ messages: [], statuses: [] })
    expect(parseWebhook({ entry: 'x' })).toEqual({ messages: [], statuses: [] })
  })

  it('checks the signature against the raw body', () => {
    const body = JSON.stringify(payload())
    const good = `sha256=${createHmac('sha256', 'app-secret').update(body).digest('hex')}`
    expect(validSignature(body, good, 'app-secret')).toBe(true)
    expect(validSignature(`${body} `, good, 'app-secret')).toBe(false)
    expect(validSignature(body, good, 'other-secret')).toBe(false)
    expect(validSignature(body, null, 'app-secret')).toBe(false)
    expect(validSignature(body, 'sha256=zz', 'app-secret')).toBe(false)
  })
})

describe('sending through the Cloud API', () => {
  afterEach(() => {
    setWhatsAppFetchForTests(null)
    delete process.env.WHATSAPP_TOKEN
    delete process.env.WHATSAPP_PHONE_NUMBER_ID
    delete process.env.WHATSAPP_OPENING_TEMPLATE
  })

  it('posts text and templates, and explains refusals', async () => {
    process.env.WHATSAPP_TOKEN = 'token-1'
    process.env.WHATSAPP_PHONE_NUMBER_ID = 'PN1'
    process.env.WHATSAPP_OPENING_TEMPLATE = 'svish_intro'
    const calls: Array<{ url: string; init: RequestInit }> = []
    let reply: { status: number; body: unknown } = { status: 200, body: { messages: [{ id: 'wamid.sent' }] } }
    setWhatsAppFetchForTests((async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response(JSON.stringify(reply.body), { status: reply.status })
    }) as unknown as typeof fetch)

    expect(await sendText('971501234567', 'Hello')).toEqual({ ok: true, messageId: 'wamid.sent' })
    expect(calls[0].url).toBe('https://graph.facebook.com/v23.0/PN1/messages')
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer token-1')
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({
      messaging_product: 'whatsapp',
      to: '971501234567',
      type: 'text',
      text: { body: 'Hello' },
    })

    await sendOpeningTemplate('971501234567', 'Priya', 'Sara Khan')
    expect(JSON.parse(String(calls[1].init.body)).template).toEqual({
      name: 'svish_intro',
      language: { code: 'en' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: 'Priya' }, { type: 'text', text: 'Sara Khan' }] }],
    })

    reply = { status: 400, body: { error: { code: 131047, message: 'Re-engagement message' } } }
    const refused = await sendText('971501234567', 'Hello again')
    expect(refused).toMatchObject({ ok: false, code: 131047 })
    expect(refused.ok === false && refused.error).toContain('last 24 hours')
  })
})
