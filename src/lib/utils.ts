import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatCurrency(amount: number) {
  if (!Number.isFinite(amount)) amount = 0
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 4,
  }).format(amount)
}

export function formatAlertType(type: string) {
  return type.replaceAll("_", " ")
}

export function formatDuration(ms: number) {
  if (!Number.isFinite(ms) || ms <= 0) return "0ms"
  const rounded = Math.round(ms)
  if (rounded < 1000) return `${rounded}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

export function formatRelativeTime(date: string | number) {
  const d = new Date(date)
  if (Number.isNaN(d.getTime())) return "Unknown"
  const now = new Date()
  const diff = now.getTime() - d.getTime()

  const seconds = Math.floor(diff / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)

  if (days > 7) return d.toLocaleDateString()
  if (days > 0) return `${days}d ago`
  if (hours > 0) return `${hours}h ago`
  if (minutes > 0) return `${minutes}m ago`
  return "just now"
}
