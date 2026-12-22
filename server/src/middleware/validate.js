import mongoose from 'mongoose';
import { AppError } from '../utils/AppError.js';

export function validateBody(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (!result.success) throw new AppError(400, result.error.issues[0].message);
    req.body = result.data;
    next();
  };
}

export function validateId(req, res, next, id) {
  if (!mongoose.isValidObjectId(id)) throw new AppError(404, 'Record not found.');
  next();
}
