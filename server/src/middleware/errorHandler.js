import { AppError } from '../utils/AppError.js';

export function notFound(req, res, next) {
  next(new AppError(404, 'Route not found.'));
}

export function errorHandler(err, req, res, next) {
  let status = 500;
  let message = 'Something went wrong. Please try again.';

  if (err instanceof AppError) {
    status = err.status;
    message = err.message;
  } else if (err.code === 'LIMIT_FILE_SIZE') {
    status = 413;
    message = 'The file is larger than 1 MB.';
  } else if (err.name === 'MulterError') {
    status = 400;
    message = 'Invalid file upload.';
  } else if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
    status = err.status;
    message = 'The request is not valid.';
  } else {
    console.error(err);
  }
  res.status(status).json({ error: { message } });
}
