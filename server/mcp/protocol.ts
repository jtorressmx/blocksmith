import type { Annotations, CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { type Edition, minecraftVersion } from '../../shared/versions.ts';
import { UserError } from '../core/limits.ts';

export const id = z
   .uuid()
   .describe(
      'Exact project UUID copied in Blocksmith or returned by list_projects or create_project.'
   );
export const version = z
   .string()
   .min(1)
   .max(80)
   .describe(
      'Exact id from list_versions, or a release with edition. Unqualified IDs default to Java.'
   );
export const edition = z
   .enum(['java', 'bedrock'])
   .optional()
   .describe('Minecraft edition. Reuse the project edition for existing builds.');

/** Accept explicit editions while preserving legacy Java identifiers.
 * @param version Listed ID or an unqualified release with an explicit edition.
 * @param edition Optional edition selected by the caller.
 * @returns The single key used for discovery, creation and placement.
 */
export function targetVersion(version: string, edition?: Edition): string {
   const selected = minecraftVersion(version);
   if (selected.edition === 'bedrock' && edition === 'java')
      throw new UserError('La versión de Bedrock no corresponde a la edición Java.');
   return edition === 'bedrock' ? 'bedrock:' + selected.release : version;
}
export const name = z.string().trim().min(1).max(80);
export const offset = z
   .int()
   .nonnegative()
   .optional()
   .describe('Number of matching results to skip, default 0.');
export const revision = z
   .int()
   .positive()
   .describe('Current project revision, obtained from inspect_project or the latest write.');
export const previewId = z
   .uuid()
   .describe('Latest private draft ID from edit_blocks or a staged edit_map in this MCP session.');
export const query = { readOnlyHint: true, openWorldHint: false };
export const addition = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
export const modification = { readOnlyHint: false, destructiveHint: true, openWorldHint: false };
export const agentAudience: Annotations = { audience: ['assistant'] };

/**
 * Translate failures from text and image tools without exposing implementation details.
 * @param error Thrown value from the tool handler.
 * @returns A recoverable MCP error with a public message.
 */
export function failure(error: unknown): CallToolResult {
   const text =
      error instanceof UserError
         ? error.message
         : 'No se pudo completar la operación local. Revisa la instalación y el almacenamiento.';
   return { isError: true, content: [{ type: 'text', text }] };
}

/**
 * Convert tool results and controlled failures to JSON-RPC content without leaking internals.
 * @param action Synchronous callback receiving no arguments and returning JSON-compatible data.
 * @returns A textual result or a recoverable tool error.
 */
export function reply(action: () => unknown): CallToolResult {
   try {
      return { content: [{ type: 'text', text: JSON.stringify(action()) }] };
   } catch (error) {
      return failure(error);
   }
}
