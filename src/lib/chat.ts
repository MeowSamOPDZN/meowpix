// Chat state: one conversation is a list of turns. Chats persist in
// localStorage so a sprite made yesterday is still there tomorrow.
import type { SpriteData } from './model'

export type MessageStatus = 'generating' | 'complete' | 'error' | 'cancelled'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  prompt: string
  status: MessageStatus
  progress: number
  sprite: SpriteData | null
  createdAt: number
}

export interface Chat {
  id: string
  title: string
  messages: ChatMessage[]
  createdAt: number
}

const STORAGE_KEY = 'meopix-chats-v1'

export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

export function newChat(): Chat {
  return { id: newId(), title: 'New sprite', messages: [], createdAt: Date.now() }
}

export function loadChats(): Chat[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Chat[]
    if (!Array.isArray(parsed)) return []
    return parsed.filter((c) => c && Array.isArray(c.messages))
  } catch {
    return []
  }
}

export function saveChats(chats: Chat[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(chats))
  } catch {
    /* storage full or unavailable, chats just do not persist */
  }
}

export function chatTitle(prompt: string): string {
  const t = prompt.trim()
  return t.length > 42 ? t.slice(0, 42) + '…' : t
}
