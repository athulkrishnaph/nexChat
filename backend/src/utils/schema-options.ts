import { SchemaOptions } from 'mongoose';

/**
 * Shared Mongoose schema options that serialize `_id` as `id` and strip `__v`.
 */
export const createSchemaOptions = <T>(): SchemaOptions<T> => ({
  timestamps: true,
  toJSON: {
    virtuals: true,
    versionKey: false,
    transform(_doc, ret: Record<string, unknown>) {
      if (ret._id !== undefined) {
        ret.id = String(ret._id);
        delete ret._id;
      }
      return ret;
    }
  }
});
