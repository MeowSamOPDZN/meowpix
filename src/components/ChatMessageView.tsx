// One chat turn: a user bubble, or the AI sprite message with its
// generation surface, progress and download actions.
import { AgentProgress } from '@/components/agents/loading-states/agent-progress'
import { ImageGeneration, type ImageGenerationStatus } from '@/components/agents/image-generation'
import { Message, MessageAvatar, MessageContent, MessageFooter } from '@/components/agents/message'
import { MessageBubble, MessageBubbleContent } from '@/components/agents/message-bubble'
import { CopyButton } from '@/components/motion/copy-button'
import { DownloadButton } from '@/components/motion/download-button'
import { engine } from '@/lib/model'
import type { ChatMessage } from '@/lib/chat'
import SpriteCanvas, { type SpriteCanvasHandle } from './SpriteCanvas'

interface ChatMessageViewProps {
  message: ChatMessage
  onRegisterCanvas: (handle: SpriteCanvasHandle | null) => void
  onRetry: (message: ChatMessage) => void
}

export default function ChatMessageView({ message, onRegisterCanvas, onRetry }: ChatMessageViewProps) {
  if (message.role === 'user') {
    return (
      <Message from="user" animateIn>
        <MessageContent>
          <MessageBubble variant="solid" align="end">
            <MessageBubbleContent>{message.prompt}</MessageBubbleContent>
          </MessageBubble>
        </MessageContent>
      </Message>
    )
  }

  const status: ImageGenerationStatus =
    message.status === 'complete'
      ? 'complete'
      : message.status === 'error' || message.status === 'cancelled'
        ? 'error'
        : message.progress >= 45
          ? 'refining'
          : 'generating'

  return (
    <Message from="assistant" animateIn>
      <MessageAvatar>
        <span className="grid size-full place-items-center bg-gradient-to-br from-pinkp via-lavp to-bluep text-sm font-extrabold text-navy">
          M
        </span>
      </MessageAvatar>
      <MessageContent className="gap-3">
        <ImageGeneration
          status={status}
          prompt={message.prompt}
          resolution="4096 × 4096"
          aspectRatio="1 / 1"
          size="fluid"
          className="max-w-[320px] sm:max-w-[360px]"
          statusText={
            message.status === 'generating'
              ? `Generating… ${message.progress}%`
              : message.status === 'error'
                ? 'Generation failed — try again'
                : message.status === 'cancelled'
                  ? 'Generation stopped'
                  : undefined
          }
          onRetry={message.status === 'error' ? () => onRetry(message) : undefined}
        >
          <SpriteCanvas
            ref={onRegisterCanvas}
            pal={message.sprite?.pal ?? null}
            slot={message.sprite?.slot ?? null}
            className="h-full w-full"
          />
        </ImageGeneration>

        {message.status === 'generating' ? (
          <AgentProgress label="Drawing your sprite" running className="text-xs" />
        ) : null}

        {message.status === 'complete' && message.sprite ? (
          <MessageFooter className="flex items-center gap-2">
            <DownloadButton
              onDownload={(report) => {
                engine.downloadPng(message.sprite!)
                report(1)
              }}
            />
            <CopyButton value={message.prompt} showLabel />
          </MessageFooter>
        ) : null}
      </MessageContent>
    </Message>
  )
}
