/** Accepts only in-app paths, so ?returnUrl= cannot redirect to another site. */
export function safeReturnUrl(value: string | null | undefined): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/dash';
}
