import { supabase } from './supabase';
import { uid } from './format';

export const MEDIA_BUCKET = 'media';
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' };

/** Client-side check. The bucket enforces the same limits server-side. */
export function validateImage(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) return 'დასაშვებია მხოლოდ JPG, PNG, WEBP ან AVIF ფორმატი.';
  if (file.size > MAX_IMAGE_BYTES) return 'ფაილის ზომა არ უნდა აღემატებოდეს 5 MB-ს.';
  return null;
}

export async function uploadImage(file: File, folder: 'services' | 'gallery' | 'site'): Promise<{ url: string; path: string }> {
  const problem = validateImage(file);
  if (problem) throw new Error(problem);
  const path = `${folder}/${uid()}.${EXT[file.type]}`;
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, file, {
    cacheControl: '31536000',
    contentType: file.type,
    upsert: false,
  });
  if (error) throw error;
  const { data } = supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path);
  return { url: data.publicUrl, path };
}

/** Best-effort removal of a previously uploaded file (seed images have no storage path). */
export async function removeImage(path: string | null | undefined): Promise<void> {
  if (!path) return;
  await supabase.storage.from(MEDIA_BUCKET).remove([path]);
}
