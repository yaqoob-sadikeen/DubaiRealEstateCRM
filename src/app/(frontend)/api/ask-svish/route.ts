import config from '@payload-config'
import { getPayload } from 'payload'
import { getCurrentAppUser } from '@/lib/app-auth'
import { projectId, publicAnonKey } from '../../../../../utils/supabase/info'

type IncomingMessage = {
  role?: unknown
  content?: unknown
}

const cleanText = (value: unknown, max: number) =>
  typeof value === 'string' ? value.trim().slice(0, max) : ''

export async function POST(request: Request) {
  const user = await getCurrentAppUser()
  if (!user) {
    return Response.json({ ok: false, error: 'Please sign in to use Ask Svish.' }, { status: 401 })
  }

  try {
    const siteUrl = process.env.FIGMA_PUBLIC_URL
    if (!siteUrl) {
      return Response.json(
        { ok: false, error: 'Ask Svish is not configured for this site.' },
        { status: 503 },
      )
    }
    const siteOrigin = new URL(siteUrl).origin

    const body = (await request.json()) as {
      question?: unknown
      messages?: IncomingMessage[]
      conversationId?: unknown
    }
    const question = cleanText(body.question, 1500)
    if (!question) {
      return Response.json({ ok: false, error: 'Enter a question for Ask Svish.' }, { status: 400 })
    }

    const messages = Array.isArray(body.messages)
      ? body.messages
          .slice(-10)
          .map((message) => ({
            role: message.role === 'assistant' ? ('assistant' as const) : ('user' as const),
            content: cleanText(message.content, 2500),
          }))
          .filter((message) => message.content)
      : []
    const conversationId = cleanText(body.conversationId, 80)

    const payload = await getPayload({ config })
    const protectedDocuments =
      user.role === 'admin' || user.role === 'manager'
        ? payload.find({
            collection: 'protected-documents',
            depth: 1,
            pagination: false,
            overrideAccess: false,
            user,
          })
        : Promise.resolve({ docs: [] })

    const [leads, activities, tasks, privateNotes, documents] = await Promise.all([
      payload.find({
        collection: 'leads',
        depth: 2,
        pagination: false,
        sort: '-updatedAt',
        overrideAccess: false,
        user,
      }),
      payload.find({
        collection: 'activities',
        depth: 2,
        pagination: false,
        sort: '-occurredAt',
        overrideAccess: false,
        user,
      }),
      payload.find({
        collection: 'crm-tasks',
        depth: 2,
        pagination: false,
        sort: 'dueAt',
        overrideAccess: false,
        user,
      }),
      payload.find({
        collection: 'private-notes',
        depth: 1,
        pagination: false,
        sort: '-updatedAt',
        overrideAccess: false,
        user,
      }),
      protectedDocuments,
    ])

    const crmContext = {
      generatedAt: new Date().toISOString(),
      viewer: {
        id: user.id,
        name: user.name,
        role: user.role,
        team: user.team,
      },
      leads: leads.docs,
      activities: activities.docs,
      tasks: tasks.docs,
      privateNotes: privateNotes.docs,
      documentMetadata: documents.docs.map((document) => ({
        id: document.id,
        title: document.title,
        documentType: document.documentType,
        lead: document.lead,
        uploadedBy: document.uploadedBy,
        createdAt: document.createdAt,
      })),
    }

    const functionResponse = await fetch(
      `https://${projectId}.supabase.co/functions/v1/make-server-a994d862/ask-svish`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${publicAnonKey}`,
          apikey: publicAnonKey,
          'Content-Type': 'application/json',
          Origin: siteOrigin,
        },
        body: JSON.stringify({
          question,
          messages,
          conversationId,
          userId: String(user.id),
          crmContext,
        }),
        cache: 'no-store',
      },
    )

    const responseText = await functionResponse.text()
    let result: {
      answer?: string
      conversationId?: string
      error?: string
    }
    try {
      result = JSON.parse(responseText) as typeof result
    } catch {
      result = {}
    }
    if (!functionResponse.ok || !result.answer) {
      return Response.json(
        {
          ok: false,
          error:
            result.error ||
            (functionResponse.ok
              ? 'Ask Svish returned an incomplete response.'
              : 'Ask Svish could not reach the AI service.'),
        },
        { status: 502 },
      )
    }
    return Response.json({
      ok: true,
      answer: result.answer,
      conversationId: result.conversationId,
    })
  } catch {
    return Response.json(
      { ok: false, error: 'Ask Svish could not load the CRM context.' },
      { status: 500 },
    )
  }
}
