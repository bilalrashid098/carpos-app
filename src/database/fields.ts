import { Schema, type SchemaTypeOptions } from 'mongoose';

/**
 * Stored integers: rupees, basis points, and quantities.
 * `Int32` rejects fractional values. `min` and `max` are checked here because
 * that schema type does not apply the numeric min/max validators.
 */
export function integer(
  options: {
    required?: boolean;
    default?: number | null;
    min?: number;
    max?: number;
  } = {},
): SchemaTypeOptions<number> {
  const { min, max, ...rest } = options;
  return {
    ...rest,
    type: Schema.Types.Int32,
    validate: {
      validator(value: number | null) {
        if (value == null) {
          return true;
        }
        if (min != null && value < min) {
          return false;
        }
        return max == null || value <= max;
      },
      message: '{PATH} must be an integer in range',
    },
  };
}

export function objectId(
  options: {
    required?: boolean;
    ref?: string;
    default?: null;
  } = {},
): SchemaTypeOptions<unknown> {
  const spec: SchemaTypeOptions<unknown> = {
    type: Schema.Types.ObjectId,
    required: options.required ?? true,
  };
  if (options.ref != null) {
    spec.ref = options.ref;
  }
  if (options.default === null) {
    spec.default = null;
  }
  return spec;
}

/** `YYYY-MM-DD` in Asia/Karachi. */
export function dayKey(required = true): SchemaTypeOptions<string> {
  return {
    type: String,
    required,
    default: required ? undefined : null,
    validate: {
      validator(value: string | null) {
        return value == null || /^\d{4}-\d{2}-\d{2}$/.test(value);
      },
      message: '{PATH} must be a YYYY-MM-DD day key',
    },
  };
}

export function enumString(
  values: readonly string[],
  required = true,
): SchemaTypeOptions<string> {
  return {
    type: String,
    required,
    enum: required ? [...values] : [...values, null],
    default: required ? undefined : null,
  };
}

export function basisPoints(required = true): SchemaTypeOptions<number> {
  return integer({
    required,
    min: 0,
    max: 10_000,
    default: required ? undefined : null,
  });
}
