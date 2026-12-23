import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import { NtpoProjectFile } from "@ntpo/contracts";

import { fromLenientJson } from "./schemaJson.ts";

export const NtpoProjectFileFromJson = fromLenientJson(NtpoProjectFile);

const decodeNtpoProjectFile = Schema.decodeExit(NtpoProjectFileFromJson);

export function parseNtpoProjectFile(contents: string): NtpoProjectFile | null {
  const decoded = decodeNtpoProjectFile(contents);
  return Exit.isSuccess(decoded) ? decoded.value : null;
}

export function buildNtpoProjectFileJsonSchema(): Record<string, unknown> {
  const document = Schema.toJsonSchemaDocument(NtpoProjectFile, { onExcessProperty: "error" });
  const jsonSchema: Record<string, unknown> = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    ...document.schema,
  };
  if (document.definitions && Object.keys(document.definitions).length > 0) {
    jsonSchema.$defs = document.definitions;
  }
  return jsonSchema;
}
