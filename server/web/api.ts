import { z } from 'zod';

import { biomeDesign } from '../../shared/biome-schema.ts';
import { emptyMap } from '../../shared/map.ts';
import { maxModelProjectBytes, modelProjectExtension } from '../../shared/model-project.ts';
import { assetId } from '../../shared/sound-schema.ts';
import { worldTypes } from '../../shared/overworld.ts';
import { frames, species } from '../../shared/types.ts';
import { visualAssetId } from '../../shared/visual-schema.ts';
import { schedule } from '../../shared/work.ts';
import { command, locale } from './commands.ts';
import { configuration } from './configuration.ts';
import { list, read, UserError } from '../core/index.ts';
import { textureQuery } from '../core/texture-input.ts';
import {
   blockRequest,
   exportBlock,
   exportModelMod,
   modelModRequest,
} from '../core/workshop/block-mod.ts';
import { describeRules, modTargets, ruleQuery } from '../game/mods/rules.ts';
import {
   changeModelCard,
   changeModelLibrary,
   modelLibraries,
} from '../core/workshop/model-libraries.ts';
import { galleryModels } from '../core/workshop/activity.ts';
import { exportModelProject, importModelProject } from '../core/workshop/model-project.ts';
import { planCards, readPlan } from '../core/workshop/model-plans.ts';
import { listModels, modelCover, modelPreviews, workshopModel } from '../core/workshop/models.ts';
import {
   createSpace,
   currentSpace,
   inSpace,
   renameSpace,
   spaceDirectory,
   spaceInput,
} from '../core/projects/database.ts';
import { buildPreviews, stored } from '../core/projects/queries.ts';
import { removeSpace, spaceRemoval } from '../core/projects/space-actions.ts';
import { assetWave } from '../core/workshop/sound-assets.ts';
import { supportSteps } from '../core/inspection/support.ts';
import { textureAsset } from '../core/workshop/visual-assets.ts';
import { exchange } from './exchange.ts';
import { bedrock, nativeState } from '../game/resources/bedrock.ts';
import { entityModel } from '../game/models/entity.ts';
import { blockNames, catalog, model, sound, texture } from '../game/index.ts';
import { stackSizes } from '../game/resources/registry.ts';
import { generateTexture } from '../game/resources/texture-gen.ts';
import { bytes, json, payload } from './http.ts';
import { observe } from '../live/observers.ts';
import { projectActivity } from '../live/registry.ts';
import { starters } from './starters.ts';
import {
   prepareArea,
   prepareInput,
   previewArea,
   previewBiome,
   previewInput,
} from '../world/preview.ts';
import { landscape } from '../world/biome.ts';
import { importWorld } from '../world/archive.ts';
import { descriptions, releaseWorld } from '../world/saves.ts';
import { dependencyRequest, manageBedrock } from '../world/bedrock-server.ts';
import { savedWorlds } from '../world/generate.ts';
import { terrainBytes } from '../world/storage.ts';
import { exportWorld } from '../world/export.ts';

const version = z.string().min(1).max(80);
const batch = z.object({ version, states: z.array(z.string().max(512)).max(512) });

/** Dispatch same-origin library and rendering requests.
 * @param req Local browser request.
 * @param url Parsed path and query.
 * @returns Model families, project data, terrain previews, bounded live reads or a binary asset.
 */
export async function api(req: Request, url: URL): Promise<Response> {
   const { pathname, searchParams: q } = url;
   if (pathname === '/api/litematic' || pathname === '/api/mcstructure')
      return exchange(req, q, pathname === '/api/mcstructure');
   switch (req.method + ' ' + pathname) {
      case 'GET /api/space-preview': {
         const models = modelPreviews();
         return json({ models, builds: buildPreviews(4 - models.length) });
      }
      case 'GET /api/library-index': {
         const directory = spaceDirectory();
         const contents = [null, ...directory.spaces].map((space) =>
            inSpace(space, () => ({
               space,
               builds: list(),
               models: galleryModels(listModels()),
            }))
         );
         return json({ ...directory, contents });
      }
      case 'GET /api/spaces':
         return json(spaceDirectory());
      case 'POST /api/spaces':
         return json(createSpace(spaceInput.parse(await payload(req))));
      case 'POST /api/space-name':
         renameSpace(await payload(req));
         return json(null);
      case 'GET /api/space-removal':
         return json(spaceRemoval());
      case 'POST /api/space-removal':
         removeSpace(await payload(req));
         return json(null);
      case 'GET /api/setup': {
         const setup = configuration();
         if (!currentSpace()) starters(setup);
         return json(setup);
      }
      case 'GET /api/projects': {
         const projects = list(
            z
               .uuid()
               .optional()
               .parse(q.get('open') ?? undefined)
         );
         const activity = projectActivity(projects);
         return json(
            projects.map((project) => ({ ...project, mcpStatus: activity.get(project.id) }))
         );
      }
      case 'GET /api/bsmap':
         return json(stored(z.uuid().parse(q.get('id'))).map ?? emptyMap);
      case 'GET /api/worlds':
         return json(descriptions(version.parse(q.get('version'))));
      case 'POST /api/world-prepare':
         return json(await prepareArea(prepareInput.parse(await payload(req)), req.signal));
      case 'POST /api/world-area':
         return json(await previewArea(previewInput.parse(await payload(req)), req.signal));
      case 'POST /api/biome-area': {
         const input = z.strictObject({ version, design: biomeDesign }).parse(await payload(req));
         const site = landscape(input.version, input.design);
         return json({
            image: previewBiome(site),
            columns: site.world.biomeMap.columns,
            spawn: site.spawn,
         });
      }
      case 'POST /api/world-import':
         if (!req.body) throw new UserError('Selecciona una partida.');
         return json(await importWorld(req.body, req.signal));
      case 'POST /api/world-release':
         releaseWorld(z.object({ save: z.string().max(255) }).parse(await payload(req)).save);
         return json(null);
      case 'GET /api/saves':
         return json(savedWorlds(version.optional().parse(q.get('version') ?? undefined)));
      case 'GET /api/overworld':
         return new Response(new Uint8Array(terrainBytes(z.uuid().parse(q.get('id')))), {
            headers: {
               'Content-Type': 'application/octet-stream',
               'Cache-Control': 'private, max-age=3600',
            },
         });
      case 'GET /api/model-plan':
         return json(readPlan(z.uuid().parse(q.get('planId'))));
      case 'GET /api/model-gallery':
         return json({
            plans: planCards(),
            models: galleryModels(listModels()),
            libraries: modelLibraries(),
         });
      case 'POST /api/model-gallery':
         changeModelCard(await payload(req));
         return json(null);
      case 'POST /api/model-libraries':
         return json({ id: changeModelLibrary(await payload(req)) });
      case 'GET /api/voxel-models':
         return json(q.has('id') ? workshopModel(z.uuid().parse(q.get('id'))) : listModels());
      case 'GET /api/mod-targets':
         return json(
            modTargets().filter((t) => !currentSpace() || t.id === currentSpace()?.target)
         );
      case 'GET /api/mod-rules':
         return json(
            describeRules(
               ruleQuery.parse({
                  ...Object.fromEntries(q),
                  rulesVersion: Number(q.get('rulesVersion')),
               })
            )
         );
      case 'POST /api/model-mod':
      case 'POST /api/block-mod': {
         const body = await payload(req);
         const { bytes, filename } =
            pathname === '/api/block-mod'
               ? await exportBlock(blockRequest.parse(body))
               : await exportModelMod(modelModRequest.parse(body));
         return new Response(new Uint8Array(bytes), {
            headers: {
               'Content-Type': 'application/octet-stream',
               'Content-Disposition': 'attachment; filename="' + filename + '"',
               'Cache-Control': 'no-store',
            },
         });
      }
      case 'GET /api/model-project': {
         const archive = exportModelProject(
            z.uuid().parse(q.get('id')),
            z.coerce.number().int().positive().parse(q.get('revision'))
         );
         return new Response(archive, {
            headers: {
               'Content-Type': 'application/zip',
               'Content-Disposition': 'attachment; filename="model' + modelProjectExtension + '"',
               'Cache-Control': 'no-store',
            },
         });
      }
      case 'POST /api/model-project':
         return json(
            await importModelProject(await bytes(req, maxModelProjectBytes), req.signal),
            201
         );
      case 'GET /api/voxel-cover': {
         const cover = modelCover(
            z.uuid().parse(q.get('id')),
            z.coerce.number().int().positive().parse(q.get('revision'))
         );
         return new Response(new Uint8Array(cover), {
            headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' },
         });
      }
      case 'GET /api/world': {
         if (q.has('zone'))
            throw new UserError(
               'El mundo incluye el proyecto completo. Quita la selección de zona.'
            );
         const { bytes, format } = await exportWorld(
            z.uuid().parse(q.get('id')),
            z.coerce.number().int().positive().parse(q.get('revision')),
            req.signal,
            z
               .enum(worldTypes)
               .optional()
               .parse(q.get('type') ?? undefined)
         );
         return new Response(new Uint8Array(bytes), {
            headers: {
               'Content-Type': format === 'zip' ? 'application/zip' : 'application/octet-stream',
               'Content-Disposition': 'attachment; filename="world.' + format + '"',
               'Cache-Control': 'no-store',
            },
         });
      }
      case 'GET /api/build': {
         const build = read(z.uuid().parse(q.get('id')));
         if (q.get('support') === '1') {
            build.support = await schedule(supportSteps(build.version, build), req.signal);
            const target = bedrock(build.version);
            build.stackSizes = stackSizes(
               build.version,
               build.palette,
               target && ((state) => nativeState(target, state).name)
            );
         }
         return json(build);
      }
      case 'POST /api/bedrock-server':
         return json(await manageBedrock(dependencyRequest.parse(await payload(req)), req.signal));
      case 'POST /api/command':
         return json(await command(await payload(req), req.signal));
      case 'POST /api/live':
         return json(await observe(await payload(req), req.signal));
      case 'GET /api/block-names':
         return json(blockNames(version.parse(q.get('version')), locale.parse(q.get('locale'))));
      case 'GET /api/catalog':
         return json(
            catalog(
               version.parse(q.get('version')),
               locale.optional().parse(q.get('locale') ?? undefined)
            )
         );
      case 'POST /api/models': {
         const data = batch.parse(await payload(req));
         return json(
            data.states.map((state) => {
               if (!state.startsWith('entity:')) return model(data.version, state);
               const figures = z.enum([...species, ...frames]);
               const key = /^entity:([a-z_]+)(?:\[item=([a-z0-9_]{1,80})\])?$/.exec(state);
               if (!key) throw new UserError('La figura contiene un identificador inválido.');
               return entityModel(data.version, figures.parse(key[1]), key[2]);
            })
         );
      }
      case 'GET /api/workshop-texture': {
         const { png } = textureAsset(visualAssetId.parse(q.get('id')));
         return new Response(new Uint8Array(png), {
            headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' },
         });
      }
      case 'GET /api/workshop-sound': {
         const data = await assetWave(assetId.parse(q.get('id')));
         return new Response(new Uint8Array(data), {
            headers: { 'Content-Type': 'audio/wav', 'Cache-Control': 'private, no-store' },
         });
      }
      case 'GET /api/sound': {
         const clip = await sound(
            version.parse(q.get('version')),
            z.string().min(1).max(96).parse(q.get('event')),
            z.coerce.number().int().min(0).max(31).parse(q.get('variant'))
         );
         if (!clip) return new Response(null, { status: 204 });
         return new Response(new Uint8Array(clip.bytes), {
            headers: {
               'Content-Type': 'audio/ogg',
               'Cache-Control': 'private,max-age=3600',
               'X-Sound-Pitch': String(clip.pitch),
               'X-Sound-Volume': String(clip.volume),
            },
         });
      }
      case 'GET /api/texture': {
         const release = version.parse(q.get('version'));
         const state = q.get('state');
         const key = state ? model(release, state).faces[0]?.texture : q.get('key');
         if (!key) throw new UserError('Este bloque no tiene una textura visible.');
         const png = texture(release, key);
         return new Response(new Uint8Array(png), {
            headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private,max-age=3600' },
         });
      }
      case 'GET /api/texture-gen': {
         const png = generateTexture(textureQuery(q));
         return new Response(new Uint8Array(png), {
            headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private,max-age=3600' },
         });
      }
      default:
         return json({ error: 'La ruta no existe.' }, 404);
   }
}
