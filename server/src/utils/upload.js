import multer from 'multer';
import path from 'path';
import crypto from 'crypto';
import { ApiError } from './helpers.js';

const storage = multer.diskStorage({
  destination: 'uploads',
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
});
// Never store anything a browser would run as a page: uploads are served from the app's own origin
const BLOCKED_EXT = /\.(x?html?|svgz?|xml|xsl|js|mjs|php|htaccess)$/i;
const ALLOWED = /^(image\/|video\/|application\/pdf|application\/(msword|vnd\.)|text\/plain|application\/zip|application\/octet-stream)/;

export const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ALLOWED.test(file.mimetype) && !BLOCKED_EXT.test(file.originalname);
    cb(ok ? null : new ApiError(400, `File type not allowed: ${file.originalname}`), ok);
  },
});

export const uploadedFiles = (req) =>
  (req.files || []).map((f) => ({ url: `${process.env.BASE_PATH || ''}/uploads/${f.filename}`, name: f.originalname, mimeType: f.mimetype, size: f.size }));
