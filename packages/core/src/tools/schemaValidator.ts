import type { JsonSchema } from '../dto/types.js';
import { JiraBridgeError } from '../errors/index.js';

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function validateNode(value: unknown, schema: JsonSchema, path: string): string[] {
  const errors: string[] = [];

  if ('const' in schema && value !== schema.const) {
    errors.push(`${path}: must equal ${JSON.stringify(schema.const)}`);
    return errors;
  }

  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(`${path}: must be one of ${JSON.stringify(schema.enum)}`);
    return errors;
  }

  if (typeof schema.type === 'string') {
    switch (schema.type) {
      case 'object':
        if (!isPlainObject(value)) {
          errors.push(`${path}: must be an object`);
          return errors;
        }
        break;
      case 'array':
        if (!Array.isArray(value)) {
          errors.push(`${path}: must be an array`);
          return errors;
        }
        break;
      case 'string':
        if (typeof value !== 'string') {
          errors.push(`${path}: must be a string`);
          return errors;
        }
        break;
      case 'integer':
        if (typeof value !== 'number' || !Number.isInteger(value)) {
          errors.push(`${path}: must be an integer`);
          return errors;
        }
        break;
      case 'number':
        if (typeof value !== 'number' || !Number.isFinite(value)) {
          errors.push(`${path}: must be a number`);
          return errors;
        }
        break;
      case 'boolean':
        if (typeof value !== 'boolean') {
          errors.push(`${path}: must be a boolean`);
          return errors;
        }
        break;
      default:
        break;
    }
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      errors.push(`${path}: length must be >= ${schema.minLength}`);
    }
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) {
      errors.push(`${path}: length must be <= ${schema.maxLength}`);
    }
    if (typeof schema.pattern === 'string') {
      const re = new RegExp(schema.pattern);
      if (!re.test(value)) {
        errors.push(`${path}: does not match pattern ${schema.pattern}`);
      }
    }
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      errors.push(`${path}: must be >= ${schema.minimum}`);
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      errors.push(`${path}: must be <= ${schema.maximum}`);
    }
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) {
      errors.push(`${path}: must contain at least ${schema.minItems} item(s)`);
    }
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) {
      errors.push(`${path}: must contain at most ${schema.maxItems} item(s)`);
    }
    if (schema.items && isPlainObject(schema.items)) {
      for (let i = 0; i < value.length; i++) {
        errors.push(...validateNode(value[i], schema.items as JsonSchema, `${path}[${i}]`));
      }
    }
    if (schema.uniqueItems === true) {
      const seen = new Set<string>();
      for (let i = 0; i < value.length; i++) {
        const key = JSON.stringify(value[i]);
        if (seen.has(key)) {
          errors.push(`${path}[${i}]: duplicate item is not allowed`);
        }
        seen.add(key);
      }
    }
  }

  if (isPlainObject(value)) {
    const props = isPlainObject(schema.properties)
      ? (schema.properties as Record<string, JsonSchema>)
      : undefined;

    if (Array.isArray(schema.required)) {
      for (const reqKey of schema.required) {
        if (typeof reqKey === 'string' && !(reqKey in value)) {
          errors.push(`${path}.${reqKey}: is required`);
        }
      }
    }

    if (schema.additionalProperties === false && props) {
      for (const key of Object.keys(value)) {
        if (!(key in props)) {
          errors.push(`${path}.${key}: additional property is not allowed`);
        }
      }
    }

    if (props) {
      for (const [key, propSchema] of Object.entries(props)) {
        if (key in value && value[key] !== undefined) {
          errors.push(...validateNode(value[key], propSchema, `${path}.${key}`));
        }
      }
    }
  }

  if (Array.isArray(schema.oneOf)) {
    let matches = 0;
    for (const branch of schema.oneOf) {
      if (isPlainObject(branch)) {
        const branchErrors = validateNode(value, branch as JsonSchema, path);
        if (branchErrors.length === 0) {
          matches++;
        }
      }
    }
    if (matches !== 1) {
      errors.push(`${path}: must match exactly one allowed schema branch (matched ${matches})`);
    }
  }

  if (schema.not && isPlainObject(schema.not)) {
    const notErrors = validateNode(value, schema.not as JsonSchema, path);
    if (notErrors.length === 0) {
      errors.push(`${path}: must not match forbidden schema constraint`);
    }
  }

  return errors;
}

export function validateToolInput(toolName: string, input: unknown, schema: JsonSchema): Record<string, unknown> {
  const normalizedInput = input === undefined ? {} : input;
  const errors = validateNode(normalizedInput, schema, '$');
  if (errors.length > 0) {
    throw new JiraBridgeError(
      'validation',
      `Invalid input for tool "${toolName}": ${errors[0]}`,
      { tool: toolName, errors },
    );
  }
  return normalizedInput as Record<string, unknown>;
}
