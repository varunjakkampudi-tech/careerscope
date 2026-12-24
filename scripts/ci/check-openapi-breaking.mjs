// Consumer contract / breaking-diff gate for the OpenAPI document (Stage 19, item 19.06).
// Pure comparison of two OpenAPI JSON files: a base (the contract consumers already use)
// and a head (the proposed contract). Additive changes pass; breaking changes are reported
// as a deterministic, sorted finding list and exit non-zero. Fail-closed: a missing file,
// invalid JSON, a document without paths, or an unknown argument exits non-zero and no
// "compatible" verdict is printed. This gate reads files only; it never calls the API,
// activates a provider, or edits the contract.
// Usage: node scripts/ci/check-openapi-breaking.mjs --base <openapi.json> --head <openapi.json>
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Throws unless `doc` is an OpenAPI document with at least one path and one operation. */
export function validateOpenApi(doc, label = 'document') {
  if (!isObject(doc)) throw new Error(`${label}: OpenAPI document must be a JSON object`);
  if (typeof doc.openapi !== 'string' && typeof doc.swagger !== 'string')
    throw new Error(`${label}: missing "openapi" version field`);
  if (!isObject(doc.paths) || Object.keys(doc.paths).length === 0)
    throw new Error(`${label}: OpenAPI document has no paths`);
  let operations = 0;
  for (const [path, item] of Object.entries(doc.paths)) {
    if (!isObject(item)) throw new Error(`${label}: path item ${path} must be an object`);
    for (const method of METHODS) if (isObject(item[method])) operations += 1;
  }
  if (operations === 0) throw new Error(`${label}: OpenAPI document has no operations`);
  return doc;
}

/** Resolves a local `#/...` $ref inside its own document; returns the schema unchanged otherwise. */
function deref(doc, schema) {
  let current = schema;
  const seen = new Set();
  while (isObject(current) && typeof current.$ref === 'string') {
    const ref = current.$ref;
    if (!ref.startsWith('#/') || seen.has(ref)) return current;
    seen.add(ref);
    let node = doc;
    for (const part of ref.slice(2).split('/')) {
      node = isObject(node) ? node[part.replaceAll('~1', '/').replaceAll('~0', '~')] : undefined;
    }
    if (!isObject(node)) return current;
    // Sibling keys (e.g. nullable next to $ref in OpenAPI 3.0) win over the target.
    const { $ref: _ignored, ...siblings } = current;
    current = { ...node, ...siblings };
  }
  return isObject(current) ? current : {};
}

/** Merged property map + required set, following $ref and allOf composition. */
function objectShape(doc, schema, seen = new Set()) {
  const resolved = deref(doc, schema);
  const properties = {};
  const required = new Set();
  const absorb = (node) => {
    if (isObject(node.properties)) Object.assign(properties, node.properties);
    if (Array.isArray(node.required))
      for (const name of node.required) if (typeof name === 'string') required.add(name);
  };
  absorb(resolved);
  if (Array.isArray(resolved.allOf)) {
    for (const part of resolved.allOf) {
      const key = JSON.stringify(part);
      if (seen.has(key)) continue;
      seen.add(key);
      const sub = objectShape(doc, part, seen);
      Object.assign(properties, sub.properties);
      for (const name of sub.required) required.add(name);
    }
  }
  return { properties, required };
}

function typeOf(schema) {
  if (Array.isArray(schema.type)) return [...schema.type].sort().join('|');
  return typeof schema.type === 'string' ? schema.type : null;
}

function compareSchema(
  baseDoc,
  headDoc,
  baseSchema,
  headSchema,
  location,
  direction,
  findings,
  seen,
) {
  const base = deref(baseDoc, baseSchema);
  const head = deref(headDoc, headSchema);
  const pairKey = `${location}|${JSON.stringify(baseSchema)}|${JSON.stringify(headSchema)}`;
  if (seen.has(pairKey)) return;
  seen.add(pairKey);

  const baseType = typeOf(base);
  const headType = typeOf(head);
  if (baseType && headType && baseType !== headType)
    findings.push({
      kind: 'property-type-change',
      location,
      detail: `type changed from ${baseType} to ${headType}`,
    });
  if (base.format && head.format && base.format !== head.format)
    findings.push({
      kind: 'property-type-change',
      location,
      detail: `format changed from ${base.format} to ${head.format}`,
    });
  // Dropping a type/format widens what a response may contain; adding one
  // narrows what a request may send. Both break existing consumers, and
  // neither is visible to a change-only comparison.
  if (direction === 'response' && baseType && !headType)
    findings.push({ kind: 'type-removed', location, detail: `response type ${baseType} removed` });
  if (direction === 'request' && !baseType && headType)
    findings.push({ kind: 'type-added', location, detail: `request type ${headType} added` });
  if (direction === 'response' && base.format && !head.format)
    findings.push({
      kind: 'format-removed',
      location,
      detail: `response format ${base.format} removed`,
    });
  if (direction === 'request' && !base.format && head.format)
    findings.push({
      kind: 'format-added',
      location,
      detail: `request format ${head.format} added`,
    });
  // Constraint movement: tightening a request or loosening a response breaks
  // consumers, whether the bound moves or appears/disappears.
  for (const [key, bound] of [
    ['minLength', 'lower'],
    ['minimum', 'lower'],
    ['minItems', 'lower'],
    ['minProperties', 'lower'],
    ['maxLength', 'upper'],
    ['maximum', 'upper'],
    ['maxItems', 'upper'],
    ['maxProperties', 'upper'],
  ]) {
    const baseValue = typeof base[key] === 'number' ? base[key] : null;
    const headValue = typeof head[key] === 'number' ? head[key] : null;
    if (baseValue === headValue) continue;
    const tightened =
      bound === 'lower'
        ? headValue !== null && (baseValue === null || headValue > baseValue)
        : headValue !== null && (baseValue === null || headValue < baseValue);
    const loosened =
      bound === 'lower'
        ? baseValue !== null && (headValue === null || headValue < baseValue)
        : baseValue !== null && (headValue === null || headValue > baseValue);
    if ((direction === 'request' && tightened) || (direction === 'response' && loosened))
      findings.push({
        kind: 'schema-constraint-change',
        location,
        detail: `${key} changed from ${baseValue ?? 'unbounded'} to ${headValue ?? 'unbounded'}`,
      });
  }
  if (
    (direction === 'request' && head.pattern && head.pattern !== base.pattern) ||
    (direction === 'response' && base.pattern && head.pattern !== base.pattern)
  )
    findings.push({
      kind: 'schema-constraint-change',
      location,
      detail: `pattern changed from ${base.pattern ?? 'none'} to ${head.pattern ?? 'none'}`,
    });
  if (
    direction === 'request' &&
    base.additionalProperties !== false &&
    head.additionalProperties === false
  )
    findings.push({
      kind: 'schema-constraint-change',
      location,
      detail: 'additionalProperties became false; previously accepted properties are rejected',
    });

  if (direction === 'response' && Array.isArray(base.enum) && !Array.isArray(head.enum))
    findings.push({ kind: 'enum-removed', location, detail: 'response enum removed (widened)' });
  if (direction === 'request' && !Array.isArray(base.enum) && Array.isArray(head.enum))
    findings.push({ kind: 'enum-added', location, detail: 'request enum added (narrowed)' });
  if (Array.isArray(base.enum) && Array.isArray(head.enum)) {
    for (const value of base.enum) {
      if (!head.enum.some((candidate) => JSON.stringify(candidate) === JSON.stringify(value)))
        findings.push({
          kind: 'removed-enum-value',
          location,
          detail: `enum value ${JSON.stringify(value)} removed`,
        });
    }
  }

  // A response value that may newly be null breaks consumers; a request value that may
  // no longer be null breaks senders. The reverse directions are safe widenings/narrowings.
  const baseNullable = base.nullable === true || typeOf(base)?.split('|').includes('null');
  const headNullable = head.nullable === true || typeOf(head)?.split('|').includes('null');
  if (direction === 'response' && !baseNullable && headNullable)
    findings.push({ kind: 'nullable-added', location, detail: 'response value may now be null' });
  if (direction === 'request' && baseNullable && !headNullable)
    findings.push({
      kind: 'nullable-removed',
      location,
      detail: 'request value may no longer be null',
    });

  const baseShape = objectShape(baseDoc, base);
  const headShape = objectShape(headDoc, head);
  for (const name of Object.keys(baseShape.properties)) {
    const propertyLocation = `${location}.${name}`;
    if (!(name in headShape.properties)) {
      findings.push({
        kind: `removed-${direction}-property`,
        location: propertyLocation,
        detail: `${direction} property removed`,
      });
      continue;
    }
    if (direction === 'response' && baseShape.required.has(name) && !headShape.required.has(name))
      findings.push({
        kind: 'response-property-became-optional',
        location: propertyLocation,
        detail: 'response property is no longer always present',
      });
    compareSchema(
      baseDoc,
      headDoc,
      baseShape.properties[name],
      headShape.properties[name],
      propertyLocation,
      direction,
      findings,
      seen,
    );
  }
  if (direction === 'request') {
    for (const name of headShape.required) {
      if (!baseShape.required.has(name))
        findings.push({
          kind: 'added-required-request-property',
          location: `${location}.${name}`,
          detail:
            name in baseShape.properties
              ? 'request property became required'
              : 'new required request property',
        });
    }
  }

  if (direction === 'response' && isObject(base.items) && !isObject(head.items))
    findings.push({
      kind: 'items-removed',
      location,
      detail: 'response array item schema removed',
    });
  if (direction === 'request' && !isObject(base.items) && isObject(head.items))
    findings.push({ kind: 'items-added', location, detail: 'request array item schema added' });
  if (isObject(base.items) && isObject(head.items))
    compareSchema(
      baseDoc,
      headDoc,
      base.items,
      head.items,
      `${location}[]`,
      direction,
      findings,
      seen,
    );
  // Union variants: compare each base variant against the head variant at the same index;
  // a dropped variant is a narrowed contract.
  for (const keyword of ['anyOf', 'oneOf']) {
    if (!Array.isArray(base[keyword])) continue;
    const headVariants = Array.isArray(head[keyword]) ? head[keyword] : [];
    base[keyword].forEach((variant, index) => {
      if (index >= headVariants.length)
        findings.push({
          kind: 'removed-schema-variant',
          location,
          detail: `${keyword} variant ${index} removed`,
        });
      else
        compareSchema(
          baseDoc,
          headDoc,
          variant,
          headVariants[index],
          `${location}(${keyword}[${index}])`,
          direction,
          findings,
          seen,
        );
    });
  }
}

/** Schema of a request/response body: first content media type with a schema, or a bare schema. */
function bodySchema(container) {
  if (!isObject(container)) return null;
  if (isObject(container.schema)) return container.schema;
  if (isObject(container.content)) {
    for (const mediaType of Object.keys(container.content).sort()) {
      const media = container.content[mediaType];
      if (isObject(media) && isObject(media.schema)) return media.schema;
    }
  }
  return null;
}

function parametersOf(doc, pathItem, operation) {
  const byKey = new Map();
  for (const list of [pathItem.parameters, operation.parameters]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const parameter = deref(doc, raw);
      if (typeof parameter.name === 'string' && typeof parameter.in === 'string')
        byKey.set(`${parameter.in}:${parameter.name}`, parameter);
    }
  }
  return byKey;
}

/** Media types a body container declares, mapped to their schemas (or null). */
function mediaSchemas(container) {
  const media = new Map();
  if (isObject(container) && isObject(container.content)) {
    for (const [mediaType, entry] of Object.entries(container.content))
      media.set(mediaType, isObject(entry) && isObject(entry.schema) ? entry.schema : null);
  }
  return media;
}

/**
 * Every base media type must survive: comparing only the first sorted media
 * type let a removed `application/json` hide behind a remaining `text/plain`.
 * Schemas are compared per surviving media type.
 */
function compareBodyMedia(
  baseDoc,
  headDoc,
  baseContainer,
  headContainer,
  location,
  direction,
  findings,
) {
  const baseMedia = mediaSchemas(baseContainer);
  const headMedia = mediaSchemas(headContainer);
  if (baseMedia.size === 0 || headMedia.size === 0) return false;
  for (const [mediaType, baseSchema] of baseMedia) {
    if (!headMedia.has(mediaType)) {
      findings.push({
        kind: 'removed-media-type',
        location,
        detail: `${direction} media type ${mediaType} removed`,
      });
      continue;
    }
    const headSchema = headMedia.get(mediaType);
    if (baseSchema && !headSchema)
      findings.push({
        kind: `removed-${direction}-body`,
        location,
        detail: `${direction} body schema removed for ${mediaType}`,
      });
    else if (baseSchema && headSchema)
      compareSchema(
        baseDoc,
        headDoc,
        baseSchema,
        headSchema,
        location,
        direction,
        findings,
        new Set(),
      );
  }
  return true;
}

function compareOperation(baseDoc, headDoc, path, method, baseItem, headItem, findings) {
  const where = `${method.toUpperCase()} ${path}`;
  const baseOperation = baseItem[method];
  const headOperation = headItem[method];

  // Newly requiring authentication, or changing the requirement, breaks
  // existing callers even when every schema is unchanged.
  const baseSecurity = baseOperation.security ?? baseDoc.security ?? [];
  const headSecurity = headOperation.security ?? headDoc.security ?? [];
  if (JSON.stringify(baseSecurity) !== JSON.stringify(headSecurity))
    findings.push({
      kind:
        Array.isArray(baseSecurity) && baseSecurity.length === 0
          ? 'security-added'
          : 'security-changed',
      location: where,
      detail: 'security requirement changed',
    });

  const baseParameters = parametersOf(baseDoc, baseItem, baseOperation);
  const headParameters = parametersOf(headDoc, headItem, headOperation);
  for (const [key, parameter] of baseParameters) {
    const location = `${where} parameter ${parameter.in}:${parameter.name}`;
    const headParameter = headParameters.get(key);
    if (!headParameter) {
      findings.push({ kind: 'removed-parameter', location, detail: 'parameter removed' });
      continue;
    }
    if (isObject(parameter.schema) && isObject(headParameter.schema))
      compareSchema(
        baseDoc,
        headDoc,
        parameter.schema,
        headParameter.schema,
        location,
        'request',
        findings,
        new Set(),
      );
  }
  for (const [key, parameter] of headParameters) {
    const baseParameter = baseParameters.get(key);
    if (parameter.required === true && baseParameter?.required !== true)
      findings.push({
        kind: 'newly-required-parameter',
        location: `${where} parameter ${parameter.in}:${parameter.name}`,
        detail: baseParameter ? 'parameter became required' : 'new required parameter',
      });
  }

  const baseRequest = deref(baseDoc, baseOperation.requestBody ?? {});
  const headRequest = deref(headDoc, headOperation.requestBody ?? {});
  const baseRequestSchema = bodySchema(baseRequest);
  const headRequestSchema = bodySchema(headRequest);
  if (baseRequestSchema && !headRequestSchema)
    findings.push({
      kind: 'removed-request-body',
      location: `${where} request body`,
      detail: 'request body removed',
    });
  if (!baseRequestSchema && headRequestSchema && headRequest.required === true)
    findings.push({
      kind: 'added-required-request-body',
      location: `${where} request body`,
      detail: 'new required request body',
    });
  if (baseRequestSchema && headRequestSchema) {
    if (baseRequest.required !== true && headRequest.required === true)
      findings.push({
        kind: 'request-body-became-required',
        location: `${where} request body`,
        detail: 'request body became required',
      });
    if (
      !compareBodyMedia(
        baseDoc,
        headDoc,
        baseRequest,
        headRequest,
        `${where} request body`,
        'request',
        findings,
      )
    )
      compareSchema(
        baseDoc,
        headDoc,
        baseRequestSchema,
        headRequestSchema,
        `${where} request body`,
        'request',
        findings,
        new Set(),
      );
  }

  const baseResponses = isObject(baseOperation.responses) ? baseOperation.responses : {};
  const headResponses = isObject(headOperation.responses) ? headOperation.responses : {};
  for (const status of Object.keys(baseResponses)) {
    const location = `${where} response ${status}`;
    if (!(status in headResponses)) {
      findings.push({
        kind: 'removed-response-status',
        location,
        detail: 'response status removed',
      });
      continue;
    }
    const baseResponse = deref(baseDoc, baseResponses[status]);
    const headResponse = deref(headDoc, headResponses[status]);
    const baseSchema = bodySchema(baseResponse);
    const headSchema = bodySchema(headResponse);
    if (baseSchema && !headSchema)
      findings.push({
        kind: 'removed-response-body',
        location,
        detail: 'response body schema removed',
      });
    else if (
      baseSchema &&
      headSchema &&
      !compareBodyMedia(
        baseDoc,
        headDoc,
        baseResponse,
        headResponse,
        location,
        'response',
        findings,
      )
    )
      compareSchema(
        baseDoc,
        headDoc,
        baseSchema,
        headSchema,
        location,
        'response',
        findings,
        new Set(),
      );
  }
}

/**
 * Returns the sorted list of breaking findings between two OpenAPI documents.
 * An empty list means the head contract is backward-compatible for existing consumers.
 * Throws (fail-closed) when either document is not a usable OpenAPI document.
 */
export function diffOpenApi(base, head) {
  validateOpenApi(base, 'base');
  validateOpenApi(head, 'head');
  const findings = [];
  for (const path of Object.keys(base.paths)) {
    const baseItem = base.paths[path];
    const headItem = head.paths[path];
    if (!isObject(headItem)) {
      findings.push({ kind: 'removed-path', location: path, detail: 'path removed' });
      continue;
    }
    for (const method of METHODS) {
      if (!isObject(baseItem[method])) continue;
      if (!isObject(headItem[method])) {
        findings.push({
          kind: 'removed-operation',
          location: `${method.toUpperCase()} ${path}`,
          detail: 'operation removed',
        });
        continue;
      }
      compareOperation(base, head, path, method, baseItem, headItem, findings);
    }
  }
  const seen = new Set();
  return findings
    .filter((finding) => {
      const key = `${finding.kind}|${finding.location}|${finding.detail}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => {
      // Codepoint order, not locale order, so findings are identical on every machine.
      for (const key of ['location', 'kind', 'detail']) {
        if (a[key] < b[key]) return -1;
        if (a[key] > b[key]) return 1;
      }
      return 0;
    });
}

function readDocument(path, label) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw new Error(`${label}: cannot read ${path}: ${error.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${label}: ${path} is not valid JSON: ${error.message}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  try {
    const known = new Set(['--base', '--head']);
    const values = new Map();
    for (let index = 0; index < args.length; index += 1) {
      const arg = args[index];
      if (!known.has(arg)) throw new Error(`unknown argument: ${arg}`);
      if (values.has(arg)) throw new Error(`duplicate argument: ${arg}`);
      const flagValue = args[index + 1];
      if (!flagValue || flagValue.startsWith('--')) throw new Error(`${arg} needs a value`);
      values.set(arg, flagValue);
      index += 1;
    }
    const basePath = values.get('--base');
    const headPath = values.get('--head');
    if (!basePath || !headPath)
      throw new Error(
        'usage: check-openapi-breaking.mjs --base <openapi.json> --head <openapi.json>',
      );
    const findings = diffOpenApi(readDocument(basePath, 'base'), readDocument(headPath, 'head'));
    if (findings.length) {
      console.error(`BREAKING: ${findings.length} breaking change(s) against ${basePath}:`);
      for (const finding of findings)
        console.error(`- [${finding.kind}] ${finding.location}: ${finding.detail}`);
      process.exit(1);
    }
    process.stdout.write(`OK: no breaking changes against ${basePath} (additive changes only).\n`);
  } catch (error) {
    console.error(`FAIL ${error.message}`);
    process.exit(1);
  }
}
