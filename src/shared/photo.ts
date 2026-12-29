/** Chat photos reach the screen only through this scheme (src/main/photos/photo-server.ts). */
export const PHOTO_SCHEME = 'shopdesk-photo';

export const photoAddress = (size: 'thumb' | 'full', messageId: string, attempt = 0) => `${PHOTO_SCHEME}://${size}/${encodeURIComponent(messageId)}${attempt ? `?try=${attempt}` : ''}`;
