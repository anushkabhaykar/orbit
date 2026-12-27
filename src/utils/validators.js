import { MAX_REQUEST_CHARS, MIN_REQUEST_CHARS } from '../data/constants.js';

const ALLOWED_IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
];
const ALLOWED_DOC_EXTENSIONS = [
  '.pdf',
  '.docx',
  '.eml',
  '.txt',
  '.md',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.svg',
];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB
const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10MB

export function validateRequestInput({ rawText, imageBase64, files }) {
  const trimmed = String(rawText || '').trim();
  const hasFiles = Array.isArray(files) && files.length > 0;
  if (!imageBase64 && !hasFiles && trimmed.length === 0) {
    return 'Paste a client request message or attach a file/screenshot to begin.';
  }
  if (!imageBase64 && !hasFiles && trimmed.length < MIN_REQUEST_CHARS) {
    return `Please enter at least ${MIN_REQUEST_CHARS} characters so ORBIT can analyze the request.`;
  }
  if (trimmed.length > MAX_REQUEST_CHARS) {
    return `Request text exceeds the ${MAX_REQUEST_CHARS.toLocaleString()} character limit. Please shorten it slightly.`;
  }
  return null;
}

export function validateDocumentFile(file) {
  if (!file) return 'No file selected.';
  const lowerName = String(file.name || '').toLowerCase();
  const hasAllowedExt = ALLOWED_DOC_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  const isAllowedMime =
    ALLOWED_IMAGE_TYPES.includes(file.type) ||
    file.type === 'application/pdf' ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    file.type === 'message/rfc822' ||
    String(file.type || '').startsWith('text/');

  if (!hasAllowedExt && !isAllowedMime) {
    return `${file.name}: Unsupported format. Upload PDF, DOCX, EML, TXT, PNG, JPG, WebP, GIF, or SVG.`;
  }
  if (file.size === 0) {
    return `${file.name}: File is empty.`;
  }
  if (file.size > MAX_DOCUMENT_BYTES) {
    return `${file.name}: Exceeds 10 MB file size limit.`;
  }
  return null;
}

export function validateImageFile(file) {
  if (!file) return 'No file selected.';
  const lower = String(file.name || '').toLowerCase();
  const hasImageExt = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].some((ext) =>
    lower.endsWith(ext)
  );
  if (!ALLOWED_IMAGE_TYPES.includes(file.type) && !hasImageExt) {
    return 'Unsupported image format. Upload PNG, JPG, WebP, GIF, or SVG.';
  }
  if (file.size === 0) {
    return `${file.name || 'Image'}: File is empty.`;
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
