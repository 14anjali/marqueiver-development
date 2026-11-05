
import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env.js';

let configured = false;

function configureCloudinary() {
    if (configured) return;

    const cloudinaryUrl = process.env.CLOUDINARY_URL;

    if (!cloudinaryUrl) {
        throw new Error(
            'CLOUDINARY_URL is missing from backend environment variables'
        );
    }

    cloudinary.config({
        cloudinary_url: cloudinaryUrl,
    });

    const config = cloudinary.config();

    if (!config.cloud_name || !config.api_key || !config.api_secret) {
        throw new Error(
            'Invalid CLOUDINARY_URL. Check your Cloudinary credentials.'
        );
    }

    configured = true;
}

function getResourceType(contentType = '') {
    if (contentType.startsWith('video/')) return 'video';
    if (contentType === 'application/pdf') return 'raw';
    return 'image';
}

/**
 * Return signed upload details for Cloudinary.
 * The frontend must upload the file using multipart/form-data.
 */
export async function getUploadUrl(key, contentType = 'image/png') {
    if (env.storageProvider === 'mock') {
        return {
            uploadUrl: `https://mock-storage.local/upload/${encodeURIComponent(key)}`,
            publicUrl: `https://mock-storage.local/media/${encodeURIComponent(key)}`,
        };
    }

    if (env.storageProvider !== 'live') {
        throw new Error(
            `Unsupported storage provider: ${env.storageProvider}`
        );
    }

    configureCloudinary();

    const config = cloudinary.config();
    const resourceType = getResourceType(contentType);

    const normalizedKey = String(key)
        .replace(/\\/g, '/')
        .replace(/^\/+|\/+$/g, '');

    const lastSlash = normalizedKey.lastIndexOf('/');
    const folder = lastSlash >= 0
        ? normalizedKey.slice(0, lastSlash)
        : '';

    const originalFileName = lastSlash >= 0
        ? normalizedKey.slice(lastSlash + 1)
        : normalizedKey;

    const publicId = originalFileName.replace(/\.[^.]+$/, '');

    if (!publicId) {
        throw new Error('A valid upload filename is required');
    }

    const timestamp = Math.floor(Date.now() / 1000);

    const paramsToSign = {
        timestamp,
        public_id: publicId,
        ...(folder ? { folder } : {}),
    };

    const signature = cloudinary.utils.api_sign_request(
        paramsToSign,
        config.api_secret
    );

    return {
        uploadUrl: `https://api.cloudinary.com/v1_1/${config.cloud_name}/${resourceType}/upload`,
        publicUrl: '',
        uploadFields: {
            ...paramsToSign,
            api_key: config.api_key,
            signature,
        },
    };
}
