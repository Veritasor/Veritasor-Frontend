/**
 * copyToClipboard
 *
 * Writes `text` to the system clipboard via the Clipboard API.
 * Returns `true` on success, `false` on failure (insecure context,
 * permission denied, or any other rejection).
 *
 * Callers are responsible for showing user-visible feedback on failure;
 * see WebhookSecretRotationDialog for the reference pattern.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
