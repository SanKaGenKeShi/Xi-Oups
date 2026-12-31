import { z, type ZodType } from "zod";
import type { ProviderCapabilities } from "./provider-capabilities";

export type CommonSubsetJsonSchema = Record<string, unknown>;

const MAX_ANY_OF_BRANCHES = 8;

export class UnsupportedSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedSchemaError";
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function withoutChecks<Field extends ZodType>(field: Field): Field {
  const checks = (field as unknown as { _zod?: { def?: { checks?: unknown[] } } })._zod?.def?.checks;
  if (checks === undefined || checks.length === 0) {
    return field;
  }
  const plainSkeleton = field._zod.def.type === "string"
    ? z.string()
    : field._zod.def.type === "number"
      ? z.number()
      : null;
  if (plainSkeleton !== null) {
    return plainSkeleton as unknown as Field;
  }
  throw new UnsupportedSchemaError("结构化输出 schema 禁止数值长度、pattern 与范围约束");
}

function normalizeField(field: ZodType): ZodType {
  if (field instanceof z.ZodLazy) {
    throw new UnsupportedSchemaError("结构化输出 schema 禁止递归（ZodLazy）");
  }
  if (field instanceof z.ZodString || field instanceof z.ZodNumber) {
    return withoutChecks(field);
  }
  if (field instanceof z.ZodBoolean || field instanceof z.ZodNull ||
    field instanceof z.ZodEnum || field instanceof z.ZodLiteral) {
    return field;
  }
  if (field instanceof z.ZodObject) {
    return normalizeObjectShape(field.shape);
  }
  if (field instanceof z.ZodArray) {
    return z.array(normalizeField(field.element as ZodType));
  }
  if (field instanceof z.ZodUnion) {
    if (field.options.length > MAX_ANY_OF_BRANCHES) {
      throw new UnsupportedSchemaError(`anyOf 分支数不能超过 ${MAX_ANY_OF_BRANCHES}`);
    }
    return z.union(field.options.map((option) => normalizeField(option as ZodType)) as [
      ZodType, ZodType, ...ZodType[],
    ]);
  }
  if (field instanceof z.ZodNullable) {
    return z.nullable(normalizeField(field.unwrap() as ZodType));
  }
  if (field instanceof z.ZodOptional) {
    return z.optional(normalizeField(field.unwrap() as ZodType));
  }
  if (field instanceof z.ZodDefault) {
    return (normalizeField(field.unwrap() as ZodType) as z.ZodType & {
      default: (value: unknown) => ZodType;
    }).default(field.def.defaultValue);
  }
  throw new UnsupportedSchemaError("结构化输出 schema 仅支持基础类型、enum、literal、array 与有限 anyOf");
}

function normalizeObjectShape(shape: z.ZodRawShape): z.ZodObject<z.ZodRawShape> {
  const normalizedShape: Record<string, ZodType> = {};
  for (const [propertyName, field] of Object.entries(shape)) {
    const normalizedField = normalizeField(field as ZodType);
    normalizedShape[propertyName] = normalizedField instanceof z.ZodOptional
      ? z.nullable(normalizedField.unwrap() as ZodType)
      : normalizedField;
  }
  return z.object(normalizedShape);
}

export function buildCommonSubsetJsonSchema(schema: ZodType): CommonSubsetJsonSchema {
  if (!(schema instanceof z.ZodObject)) {
    throw new UnsupportedSchemaError("结构化输出根 schema 必须是 ZodObject");
  }
  const generated = z.toJSONSchema(normalizeObjectShape(schema.shape), { unrepresentable: "throw" });
  if (!isPlainObject(generated) || generated.type !== "object") {
    throw new UnsupportedSchemaError("公共子集 JSON Schema 的根必须是 object");
  }
  const properties = isPlainObject(generated.properties) ? generated.properties : {};
  return {
    ...generated,
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
}

function pruneNode(value: unknown, disallowedKeywords: ReadonlySet<string>): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => pruneNode(entry, disallowedKeywords));
  }
  if (!isPlainObject(value)) {
    return value;
  }
  const pruned: Record<string, unknown> = {};
  for (const [keyword, keywordValue] of Object.entries(value)) {
    if (disallowedKeywords.has(keyword)) {
      continue;
    }
    pruned[keyword] = pruneNode(keywordValue, disallowedKeywords);
  }
  return pruned;
}

export function pruneSchemaForProvider(
  schema: CommonSubsetJsonSchema,
  capabilities: ProviderCapabilities,
): CommonSubsetJsonSchema {
  const disallowedKeywords = new Set(capabilities.disallowedSchemaKeywords);
  const pruned = pruneNode(schema, disallowedKeywords);
  if (!isPlainObject(pruned)) {
    throw new UnsupportedSchemaError("待降级 schema 必须是 object");
  }
  const properties = isPlainObject(pruned.properties) ? pruned.properties : {};
  return {
    ...pruned,
    type: "object",
    properties,
    required: Object.keys(properties),
    ...(disallowedKeywords.has("additionalProperties") ? {} : { additionalProperties: false }),
  };
}

function makeParseFailure<Output>(message: string): z.ZodSafeParseError<Output> {
  const error = new z.ZodError([{ code: "custom", path: [], message }]) as unknown as z.ZodError<Output>;
  return { success: false, error };
}

export function validateStructuredOutput<Output>(
  rawJsonText: string,
  schema: ZodType<Output>,
): z.ZodSafeParseResult<Output> {
  let parsedValue: unknown;
  try {
    parsedValue = JSON.parse(rawJsonText);
  } catch {
    return makeParseFailure<Output>("结构化输出不是合法 JSON");
  }
  return schema.safeParse(parsedValue);
}
