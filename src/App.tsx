// Meopix as a premium AI chat app: beUI ChatApp shell, AI sidebar with
// the conversation list, beUI message stream and prompt composer, and
// the same PixelQuill engine underneath as the old single-file site.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Dices, MessageSquarePlus, PanelLeft, Sparkles, Trash2 } from 'lucide-react'
import { ChatApp } from '@/components/agents/chat-app'
import { AISidebar, type SidebarResource } from '@/components/agents/ai-sidebar'
import { MessageGroup } from '@/components/agents/message'
import { MessageScroller } from '@/components/agents/message-scroller'
import { PromptInput } from '@/components/agents/prompt-input'
import { ThinkingShimmer } from '@/components/agents/loading-states/thinking-shimmer'
import {
  AnimatedSidebar,
  AnimatedSidebarContent,
  AnimatedSidebarFooter,
  AnimatedSidebarGroup,
  AnimatedSidebarGroupContent,
  AnimatedSidebarGroupLabel,
  AnimatedSidebarInset,
  AnimatedSidebarMenu,
  AnimatedSidebarMenuButton,
  AnimatedSidebarMenuItem,
  AnimatedSidebarRail,
  AnimatedSidebarTrigger,
} from '@/components/motion/animated-sidebar'
import { AnimatedToastStack } from '@/components/motion/animated-toast-stack'
import { useAnimatedToastStack } from '@/components/motion/animated-toast-stack/use-animated-toast-stack'
import { ThemeToggle } from '@/components/motion/theme-toggle'
import { engine, TOTAL_POSITIONS, type DownloadProgress } from '@/lib/model'
import {
  chatTitle,
  loadChats,
  newChat,
  newId,
  saveChats,
  type Chat,
  type ChatMessage,
} from '@/lib/chat'
import ChatMessageView from '@/components/ChatMessageView'
import EmptyState from '@/components/EmptyState'
import ModelModal from '@/components/ModelModal'
import type { SpriteCanvasHandle } from '@/components/SpriteCanvas'

type ModelState = 'booting' | 'ready' | 'needs-download'

const SUGGESTIONS = [
  'cute teal slime',
  'golden sword',
  'totem of undying reimagined',
  'aesthetic white cat',
  'tiny blue robot',
  'red mushroom house',
]

function pickSuggestion(): string {
  return SUGGESTIONS[Math.floor(Math.random() * SUGGESTIONS.length)]
}

export default function App() {
  const [chats, setChats] = useState<Chat[]>(() => loadChats())
  const [activeChatId, setActiveChatId] = useState<string | null>(() => {
    const saved = loadChats()
    return saved.length > 0 ? saved[0].id : null
  })
  const [modelState, setModelState] = useState<ModelState>('booting')
  const [modalOpen, setModalOpen] = useState(false)
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress | null>(null)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const [generating, setGenerating] = useState(false)

  const cancelSignal = useRef({ cancelled: false })
  const livePaintRef = useRef<SpriteCanvasHandle | null>(null)
  const booted = useRef(false)

  const { toasts, showToast, dismissToast, pause, resume } = useAnimatedToastStack()

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) ?? null,
    [chats, activeChatId],
  )

  // chats persist on the device
  useEffect(() => {
    saveChats(chats)
  }, [chats])

  // boot the model once: load the saved files, or ask to download
  useEffect(() => {
    if (booted.current) return
    booted.current = true
    let alive = true
    engine
      .loadStored()
      .then((ok) => {
        if (!alive) return
        if (ok) {
          setModelState('ready')
          showToast({
            title: 'Model ready',
            description: 'Your saved model loaded — describe a sprite and hit Send.',
            status: 'success',
          })
        } else {
          setModelState('needs-download')
          setModalOpen(true)
        }
      })
      .catch(() => {
        if (!alive) return
        setModelState('needs-download')
        setModalOpen(true)
      })
    return () => {
      alive = false
    }
  }, [showToast])

  const updateMessage = useCallback((chatId: string, messageId: string, patch: Partial<ChatMessage>) => {
    setChats((prev) =>
      prev.map((c) =>
        c.id === chatId
          ? { ...c, messages: c.messages.map((m) => (m.id === messageId ? { ...m, ...patch } : m)) }
          : c,
      ),
    )
  }, [])

  // one generation into an assistant message, live-painting its canvas
  const runGeneration = useCallback(
    async (chatId: string, aiId: string, prompt: string) => {
      cancelSignal.current = { cancelled: false }
      setGenerating(true)
      // the engine calls onStep 289 times per sprite; pushing every one
      // through React re-renders the whole chat each time and that alone
      // makes generation crawl on a phone, so only update when the shown
      // percent actually changes
      let lastPct = -1
      try {
        const result = await engine.generate(prompt, {
          onStep: (done) => {
            const pct = Math.round((done / TOTAL_POSITIONS) * 100)
            if (pct === lastPct) return
            lastPct = pct
            updateMessage(chatId, aiId, { progress: pct })
          },
          onPaint: (pal, slot) => livePaintRef.current?.paint(pal, slot),
          signal: cancelSignal.current,
        })
        if (result === null) {
          updateMessage(chatId, aiId, { status: 'cancelled' })
          return
        }
        updateMessage(chatId, aiId, { status: 'complete', progress: 100, sprite: result })
      } catch (e) {
        console.error(e)
        updateMessage(chatId, aiId, { status: 'error' })
        showToast({ title: 'Generation failed', description: 'Please try again.', status: 'error' })
      } finally {
        setGenerating(false)
      }
    },
    [showToast, updateMessage],
  )

  const send = useCallback(
    (rawPrompt: string) => {
      const prompt = rawPrompt.trim()
      if (!prompt || !engine.modelReady || generating) return
      // make sure there is a chat to put this turn in
      let chatId = activeChatId
      if (!chatId || !chats.some((c) => c.id === chatId)) {
        const chat = newChat()
        chatId = chat.id
        setChats((prev) => [chat, ...prev])
        setActiveChatId(chatId)
      }
      const targetId = chatId
      const userMsg: ChatMessage = {
        id: newId(),
        role: 'user',
        prompt,
        status: 'complete',
        progress: 100,
        sprite: null,
        createdAt: Date.now(),
      }
      const aiMsg: ChatMessage = {
        id: newId(),
        role: 'assistant',
        prompt,
        status: 'generating',
        progress: 0,
        sprite: null,
        createdAt: Date.now(),
      }
      setChats((prev) =>
        prev.map((c) => {
          if (c.id !== targetId) return c
          const title = c.messages.length === 0 ? chatTitle(prompt) : c.title
          return { ...c, title, messages: [...c.messages, userMsg, aiMsg] }
        }),
      )
      void runGeneration(targetId, aiMsg.id, prompt)
    },
    [activeChatId, chats, generating, runGeneration],
  )

  const retryMessage = useCallback(
    (message: ChatMessage) => {
      if (!activeChatId || generating) return
      updateMessage(activeChatId, message.id, { status: 'generating', progress: 0, sprite: null })
      void runGeneration(activeChatId, message.id, message.prompt)
    },
    [activeChatId, generating, runGeneration, updateMessage],
  )

  const stopGeneration = useCallback(() => {
    cancelSignal.current.cancelled = true
  }, [])

  const startNewChat = useCallback(() => {
    const chat = newChat()
    setChats((prev) => [chat, ...prev])
    setActiveChatId(chat.id)
  }, [])

  const deleteActiveChat = useCallback(() => {
    if (!activeChatId) return
    setChats((prev) => {
      const next = prev.filter((c) => c.id !== activeChatId)
      setActiveChatId(next.length > 0 ? next[0].id : null)
      return next
    })
  }, [activeChatId])

  // the sidebar tree is the source of order and titles after a
  // rename or drag; map it back onto the chats
  const syncTree = useCallback((items: SidebarResource[]) => {
    setChats((prev) => {
      const byId = new Map(prev.map((c) => [c.id, c]))
      const next: Chat[] = []
      for (const it of items) {
        const c = byId.get(it.id)
        if (c) next.push(c.title === it.label ? c : { ...c, title: it.label })
      }
      const seen = new Set(next.map((c) => c.id))
      return [...next, ...prev.filter((c) => !seen.has(c.id))]
    })
  }, [])

  const resources: SidebarResource[] = useMemo(
    () => chats.map((c) => ({ id: c.id, label: c.title, kind: 'file' as const })),
    [chats],
  )

  const handleDownload = useCallback(
    (report: (progress: number) => void) => {
      setDownloadError(null)
      return engine
        .download((p) => {
          setDownloadProgress(p)
          report(p.total > 0 ? p.loaded / p.total : 0)
        })
        .then(() => {
          setModalOpen(false)
          setModelState('ready')
          showToast({
            title: 'Model ready',
            description: 'Describe a sprite and hit Send.',
            status: 'success',
          })
        })
        .catch((e) => {
          setDownloadError('Could not download the model. Check your connection and try again.')
          throw e
        })
    },
    [showToast],
  )

  const statusPill =
    modelState === 'ready' ? (
      <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
        Model ready · {engine.useKV ? 'KV' : 'Full'} · {engine.provider === 'webgpu' ? 'WebGPU' : 'CPU'}
      </span>
    ) : modelState === 'booting' ? (
      <span className="rounded-full bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
        Loading model…
      </span>
    ) : (
      <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
        Download needed
      </span>
    )

  return (
    <div className="wash h-dvh">
      <ChatApp sidebarWidth="17rem" className="h-dvh">
        <AnimatedSidebar
          ariaLabel="Meopix chats"
          collapsible="offcanvas"
          className="min-h-0"
          panelClassName="h-full bg-background"
        >
          <AnimatedSidebarContent className="gap-4 overflow-hidden px-2 py-4">
            <AnimatedSidebarGroup className="shrink-0 px-1 py-0">
              <AnimatedSidebarGroupContent>
                <AnimatedSidebarMenu className="gap-1">
                  <AnimatedSidebarMenuItem>
                    <AnimatedSidebarMenuButton
                      icon={<MessageSquarePlus className="size-4" />}
                      onSelect={startNewChat}
                      className="font-semibold"
                    >
                      New sprite
                    </AnimatedSidebarMenuButton>
                  </AnimatedSidebarMenuItem>
                </AnimatedSidebarMenu>
              </AnimatedSidebarGroupContent>
            </AnimatedSidebarGroup>

            <AnimatedSidebarGroup className="min-h-0 flex-1 px-1 py-0">
              <AnimatedSidebarGroupLabel className="mb-1 h-8 px-2 text-xs font-medium normal-case tracking-normal">
                Chats
              </AnimatedSidebarGroupLabel>
              <AnimatedSidebarGroupContent className="relative min-h-0 flex-1 overflow-hidden">
                <div className="h-full overflow-y-auto overscroll-contain pb-8 [overflow-anchor:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {resources.length > 0 ? (
                    <AISidebar
                      items={resources}
                      activeId={activeChatId}
                      onActiveChange={setActiveChatId}
                      onItemsChange={syncTree}
                    />
                  ) : (
                    <p className="px-2 py-3 text-xs leading-relaxed text-muted-foreground">
                      No chats yet. Your sprites will show up here.
                    </p>
                  )}
                </div>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-background to-transparent"
                />
              </AnimatedSidebarGroupContent>
            </AnimatedSidebarGroup>
          </AnimatedSidebarContent>

          <AnimatedSidebarFooter className="gap-2 px-3 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Sparkles className="size-3.5 text-lavp" />
                PixelQuill 16×16
              </span>
              <ThemeToggle variant="circle" />
            </div>
            {activeChat && activeChat.messages.length > 0 ? (
              <button
                type="button"
                onClick={deleteActiveChat}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-destructive"
              >
                <Trash2 className="size-3.5" />
                Delete this chat
              </button>
            ) : null}
          </AnimatedSidebarFooter>

          <AnimatedSidebarRail />
        </AnimatedSidebar>

        <AnimatedSidebarInset className="min-h-0 bg-background">
          <header className="flex h-14 shrink-0 items-center justify-between border-b px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <AnimatedSidebarTrigger className="text-muted-foreground hover:bg-muted hover:text-foreground">
                <PanelLeft className="size-4" />
              </AnimatedSidebarTrigger>
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-pinkp via-lavp to-bluep text-base font-extrabold text-navy">
                M
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-foreground">Meopix</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {activeChat ? activeChat.title : 'Pixel sprites, on your device'}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {statusPill}
              <span className="hidden rounded-full bg-white px-3 py-1.5 text-[11px] font-bold text-muted-foreground shadow-sm ring-1 ring-black/5 sm:block dark:bg-card">
                Free &amp; unlimited
              </span>
            </div>
          </header>

          <MessageScroller
            busy={generating}
            navigation="rail"
            className="min-h-0 flex-1"
            viewportClassName="px-3 py-5 sm:px-5"
            contentClassName="mx-auto min-h-full w-full max-w-3xl"
          >
            <MessageGroup spacing="default">
              {modelState === 'booting' ? (
                <ThinkingShimmer>Loading the saved model…</ThinkingShimmer>
              ) : null}
              {activeChat?.messages.map((m) => (
                <ChatMessageView
                  key={m.id}
                  message={m}
                  onRegisterCanvas={(handle) => {
                    livePaintRef.current = handle
                  }}
                  onRetry={retryMessage}
                />
              ))}
              {activeChat && activeChat.messages.length === 0 && modelState === 'ready' ? (
                <EmptyState onPick={send} />
              ) : null}
              {!activeChat && modelState === 'ready' ? <EmptyState onPick={send} /> : null}
            </MessageGroup>
          </MessageScroller>

          <div className="shrink-0 border-t bg-background p-3">
            <div className="mx-auto max-w-3xl">
              <PromptInput
                disabled={modelState !== 'ready'}
                loading={generating}
                onStop={stopGeneration}
                onSubmit={(value) => send(value)}
                minRows={1}
                maxRows={4}
                placeholder="Describe your sprite…"
                labels={{ placeholder: 'Describe your sprite…' }}
                models={[{ value: 'pixelquill', label: 'PixelQuill 16×16' }]}
                defaultModel="pixelquill"
                actions={[
                  {
                    value: 'surprise',
                    label: 'Surprise me',
                    description: 'Draw a random sprite.',
                    icon: <Dices className="size-4" />,
                  },
                ]}
                onAction={(action) => {
                  if (action === 'surprise') send(pickSuggestion())
                }}
              />
              <p className="mt-2 text-center text-[11px] text-muted-foreground">
                Runs on your device · nothing is uploaded
                {engine.provider === 'wasm'
                  ? ' · WebGPU is not available here, so generation runs on CPU and usually takes under a minute'
                  : ''}
              </p>
            </div>
          </div>
        </AnimatedSidebarInset>
      </ChatApp>

      <ModelModal
        open={modalOpen}
        progress={downloadProgress}
        error={downloadError}
        onDownload={handleDownload}
        onRetry={() => {
          setDownloadError(null)
          setDownloadProgress(null)
        }}
      />

      <AnimatedToastStack
        toasts={toasts}
        onDismiss={dismissToast}
        onPause={pause}
        onResume={resume}
        position="bottom-center"
        fixed
      />
    </div>
  )
}
