import type { FieldMeta, FieldOption, Transition } from '../dto/types.js';
import { JiraBridgeError } from '../errors/index.js';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function matchesAllowedOption(val: unknown, allowedValues: FieldOption[]): boolean {
  if (typeof val === 'string') {
    return allowedValues.some((opt) => opt.value === val || (opt.id !== undefined && opt.id === val));
  }
  if (isPlainObject(val)) {
    const id = val.id !== undefined ? String(val.id) : undefined;
    const value = val.value !== undefined ? String(val.value) : undefined;
    const name = val.name !== undefined ? String(val.name) : undefined;
    return allowedValues.some(
      (opt) =>
        (id !== undefined && opt.id !== undefined && opt.id === id) ||
        (value !== undefined && opt.value === value) ||
        (name !== undefined && opt.value === name),
    );
  }
  return false;
}

function validateScalarOrObjectShape(
  fieldId: string,
  val: unknown,
  schemaType: string,
): string | undefined {
  switch (schemaType) {
    case 'string':
      return typeof val === 'string' ? undefined : `Field "${fieldId}" must be a string`;

    case 'number':
      return typeof val === 'number' && Number.isFinite(val)
        ? undefined
        : `Field "${fieldId}" must be a finite number`;

    case 'date':
      return typeof val === 'string' && DATE_REGEX.test(val) && !Number.isNaN(Date.parse(val))
        ? undefined
        : `Field "${fieldId}" must be an ISO date string (YYYY-MM-DD)`;

    case 'datetime':
      return typeof val === 'string' && val.includes('T') && !Number.isNaN(Date.parse(val))
        ? undefined
        : `Field "${fieldId}" must be a valid ISO datetime string`;

    case 'option':
      if (typeof val === 'string' && val.length > 0) return undefined;
      if (
        isPlainObject(val) &&
        (typeof val.id === 'string' ||
          typeof val.value === 'string' ||
          typeof val.name === 'string')
      ) {
        return undefined;
      }
      return `Field "${fieldId}" must be a string or an object with id/value/name`;

    case 'resolution':
    case 'priority':
    case 'version':
    case 'component':
      if (typeof val === 'string' && val.length > 0) return undefined;
      if (
        isPlainObject(val) &&
        (typeof val.id === 'string' ||
          typeof val.name === 'string' ||
          typeof val.value === 'string')
      ) {
        return undefined;
      }
      return `Field "${fieldId}" (${schemaType}) must be a string or an object with id/name`;

    case 'user':
      if (typeof val === 'string' && val.trim().length > 0) return undefined;
      if (
        isPlainObject(val) &&
        ((typeof val.name === 'string' && val.name.trim().length > 0) ||
          (typeof val.key === 'string' && val.key.trim().length > 0) ||
          (typeof val.id === 'string' && val.id.trim().length > 0))
      ) {
        return undefined;
      }
      return `Field "${fieldId}" (user) must be a non-empty username string or user object with name`;

    default:
      return `Unsupported field schemaType "${schemaType}" for field "${fieldId}"`;
  }
}

function validateFieldValue(meta: FieldMeta, val: unknown): void {
  if (!meta.supported) {
    throw new JiraBridgeError(
      'validation',
      `Transition field "${meta.id}" (${meta.name}) has unsupported schemaType "${meta.schemaType}"`,
      {
        fieldId: meta.id,
        schemaType: meta.schemaType,
        ...(meta.schemaItems ? { schemaItems: meta.schemaItems } : {}),
      },
    );
  }

  if (meta.schemaType === 'array') {
    if (!Array.isArray(val)) {
      throw new JiraBridgeError(
        'validation',
        `Transition field "${meta.id}" (${meta.name}) must be an array`,
        { fieldId: meta.id, schemaType: meta.schemaType, schemaItems: meta.schemaItems },
      );
    }
    const itemType = meta.schemaItems ?? '';
    for (let i = 0; i < val.length; i++) {
      const itemErr = validateScalarOrObjectShape(`${meta.id}[${i}]`, val[i], itemType);
      if (itemErr) {
        throw new JiraBridgeError('validation', itemErr, {
          fieldId: meta.id,
          index: i,
          schemaType: meta.schemaType,
          schemaItems: meta.schemaItems,
        });
      }
      if (meta.allowedValues && meta.allowedValues.length > 0) {
        if (!matchesAllowedOption(val[i], meta.allowedValues)) {
          throw new JiraBridgeError(
            'validation',
            `Transition field "${meta.id}[${i}]" value is not in allowedValues`,
            {
              fieldId: meta.id,
              index: i,
              allowedValues: meta.allowedValues,
            },
          );
        }
      }
    }
    return;
  }

  const shapeErr = validateScalarOrObjectShape(meta.id, val, meta.schemaType);
  if (shapeErr) {
    throw new JiraBridgeError('validation', shapeErr, {
      fieldId: meta.id,
      schemaType: meta.schemaType,
    });
  }

  if (meta.allowedValues && meta.allowedValues.length > 0) {
    if (!matchesAllowedOption(val, meta.allowedValues)) {
      throw new JiraBridgeError(
        'validation',
        `Transition field "${meta.id}" (${meta.name}) value is not in allowedValues`,
        {
          fieldId: meta.id,
          allowedValues: meta.allowedValues,
        },
      );
    }
  }
}

export function validateTransitionLocally(
  transitions: Transition[],
  transitionId: string,
  fields?: Record<string, unknown>,
): Transition {
  const target = transitions.find((t) => t.id === transitionId);
  if (!target) {
    throw new JiraBridgeError(
      'validation',
      `Transition "${transitionId}" is not available for this issue`,
      {
        transitionId,
        availableTransitions: transitions.map((t) => ({ id: t.id, name: t.name })),
      },
    );
  }

  if (fields !== undefined && !isPlainObject(fields)) {
    throw new JiraBridgeError('validation', 'Transition fields must be a plain object');
  }

  const screenMap = new Map<string, FieldMeta>(target.screenFields.map((f) => [f.id, f]));

  if (fields) {
    const unknownFields = Object.keys(fields).filter((id) => !screenMap.has(id));
    if (unknownFields.length > 0) {
      throw new JiraBridgeError(
        'validation',
        `Transition field(s) not present on transition screen: ${unknownFields.join(', ')}`,
        {
          transitionId,
          unknownFields,
          screenFields: target.screenFields.map((f) => ({ id: f.id, name: f.name })),
        },
      );
    }
  }

  const missingRequired = target.requiredFields.filter((f) => {
    if (f.hasDefaultValue === true) {
      return false;
    }
    if (!fields || !(f.id in fields) || fields[f.id] === undefined) {
      return true;
    }
    return false;
  });

  if (missingRequired.length > 0) {
    throw new JiraBridgeError(
      'validation',
      `Missing required transition field(s): ${missingRequired.map((f) => `${f.id} (${f.name})`).join(', ')}`,
      {
        transitionId,
        missingRequiredFields: missingRequired.map((f) => f.id),
        requiredFields: target.requiredFields,
      },
    );
  }

  if (fields) {
    for (const [fieldId, fieldValue] of Object.entries(fields)) {
      if (fieldValue === undefined) continue;
      const meta = screenMap.get(fieldId);
      if (meta) {
        validateFieldValue(meta, fieldValue);
      }
    }
  }

  return target;
}
