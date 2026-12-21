import { MAX_REQUEST_CHARS, MIN_REQUEST_CHARS } from '../data/constants.js';

const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB

export function validateRequestInput({ rawText, imageBase64 }) {
  const trimmed = String(rawText || '').trim();
  if (!imageBase64 && trimmed.length === 0) {
    return 'Paste a client request message or attach a screenshot to begin.';
  }
  if (!imageBase64 && trimmed.length < MIN_REQUEST_CHARS) {
    return `Please enter at least ${MIN_REQUEST_CHARS} characters so ORBIT can analyze the request.`;
  }
  if (trimmed.length > MAX_REQUEST_CHARS) {
    return `Request text exceeds the ${MAX_REQUEST_CHARS.toLocaleString()} character limit. Please shorten it slightly.`;
  }
  return null;
}

export function validateImageFile(file) {
  if (!file) return 'No file selected.';
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    return 'Unsupported image format. Upload PNG, JPG, WebP, or GIF.';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return 'Screenshot exceeds 5 MB limit. Please upload a smaller image.';
  }
  return null;
}

export function validateQuestionText(text) {
  const trimmed = String(text || '').trim();
  if (trimmed.length < 6) return 'Question should be at least 6 characters long.';
  if (trimmed.length > 400) return 'Question cannot exceed 400 characters.';
  return null;
}
