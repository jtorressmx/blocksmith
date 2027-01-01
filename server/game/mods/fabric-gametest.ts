import { execFile } from 'node:child_process';
import { globSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { fabric1_21_1 as release } from '../../../shared/mod-releases.ts';
import { UserError } from '../../core/limits.ts';
import type { ToolTier } from './fabric-tools.ts';

const run = promisify(execFile);
const gradle = '9.9.2';
const loom = '1.15.5';
const settings = `pluginManagement {
   repositories {
      maven { url = 'https://maven.fabricmc.net/' }
      gradlePluginPortal()
      mavenCentral()
   }
}
rootProject.name = 'blocksmith-check'`;
const build = `plugins { id 'fabric-loom' version '${loom}' }
version = "1.0.0"
group = "blocksmith"
repositories { mavenCentral() }
dependencies {
   minecraft "com.mojang:minecraft:${release.version}"
   mappings "net.fabricmc:yarn:${release.yarn}:v2"
   modImplementation "net.fabricmc:fabric-loader:${release.loader}"
   modImplementation "net.fabricmc.fabric-api:fabric-api:${release.fabricApi}+${release.version}"
   modImplementation files("subject.jar")
}
loom {
   runs {
      gametest {
         server()
         vmArg "-Dfabric-api.gametest"
         vmArg "-Dfabric-api.gametest.report-file=./report.xml"
         runDir "run"
      }
   }
}`;

export type Probe = { path: string } & (
   | { kind: 'block'; light: number; top: number }
   | { kind: 'item'; tier: ToolTier }
   | { kind: 'entity'; health: number; damage?: number }
   | { kind: 'ore' }
);

/** Verify one registered element with native server APIs in a temporary world.
 * @param probe Checked registry member with the expected native properties.
 * @returns Assertion statements inside one generated GameTest.
 */
function assertions(probe: Probe) {
   switch (probe.kind) {
      case 'block':
         return `
      context.assertTrue(Registries.BLOCK.containsId(id) && Registries.ITEM.containsId(id), "block or item");
      var state = Registries.BLOCK.get(id).getDefaultState();
      context.assertTrue(state.getLuminance()==${probe.light},"light");
      var shape = state.getCollisionShape(world,BlockPos.ORIGIN);
      context.assertTrue(shape.getMax(Direction.Axis.Y)==${probe.top}/16.0,"collision");`;
      case 'item':
         return `
      context.assertTrue(Registries.ITEM.containsId(id),"item");
      var stack = Registries.ITEM.get(id).getDefaultStack();
      context.assertTrue(stack.getMaxDamage()==ToolMaterials.${probe.tier.toUpperCase()}.getDurability(),"durability");`;
      case 'entity':
         return `
      context.assertTrue(Registries.ENTITY_TYPE.containsId(id),"entity");
      var mob = (LivingEntity)Registries.ENTITY_TYPE.get(id).create(world);
      context.assertTrue(mob!=null && mob.getMaxHealth()==${probe.health}f,"health");
      ${
         probe.damage === undefined
            ? ''
            : `context.assertTrue(mob instanceof HostileEntity && mob.getAttributeValue(EntityAttributes.GENERIC_ATTACK_DAMAGE)==${probe.damage}d,"attack");
      var victim = EntityType.COW.create(world);
      context.assertTrue(mob.tryAttack(victim) && victim.getHealth()<victim.getMaxHealth(),"melee");`
      }`;
      case 'ore':
         return `
      var registries = world.getRegistryManager();
      var feature = registries.get(RegistryKeys.PLACED_FEATURE).get(id);
      var plains = registries.get(RegistryKeys.BIOME).get(BiomeKeys.PLAINS);
      context.assertTrue(feature!=null && plains.getGenerationSettings().getFeatures().stream()
         .anyMatch(step -> step.stream().anyMatch(entry -> entry.value()==feature)),"plains feature");`;
   }
}

/** Generate one independently reported method per expected registration.
 * @param namespace Shared registry namespace.
 * @param probes Validated checks in project order.
 * @returns Java source with fixed imports and no authored code.
 */
function suite(namespace: string, probes: Probe[]) {
   return `package check;
import net.fabricmc.fabric.api.gametest.v1.FabricGameTest;
import net.minecraft.entity.*;
import net.minecraft.entity.attribute.EntityAttributes;
import net.minecraft.entity.mob.HostileEntity;
import net.minecraft.item.ToolMaterials;
import net.minecraft.registry.*;
import net.minecraft.test.*;
import net.minecraft.util.Identifier;
import net.minecraft.util.math.*;
import net.minecraft.world.biome.BiomeKeys;
public class TestSuite implements FabricGameTest {
   ${probes
      .map(
         (probe, i) => `
   /** Check one server registration.
    * @param context Isolated server fixture. No return value.
    */
   @GameTest(templateName = EMPTY_STRUCTURE)
   public void member${i}(TestContext context) {
      var id = Identifier.of("${namespace}:${probe.path}");
      var world = context.getWorld();
      ${assertions(probe)}
      context.complete();
   }`
      )
      .join('\n')}
}`;
}

/** Locate a single locally installed Gradle distribution. No inputs.
 * @returns Launcher JAR from GRADLE_HOME or the user wrapper cache.
 */
function launcher() {
   const root = process.env.GRADLE_USER_HOME ?? join(homedir(), '.gradle');
   const file = 'lib/gradle-launcher-' + gradle + '.jar';
   const matches = globSync(
      process.env.GRADLE_HOME
         ? file
         : 'wrapper/dists/gradle-' + gradle + '-bin/*/gradle-' + gradle + '/' + file,
      { cwd: process.env.GRADLE_HOME ?? root }
   );
   if (matches.length !== 1)
      throw new UserError(
         'GameTest requiere Gradle ' + gradle + ' en GRADLE_HOME o en la caché de Gradle Wrapper.'
      );
   return join(process.env.GRADLE_HOME ?? root, matches[0]);
}

/** Run the generated mod and trusted GameTests offline, checking every expected result.
 * @param bytes Freshly compiled JAR produced by the project exporter.
 * @param namespace Shared validated registry ID.
 * @param probes Expected registrations and server properties.
 * @param signal MCP cancellation signal.
 * @returns Successful cases, checked values and the server verification scope.
 */
export async function gameTest(
   bytes: Buffer,
   namespace: string,
   probes: Probe[],
   signal: AbortSignal
) {
   const jar = launcher();
   const cwd = await mkdtemp(join(tmpdir(), 'blocksmith-gametest-'));
   const timeout = AbortSignal.timeout(480000);
   const abort = AbortSignal.any([signal, timeout]);
   try {
      const main = join(cwd, 'src', 'main');
      await mkdir(join(main, 'java', 'check'), { recursive: true });
      await mkdir(join(main, 'resources'), { recursive: true });
      await writeFile(join(cwd, 'subject.jar'), bytes);
      await writeFile(join(cwd, 'settings.gradle'), settings);
      await writeFile(join(cwd, 'build.gradle'), build);
      await writeFile(
         join(main, 'resources', 'fabric.mod.json'),
         JSON.stringify({
            schemaVersion: 1,
            id: namespace === 'blocksmith_checks' ? 'blocksmith_tests' : 'blocksmith_checks',
            version: '1.0.0',
            entrypoints: { 'fabric-gametest': ['check.TestSuite'] },
         })
      );
      await writeFile(join(main, 'java', 'check', 'TestSuite.java'), suite(namespace, probes));
      await run(
         'java',
         [
            '-classpath',
            jar,
            'org.gradle.launcher.GradleMain',
            '--offline',
            '-Dorg.gradle.jvmargs=-Xmx1536m',
            '-Dfabric.loom.ci=true',
            '--no-daemon',
            '--max-workers=3',
            'runGametest',
         ],
         { cwd, windowsHide: true, signal: abort, maxBuffer: 8 * 1024 * 1024 }
      );
      const report = await readFile(join(cwd, 'run', 'report.xml'), 'utf8');
      const cases = new Set(
         [...report.matchAll(/<testcase\b[^>]*\bname="testsuite\.member(\d+)"[^>]*\/>/g)].map(
            (match) => Number(match[1])
         )
      );
      const missing = probes.find((_, i) => !cases.has(i));
      if (missing || /<(failure|error|skipped)\b/.test(report))
         throw new UserError(
            'GameTest sin confirmar. Revisa ' + (missing?.path ?? 'el informe de pruebas') + '.'
         );
      return { passed: probes.length, scope: 'server', gradle, loom, checks: probes };
   } catch (error) {
      if (error instanceof UserError) throw error;
      if (abort.aborted)
         throw new UserError(
            timeout.aborted ? 'GameTest superó ocho minutos.' : 'GameTest cancelado.'
         );
      const output =
         error instanceof Error && 'stdout' in error && typeof error.stdout === 'string'
            ? error.stdout
            : '';
      const failure = output.match(/testsuite\.member(\d+) failed/i);
      const probe = failure && probes[Number(failure[1])];
      if (probe)
         throw new UserError('GameTest falló al verificar ' + probe.kind + ' ' + probe.path + '.');
      throw new UserError(
         'No se completó GameTest. Comprueba Java 21 y la caché local de Loom ' +
            loom +
            ', Yarn y Fabric para ' +
            release.version +
            '.'
      );
   } finally {
      await rm(cwd, { force: true, recursive: true, maxRetries: 5, retryDelay: 250 });
   }
}
