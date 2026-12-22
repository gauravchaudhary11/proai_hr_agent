import multer from 'multer';

// The CSV stays in memory and is never saved to disk.
export const uploadCsv = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 1024 * 1024, files: 1 }
}).single('file');
