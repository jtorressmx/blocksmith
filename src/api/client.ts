import type {
   ProjectSpace,
   LibraryIndex,
   RemovalMode,
   SpaceDirectory,
   SpaceRemoval,
   SpaceTarget,
} from '@shared/spaces.ts';
import { apiUrl, navigateLibrary } from './space.ts';
import type { AgentId, AgentStatus, McpSession } from '@shared/agents.ts';
import type { LibraryProject, Setup } from '@shared/api.ts';
import type { BiomeInput } from '@shared/biome-schema.ts';
import { exportName } from '@shared/filename.ts';
import type { LiveCursor, LiveEvent } from '@shared/live.ts';
import { serializeMap } from '@shared/map.ts';
import { type ModelModRequest, modFilename, type ModTarget } from '@shared/mod-rules.ts';
import type { WorkshopModel } from '@shared/model-family.ts';
import type { LibraryChange, ModelCardChange, ModelLibrary } from '@shared/model-libraries.ts';
import type { PlanCard, SavedPlan } from '@shared/model-plan.ts';
import { maxModelProjectBytes, modelProjectExtension } from '@shared/model-project.ts';
import {
   worldFormat,
   type ChunkPosition,
   type WorldInfo,
   type WorldPreview,
   type WorldSelection,
   type WorldOptions,
   type WorldType,
} from '@shared/overworld.ts';
import type { Build, Point, Project, ProjectMap } from '@shared/types.ts';
import { formats, maxStructureBytes, minecraftVersion } from '@shared/versions.ts';
import type { ModelSummary } from '@shared/voxels.ts';

type Command =
   | { action: 'create-biome'; version: string; name: string; design: BiomeInput }
   | { action: 'language'; locale: string }
   | { action: 'create'; version: string; name: string; template: string; world?: WorldOptions }
   | { action: 'rename'; id: string; name: string }
   | { action: 'remove' | 'duplicate'; id: string }
   | { action: 'undo' | 'load-saved-chunks'; id: string; revision: number }
   | { action: 'import-map'; name: string; version: string; file: unknown }
   | { action: 'map'; id: string; revision: number; file: unknown }
   | { action: 'remove-place'; id: string; revision: number; place: string }
   | { action: 'settings'; path: string };

/** Execute a request and translate transport failures.
 * @param route Application endpoint relative to the API.
 * @param options Fetch parameters for a raw upload or command.
 * @param options.body Binary file or JSON string.
 * @param options.headers Content metadata.
 * @param options.method Request verb.
 * @param options.signal Cancel a read superseded by navigation or a newer revision.
 * @param options.cache Bypass browser storage for transient observations.
 * @param options.keepalive Let a subscription close finish during page dismissal.
 * @param workspace Explicit project for directory previews and actions.
 * @returns A successful response with its body unconsumed.
 */
async function request(
   route: string,
   options?: Pick<RequestInit, 'method' | 'headers' | 'body' | 'signal' | 'cache' | 'keepalive'>,
   workspace?: string
) {
   let response: Response;
   try {
      response = await fetch(apiUrl(route, workspace), options);
   } catch {
      throw new Error('Sin conexión con Blocksmith. Comprueba que el servidor esté en marcha.');
   }
   if (!response.ok) {
      const result: unknown = await response.json().catch(() => null);
      if (
         result &&
         typeof result === 'object' &&
         'error' in result &&
         typeof result.error === 'string'
      )
         throw new Error(result.error);
      throw new Error('No se pudo completar la solicitud.');
   }
   return response;
}

/** Read available projects and supported targets. No inputs.
 * @returns Current directory.
 */
export async function spaces(): Promise<SpaceDirectory> {
   return (await request('spaces')).json();
}

/** Read the homepage across projects without fetching editable files. No inputs.
 * @returns Directory and scoped summaries, including the global library.
 */
export async function libraryIndex(): Promise<LibraryIndex> {
   return (await request('library-index', undefined, 'legacy')).json();
}

/** Resolve a navigable project URL that also survives reloads.
 * @param id Registered project UUID.
 * @param section Project grid or a dedicated gallery inside it.
 * @returns Relative project URL.
 */
export function spaceLink(id: string, section: string = 'contenido') {
   return '?workspace=' + encodeURIComponent(id) + '#' + section;
}

/** Create a catalog-backed project and open its content.
 * @param selection Project creation fields.
 * @param selection.name Project name.
 * @param selection.target Supported release.
 * @returns Completion after requesting navigation.
 */
export async function openSpace(selection: { name: string; target: SpaceTarget }) {
   const created: ProjectSpace = await (
      await request('spaces', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify(selection),
      })
   ).json();
   navigateLibrary(spaceLink(created.id));
}

/** Rename an existing project without changing its target.
 * @param space Observed project revision by name.
 * @param name New single-line name.
 * @returns Completion when the directory has been updated.
 */
export async function renameSpace(space: ProjectSpace, name: string) {
   await request(
      'space-name',
      {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ previous: space.name, name }),
      },
      space.id
   );
}

/** Read the saved contents before asking for a deletion decision.
 * @param id Project being reviewed.
 * @param signal Cancellation on dismissal.
 * @returns Resource counts and confirmation token.
 */
export async function spaceRemoval(id: string, signal: AbortSignal): Promise<SpaceRemoval> {
   return (await request('space-removal', { signal }, id)).json();
}

/** Retire a project only if the reviewed content is still current.
 * @param id Registered project identifier.
 * @param token Observed revisions.
 * @param mode Whether to keep items in the global library or delete them.
 * @returns Completion once the directory change commits.
 */
export async function removeSpace(id: string, token: string, mode: RemovalMode) {
   await request(
      'space-removal',
      {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ token, mode }),
      },
      id
   );
}

/** Load at most four lightweight summaries for a project card.
 * @param id Project identifier.
 * @param signal Cancellation when the card leaves the screen.
 * @returns Recent model covers and supplementary construction previews.
 */
export async function spacePreview(
   id: string,
   signal: AbortSignal
): Promise<{ models: Pick<ModelSummary, 'id' | 'revision'>[]; builds: LibraryProject[] }> {
   return (await request('space-preview', { signal }, id)).json();
}

/** Read the latest server configuration.
 * @param requested Destination captured before any asynchronous reads.
 * @returns Profile settings and the directory used to resolve the initial project.
 */
export async function setup(
   requested: string
): Promise<{ config: Setup; directory: SpaceDirectory }> {
   const directory = await spaces();
   if (requested !== 'legacy' && !directory.spaces.some((item) => item.id === requested))
      throw new Error('Este proyecto no está disponible.');
   return { config: await (await request('setup', undefined, requested)).json(), directory };
}

/** Install or remove the optional server after an explicit user decision.
 * @param action Action confirmed in the Bedrock settings.
 * @returns Completion after the installation state changes.
 */
export async function changeBedrockServer(action: 'install' | 'remove') {
   await request('bedrock-server', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
         action === 'install' ? { action, acceptedTerms: true } : { action, confirmRemoval: true }
      ),
   });
}

/** Request local world metadata only when the user chooses saved terrain.
 * @param version Qualified release selected in the creation dialog.
 * @param signal Cancellation when changing terrain sources.
 * @returns Available worlds for this edition.
 */
export async function savedWorlds(version: string, signal: AbortSignal): Promise<WorldInfo[]> {
   return (
      await request('worlds?' + new URLSearchParams({ version }), { cache: 'no-store', signal })
   ).json();
}

/** Read a selected folder on desktop or stream a single archive to the local service.
 * @param signal Cancels the operation when closing the dialog.
 * @param file Optional ZIP or MCWORLD upload. Omit for the native folder picker.
 * @returns Temporary world handle, or null when the picker is dismissed.
 */
export async function openWorld(signal: AbortSignal, file?: File): Promise<WorldInfo | null> {
   return (
      await request(file ? 'world-import' : 'select-world', {
         method: 'POST',
         signal,
         body: file,
         headers: file
            ? { 'Content-Type': 'application/octet-stream' }
            : { 'X-Blocksmith-Desktop': '1' },
      })
   ).json();
}

/** Discard a manual source after copying or cancelling.
 * @param save Opaque session token.
 * @returns Completion after the local service drops the handle.
 */
export async function closeWorld(save: string) {
   await request('world-release', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ save }),
      keepalive: true,
   });
}

/** Inspect terrain and missing coverage before creating a project.
 * @param target Selected source, coordinates and radius.
 * @param signal Cancels obsolete map requests.
 * @param chunks Explicit selection to prepare, omitted for read-only inspection.
 * @returns A PNG preview and chunk counts.
 */
export async function worldArea(
   target: WorldSelection,
   signal: AbortSignal,
   chunks?: ChunkPosition[]
): Promise<WorldPreview> {
   return (
      await request(chunks ? 'world-prepare' : 'world-area', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ ...target, chunks }),
         signal,
      })
   ).json();
}

/** Read active sessions or disconnect exactly one without changing registrations.
 * @param id Optional session UUID selected by the user.
 * @returns Remaining live MCP connections.
 */
export async function agentSessions(id?: string): Promise<McpSession[]> {
   return (
      await request('agents', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'X-Blocksmith-Desktop': '1' },
         body: JSON.stringify(id ? { action: 'disconnect', id } : { action: 'sessions' }),
      })
   ).json();
}

/** Check the current user's MCP registrations on desktop. No inputs.
 * @returns Current registrations and separately observed running builds.
 */
export async function agents(): Promise<{ clients: AgentStatus[]; sessions: McpSession[] }> {
   return (await request('agents')).json();
}

/** Register Blocksmith in one desktop client.
 * @param id Supported agent selected by the user.
 * @param replace Whether to switch an existing verified connection to this build.
 * @returns The registration status after the operation.
 */
export async function installAgent(id: AgentId, replace = false): Promise<AgentStatus> {
   return (
      await request('agents', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json', 'X-Blocksmith-Desktop': '1' },
         body: JSON.stringify({ id, replace }),
      })
   ).json();
}

/** Pick the game installation through the desktop folder dialog. No inputs.
 * @returns Absolute path or null if dismissed.
 */
export async function selectFolder(): Promise<string | null> {
   const response = await request('select-folder', {
      method: 'POST',
      headers: { 'X-Blocksmith-Desktop': '1' },
   });
   const result: unknown = await response.json();
   return typeof result === 'string' ? result : null;
}

/** List project metadata and current MCP activity.
 * @param open Optional project being viewed, including a provisional workspace.
 * @param workspace Destination for a pending navigation.
 * @returns Library entries ordered by most recent project update.
 */
export async function projects(open?: string, workspace?: string): Promise<LibraryProject[]> {
   return (
      await request(
         open ? 'projects?open=' + encodeURIComponent(open) : 'projects',
         undefined,
         workspace
      )
   ).json();
}

/** Read a public preconstruction sheet without fetching any private design.
 * @param planId Current plan revision in the open project.
 * @param signal Abort on dismissal.
 * @returns The complete plan and its optional publication target.
 */
export async function readPlan(planId: string, signal: AbortSignal): Promise<SavedPlan> {
   return (await request('model-plan?' + new URLSearchParams({ planId }), { signal })).json();
}

/** Read the local workshop gallery without transferring full designs.
 * @param workspace Destination for a pending navigation.
 * @returns Pending plans, recent publications and their gallery groups.
 */
export async function modelGallery(workspace?: string): Promise<{
   plans: PlanCard[];
   models: ModelSummary[];
   libraries: ModelLibrary[];
}> {
   return (await request('model-gallery', undefined, workspace)).json();
}

/** Apply an action to a published model.
 * @param change The confirmed move or removal.
 * @returns Completion after the server saves the action.
 */
export async function updateModelCard(change: ModelCardChange): Promise<void> {
   await request('model-gallery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(change),
   });
}

/** Update a gallery group without changing its models.
 * @param change New group or revision-bound edit or removal.
 * @returns ID to select after refreshing, or null for the full gallery.
 */
export async function saveLibrary(change: LibraryChange): Promise<{ id: string | null }> {
   return (
      await request('model-libraries', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify(change),
      })
   ).json();
}

/** Load the published family on entry or on receiving a new revision.
 * @param id Published model identifier.
 * @param signal Cancellation when the selected revision changes.
 * @returns A complete snapshot with purpose, final grids and local appearance references.
 */
export async function readModel(id: string, signal: AbortSignal): Promise<WorkshopModel> {
   return (await request('voxel-models?' + new URLSearchParams({ id }), { signal })).json();
}

/** Load the versioned export rules independently of local installations.
 * @param signal Cancel the read when the tab closes.
 * @returns Supported editions, game versions, content kinds and rule revisions.
 */
export async function modTargets(signal: AbortSignal): Promise<ModTarget[]> {
   return (await request('mod-targets', { cache: 'no-store', signal })).json();
}

/** Read a revision.
 * @param id Project identifier.
 * @param support Include placement checks for the export dialog.
 * @param signal Abort a superseded revision read.
 * @param workspace Explicit project for a directory thumbnail.
 * @returns Geometry with palette, project metadata and optional warnings.
 */
export async function read(
   id: string,
   support = false,
   signal?: AbortSignal,
   workspace?: string
): Promise<Build> {
   const query = new URLSearchParams({ id });
   if (support) query.set('support', '1');
   return (await request('build?' + query, { signal }, workspace)).json();
}

/** Wait for one public draft change, or release the viewer when no signal is supplied.
 * @param projectId Project open in free flight.
 * @param viewerId Random identity scoped to one continuous observation.
 * @param signal Cancellation of the pending read, omitted to close during navigation.
 * @param cursor Last accepted sequence, omitted when requesting a current snapshot.
 * @returns The authenticated connection state and any update, or an empty reply on close.
 */
export async function observe(
   projectId: string,
   viewerId: string,
   signal?: AbortSignal,
   cursor?: LiveCursor
): Promise<{ connected?: boolean; event?: LiveEvent }> {
   const response = await request('live', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, viewerId, cursor, close: signal ? undefined : true }),
      cache: 'no-store',
      keepalive: !signal,
      signal,
   });
   return signal ? response.json() : {};
}

/** Read display names including air for the layer plan.
 * @param version Installed Java release.
 * @param locale Minecraft dictionary code.
 * @returns Names indexed by namespaced block ID.
 */
export async function blockNames(version: string, locale: string): Promise<Map<string, string>> {
   const response = await request('block-names?' + new URLSearchParams({ version, locale }));
   return new Map(await response.json());
}

/** Apply a local change.
 * @param op Typed command with its action and corresponding fields.
 * @param signal Optional cancellation of world generation.
 * @returns Updated project for writes, null for preferences or removal.
 */
export async function command(op: Command, signal?: AbortSignal): Promise<Project | null> {
   return (
      await request('command', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify(op),
         signal,
      })
   ).json();
}

/** Preview the same validated landscape the world creation command will store.
 * @param version Selected Minecraft edition and release.
 * @param design Biome, contour and height strokes.
 * @param signal Cancellation after another selection or dismissal.
 * @returns The relief image, playable column count and player feet coordinates.
 */
export async function biomeArea(
   version: string,
   design: BiomeInput,
   signal: AbortSignal
): Promise<{ image: string; columns: number; spawn: Point }> {
   return (
      await request('biome-area', {
         method: 'POST',
         headers: { 'Content-Type': 'application/json' },
         body: JSON.stringify({ version, design }),
         signal,
      })
   ).json();
}

/** Create a project from a schematic without editing the original.
 * @param name Project title.
 * @param version Target edition and release key.
 * @param file Selected local file.
 * @returns Imported project.
 */
export async function upload(name: string, version: string, file: File): Promise<Project> {
   const { edition } = minecraftVersion(version);
   const format = formats[edition];
   if (!file.name.toLowerCase().endsWith('.' + format))
      throw new Error('Elige un archivo .' + format + ' para esta edición.');
   const limit = edition === 'bedrock' ? maxStructureBytes : 16 * 1024 * 1024;
   if (file.size > limit) throw new Error('El archivo supera los ' + limit / 1048576 + ' MiB.');
   return (
      await request(format + '?' + new URLSearchParams({ name, version }), {
         method: 'POST',
         body: file,
      })
   ).json();
}

/** Offer a local download without exposing a writable folder.
 * @param file Binary or JSON contents.
 * @param name Suggested base filename.
 * @param extension File type to append.
 * @returns Nothing.
 */
function offer(file: Blob, name: string, extension: string) {
   const anchor = document.createElement('a');
   anchor.href = URL.createObjectURL(file);
   anchor.download = (exportName(name) || 'Blocksmith') + extension;
   anchor.click();
   setTimeout(() => URL.revokeObjectURL(anchor.href), 10000);
}

/** Download an editable workshop family and its referenced resources.
 * @param model Name and revision selected in the workshop.
 * @returns Completion after offering the versioned project file.
 */
export async function downloadModelProject(model: Pick<ModelSummary, 'id' | 'name' | 'revision'>) {
   const query = new URLSearchParams({ id: model.id, revision: String(model.revision) });
   const response = await request('model-project?' + query);
   offer(await response.blob(), model.name, modelProjectExtension);
}

/** Package the selected appearance using the chosen static profile.
 * @param model Published revision, appearance, rule revision and game properties.
 * @param target Catalog profile to use when naming the download.
 * @returns Completion once the browser has offered the mod or add-on.
 */
export async function downloadModelMod(model: ModelModRequest, target: ModTarget) {
   const { id, revision, variantId, stateId, ...mod } = model;
   const response = await request('model-mod', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, revision, variantId, stateId, mod }),
   });
   offer(await response.blob(), modFilename(model.spec, target, model.revision), '');
}

/** Import a selected workshop archive as a new published model.
 * @param file Local archive selected in the model gallery.
 * @returns Metadata for the new model.
 */
export async function uploadModelProject(file: File): Promise<ModelSummary> {
   if (file.size > maxModelProjectBytes)
      throw new Error('El proyecto de taller supera los 32 MiB.');
   return (
      await request('model-project', {
         method: 'POST',
         body: file,
         headers: { 'Content-Type': 'application/octet-stream' },
      })
   ).json();
}

/** Download the versioned navigation file without block data or local progress.
 * @param map Full validated project map.
 * @param name Project name used as the file basename.
 * @returns Nothing.
 */
export function downloadMap(map: ProjectMap, name: string) {
   offer(new Blob([serializeMap(map)], { type: 'application/json' }), name, '.bsmap');
}

/** Export the latest saved map from the gallery without transferring block geometry.
 * @param project Library entry whose map should be downloaded.
 * @returns Completion once the local file is offered.
 */
export async function downloadProjectMap(project: Project) {
   const response = await request('bsmap?' + new URLSearchParams({ id: project.id }));
   downloadMap(await response.json(), project.name);
}

/** Download the native structure format for a project's edition.
 * @param project Project with its name, identifier and reviewed revision for terrain builds.
 * @param name Suggested filename, defaulting to the project title.
 * @param zone Optional saved zone ID.
 * @returns Completion after triggering the browser download.
 */
export async function download(project: Project, name = project.name, zone?: string) {
   const query = new URLSearchParams({ id: project.id });
   if (project.world) query.set('revision', String(project.revision));
   if (zone) query.set('zone', zone);
   const format = formats[project.edition];
   offer(await (await request(format + '?' + query)).blob(), name, '.' + format);
}

/** Offer the whole saved revision in its edition's standalone world container.
 * @param project Selected library revision, independent of the active viewer zone.
 * @param name Suggested archive basename, defaulting to the project title.
 * @param type Terrain selection for this download.
 * @returns Completion after starting the browser download.
 */
export async function downloadWorld(project: Project, type: WorldType, name = project.name) {
   const format = worldFormat(project.version);
   if (!format) throw new Error('Esta versión de Minecraft no admite la exportación de mundos.');
   const query = new URLSearchParams({ id: project.id, revision: String(project.revision) });
   query.set('type', type);
   const response = await request('world?' + query);
   offer(await response.blob(), name, '.' + format);
}

/** Format a workflow failure for display.
 * @param error Rejected operation.
 * @returns A localized message.
 */
export function message(error: unknown) {
   return error instanceof Error ? error.message : 'No se pudo completar la operación.';
}
