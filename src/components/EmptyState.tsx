// The welcome screen for an empty chat: what Meopix is, and a few
// prompts to tap instead of typing.
import { motion } from 'motion/react'

const SUGGESTIONS = [
  'cute teal slime',
  'golden sword',
  'totem of undying reimagined',
  'aesthetic white cat',
  'tiny blue robot',
  'red mushroom house',
]

export default function EmptyState({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="flex flex-col items-center px-4 pb-10 pt-14 text-center sm:pt-20">
      <motion.span
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: 'spring', bounce: 0.4, duration: 0.7 }}
        className="grid size-16 place-items-center rounded-3xl bg-gradient-to-br from-pinkp via-lavp to-bluep text-3xl font-extrabold text-navy shadow-lg"
      >
        M
      </motion.span>
      <motion.h1
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08, duration: 0.4 }}
        className="mt-5 text-2xl font-extrabold tracking-tight sm:text-3xl"
      >
        What sprite should I draw?
      </motion.h1>
      <motion.p
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.16, duration: 0.4 }}
        className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground"
      >
        Describe anything and Meopix draws it as a 16×16 pixel sprite, right here on your device.
        Free and unlimited.
      </motion.p>
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.24, duration: 0.4 }}
        className="mt-6 flex flex-wrap items-center justify-center gap-2"
      >
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onPick(s)}
            className="rounded-full bg-card px-3.5 py-2 text-xs font-semibold text-foreground shadow-sm ring-1 ring-black/5 transition hover:scale-[1.04] hover:bg-muted active:scale-[0.98] dark:ring-white/10"
          >
            {s}
          </button>
        ))}
      </motion.div>
    </div>
  )
}
