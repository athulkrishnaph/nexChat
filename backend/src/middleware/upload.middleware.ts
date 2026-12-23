import multer from 'multer';
import { ApiError } from '../utils/api-error';

const AVATAR_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif'
]);

const CHAT_DOCUMENT_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/x-zip-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'
]);

const memoryStorage = multer.memoryStorage();

export const uploadAvatarMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5 MB
  },
  fileFilter: (_req, file, cb) => {
    if (AVATAR_MIME_TYPES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new ApiError(400, 'Only JPG, PNG, WebP, or GIF images are allowed for avatars.'));
  }
});

export const uploadChatMediaMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB per file
    files: 5
  },
  fileFilter: (_req, file, cb) => {
    const isImage = file.mimetype.startsWith('image/');
    const isVideo = file.mimetype.startsWith('video/');
    const isDocument = CHAT_DOCUMENT_MIME_TYPES.has(file.mimetype);

    if (isImage || isVideo || isDocument) {
      cb(null, true);
      return;
    }
    cb(
      new ApiError(
        400,
        'Unsupported file type. Allowed: photos, videos, PDF, Office documents, TXT, CSV, and ZIP.'
      )
    );
  }
});

export const uploadEncryptedBlobMiddleware = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 32 * 1024 * 1024, // 32 MB to accommodate encrypted overhead of <= 25 MB files
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/octet-stream') {
      cb(null, true);
      return;
    }
    cb(new ApiError(400, 'Encrypted attachment payload must be application/octet-stream.'));
  }
});
