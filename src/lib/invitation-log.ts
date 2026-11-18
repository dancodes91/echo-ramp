/** Removes one-time invitation tokens from URLs before they are logged or returned. */
export function redactInvitationUrl(url: string): string {
  return url
    .replace(/(\/workspaces\/invitations\/)[^/?#]+/g, '$1[redacted]')
    .replace(/(\/dev\/document-storage\/)[^/?#]+/g, '$1[redacted]')
    .replace(/([?&](?:invitation_token|token)=)[^&#]*/g, '$1[redacted]');
}
