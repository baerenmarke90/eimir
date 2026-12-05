export function buildInvitationLink(origin: string, token: string): string {
  const url = new URL('/auth/invitation', origin);
  // The fragment never reaches a server, so no proxy can log the token.
  url.hash = new URLSearchParams({ token }).toString();
  return url.toString();
}
