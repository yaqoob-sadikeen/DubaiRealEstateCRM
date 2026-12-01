export type AskSvishMessage = {
  role: 'user' | 'assistant'
  content: string
}

type AskSvishResponse = {
  ok: boolean
  answer?: string
  conversationId?: string
  error?: string
}

export async function askSvish(
  question: string,
  messages: AskSvishMessage[],
  conversationId?: string,
) {
  const response = await fetch('/api/ask-svish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, messages: messages.slice(-10), conversationId }),
  })
  const result = (await response.json()) as AskSvishResponse
  if (!response.ok || !result.ok || !result.answer) {
    throw new Error(result.error || 'Ask Svish is unavailable right now.')
  }
  return {
    answer: result.answer,
    conversationId: result.conversationId || conversationId || '',
  }
}
