import { v2 as cloudinary, UploadApiOptions } from 'cloudinary';
import { ApiError } from '../utils/api-error';
import { env } from './env';

export type CloudinaryResourceType = 'image' | 'video' | 'raw';

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
  bytes: number;
}

const isCloudinaryConfigured = Boolean(
  env.cloudinaryCloudName && env.cloudinaryApiKey && env.cloudinaryApiSecret
);

if (isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: env.cloudinaryCloudName,
    api_key: env.cloudinaryApiKey,
    api_secret: env.cloudinaryApiSecret,
    secure: true
  });
}

/**
 * Uploads an in-memory file buffer (from Multer) to Cloudinary using upload_stream.
 */
export const uploadBufferToCloudinary = (
  buffer: Buffer,
  options: {
    folder: string;
    resourceType: CloudinaryResourceType;
    fileName?: string;
    transformation?: UploadApiOptions['transformation'];
  }
): Promise<CloudinaryUploadResult> => {
  if (!isCloudinaryConfigured) {
    return Promise.reject(
      new ApiError(
        503,
        'Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.'
      )
    );
  }

  return new Promise((resolve, reject) => {
    const uploadOptions: UploadApiOptions = {
      folder: options.folder,
      resource_type: options.resourceType,
      use_filename: true,
      unique_filename: true
    };

    if (options.transformation) {
      uploadOptions.transformation = options.transformation;
    }

    if (options.resourceType === 'raw' && options.fileName) {
      const sanitized = options.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      uploadOptions.public_id = `${Date.now()}-${sanitized}`;
    }

    const stream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
      if (error || !result) {
        reject(new ApiError(502, error?.message || 'Cloudinary upload failed.'));
        return;
      }
      resolve({
        url: result.secure_url,
        publicId: result.public_id,
        bytes: result.bytes
      });
    });

    stream.end(buffer);
  });
};
