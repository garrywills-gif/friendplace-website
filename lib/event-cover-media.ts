import { cmsApi } from './cms-api';
import { API_BASE } from './api-base';

export const hasInlineEventCover = (cover?: string) => /^data:image\//i.test(cover || '');

// Keep the original image bytes; only change how the cover is hosted.
// Older app builds prefix inline data with the API host, so use HTTPS media URLs.
export async function prepareEventCoverImage(cover?: string, eventId = 'event'): Promise<string | undefined> {
  if (!hasInlineEventCover(cover)) return cover;
  const match = /^data:(image\/(?:jpeg|png|webp|gif));base64,([a-zA-Z0-9+/=\s]+)$/i.exec(cover!);
  if (!match) throw new Error('This event photo has an unsupported inline format. Choose it again from the media library.');
  const mime = match[1].toLowerCase();
  const bytes = atob(match[2].replace(/\s/g, ''));
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw new Error('Event photos must be between 1 byte and 5 MB.');
  const file = new File([Uint8Array.from(bytes, char => char.charCodeAt(0))],
    'event-' + eventId + '.' + (mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1]), { type: mime });
  const media = await cmsApi.uploadMedia(file);
  if (typeof media?.url !== 'string' || !media.url) throw new Error('The event photo upload did not return an image address.');
  const url = new URL(media.url, API_BASE);
  if (url.protocol !== 'https:') throw new Error('The event photo needs a secure image address.');
  // Do not replace a working cover until its new public file actually loads.
  const image = new Image();
  image.src = url.href;
  await image.decode();
  return url.href;
}

export async function repairPublishedEventCover(eventId: string): Promise<boolean> {
  const event = await cmsApi.getEvent(eventId);
  if (event.status !== 'published' || !hasInlineEventCover(event.cover_image_url)) return false;
  const cover = await prepareEventCoverImage(event.cover_image_url, event.id);
  const current = await cmsApi.getEvent(eventId);
  if (current.status !== 'published' || current.cover_image_url !== event.cover_image_url) {
    throw new Error('This event changed while its photo was uploading. Refresh and check its current cover.');
  }
  await cmsApi.updateEvent(eventId, { cover_image_url: cover });
  return true;
}
