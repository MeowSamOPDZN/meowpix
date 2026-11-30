// The first-visit model download modal. It cannot be closed until
// the model is ready — no X, no Escape, no backdrop dismiss — exactly
// like the old site. The download button is the progress bar itself.
import {
  CenterMorphModal,
  CenterMorphModalContent,
} from '@/components/motion/center-morph-modal'
import { DownloadButton } from '@/components/motion/download-button'
import { fmtMB, type DownloadProgress } from '@/lib/model'
import { cn } from '@/lib/utils'

interface ModelModalProps {
  open: boolean
  progress: DownloadProgress | null
  error: string | null
  onDownload: (report: (progress: number) => void) => void
  onRetry: () => void
}

export default function ModelModal({ open, progress, error, onDownload, onRetry }: ModelModalProps) {
  const pct =
    progress && progress.total > 0
      ? Math.max(0, Math.min(100, Math.round((progress.loaded / progress.total) * 100)))
      : 0

  return (
    <CenterMorphModal open={open} onOpenChange={() => {}}>
      <CenterMorphModalContent
        ariaLabel="Download the model to start"
        dismissible={false}
        showCloseButton={false}
        className="w-full max-w-md rounded-[24px]"
      >
        <div className="p-6 sm:p-7">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-pinkp via-lavp to-bluep text-2xl font-extrabold text-navy">
            M
          </span>
          <h2 className="mt-4 text-xl font-extrabold tracking-tight">Download the model to start</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            Meopix runs entirely on your device. The model is about 246 MB — it downloads once, then
            it is saved and later visits load fast. Nothing you type is ever uploaded.
          </p>

          {progress ? (
            <div className="mt-5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-bold">{progress.label}</p>
                <p className="font-mono text-sm font-bold">{pct}%</p>
              </div>
              <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="mt-2 font-mono text-xs text-muted-foreground">
                {fmtMB(progress.loaded)} / {fmtMB(progress.total)}
              </p>
            </div>
          ) : null}

          {error ? (
            <div className="mt-5 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-600 dark:bg-red-950/40 dark:text-red-400">
              {error}
            </div>
          ) : null}

          {error ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-primary px-4 py-3.5 text-sm font-bold text-primary-foreground shadow-md transition hover:scale-[1.02] active:scale-[0.99]"
            >
              Retry download
            </button>
          ) : (
            <div className={cn('mt-6 flex justify-center', progress && 'pointer-events-none opacity-80')}>
              <DownloadButton onDownload={onDownload} sound={false} />
            </div>
          )}

          <p className="mt-4 text-center font-mono text-[11px] text-muted-foreground">
            246 MB · runs on your device · saved after first download
          </p>
        </div>
      </CenterMorphModalContent>
    </CenterMorphModal>
  )
}
