package blocksmith.prismas;

import com.mojang.serialization.MapCodec;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import net.fabricmc.api.ModInitializer;
import net.minecraft.block.Block;
import net.minecraft.block.BlockState;
import net.minecraft.block.Blocks;
import net.minecraft.registry.Registries;
import net.minecraft.registry.Registry;
import net.minecraft.util.Identifier;
import net.minecraft.util.math.BlockPos;
import net.minecraft.world.ChunkRegion;
import net.minecraft.world.HeightLimitView;
import net.minecraft.world.Heightmap;
import net.minecraft.world.StructureWorldAccess;
import net.minecraft.world.biome.source.BiomeAccess;
import net.minecraft.world.biome.source.BiomeSource;
import net.minecraft.world.chunk.Chunk;
import net.minecraft.world.gen.GenerationStep;
import net.minecraft.world.gen.StructureAccessor;
import net.minecraft.world.gen.chunk.Blender;
import net.minecraft.world.gen.chunk.ChunkGenerator;
import net.minecraft.world.gen.chunk.VerticalBlockSample;
import net.minecraft.world.gen.noise.NoiseConfig;

/** Register the generator without changing the default Overworld or existing saves. */
public final class Prismas implements ModInitializer {
    private static final Identifier ID = Identifier.of("prismas", "islas");

    /** Register the native chunk codec once during Fabric initialization. No inputs or return value. */
    @Override
    public void onInitialize() {
        Registry.register(Registries.CHUNK_GENERATOR, ID, Islands.CODEC);
    }

    /** A sky archipelago assembled in absolute coordinates, independent of chunk order. */
    public static final class Islands extends ChunkGenerator {
        static final MapCodec<Islands> CODEC = BiomeSource.CODEC.fieldOf("biome_source")
            .xmap(Islands::new, Islands::getBiomeSource);
        private static final int DECK = 92;
        private static final int SPACING = 80;
        private static final int LOW = 44;
        private static final int HIGH = 143;
        private static final Block[][] GEMS = {
            {Blocks.PURPLE_CONCRETE, Blocks.AMETHYST_BLOCK, Blocks.MAGENTA_STAINED_GLASS},
            {Blocks.CYAN_CONCRETE, Blocks.DIAMOND_BLOCK, Blocks.LIGHT_BLUE_STAINED_GLASS},
            {Blocks.ORANGE_CONCRETE, Blocks.GOLD_BLOCK, Blocks.YELLOW_STAINED_GLASS},
            {Blocks.MAGENTA_CONCRETE, Blocks.PINK_CONCRETE, Blocks.PINK_STAINED_GLASS}
        };

        /** @param source Biome provider stored in the preset and each save. */
        Islands(BiomeSource source) {
            super(source);
        }

        /** @return The save codec for this world type. */
        @Override protected MapCodec<Islands> getCodec() { return CODEC; }
        /** @return The standard Overworld height in blocks. */
        @Override public int getWorldHeight() { return 384; }
        /** @return The lowest legal Overworld coordinate. */
        @Override public int getMinimumY() { return -64; }
        /** @return The void floor, keeping fog below the islands. */
        @Override public int getSeaLevel() { return getMinimumY(); }
        /**
         * @param world Active height limits.
         * @return Feet position on the main causeways.
         */
        @Override public int getSpawnHeight(HeightLimitView world) { return DECK + 1; }

        /**
         * Keep the four cardinal bridge crossings level, even between different seeds.
         * @param noise Per-world seeded noise configuration.
         * @param x Absolute block X.
         * @param z Absolute block Z.
         * @return All non-air states in the island's vertical band, with null for air.
         */
        private static Block[] column(NoiseConfig noise, int x, int z) {
            int i = Math.floorDiv(x + SPACING / 2, SPACING);
            int j = Math.floorDiv(z + 16 + SPACING / 2, SPACING);
            int u = x - SPACING * i, v = z + 16 - SPACING * j;
            int a = Math.abs(u), b = Math.abs(v);
            int outer = Math.max(a, b), inner = Math.min(a, b);
            Block[] blocks = new Block[HIGH - LOW + 1];
            if (outer > 33 && inner > 2) return blocks;
            var random = noise.getOrCreateRandomDeriver(ID).split(i, 0, j);
            int radius = 23 + random.nextInt(7);
            int height = 17 + random.nextInt(21);
            int tone = random.nextInt(GEMS.length);
            int angle = random.nextInt(4);
            int phase = random.nextInt(256);
            if (i == 0 && j == 0) {
                radius = 29;
                height = 34;
                tone = 0;
            }
            int edge = outer + Math.max(0, inner - outer / 2) / 2;
            int ripple = (int) Math.round(1.6 * Math.sin(phase + Math.floorDiv(u, 3) * 0.75)
                + 1.4 * Math.cos(phase + Math.floorDiv(v, 3) * 0.81));
            int inset = radius - edge + ripple;
            int top = DECK - Math.max(0, (edge - 12) / 3)
                + (edge > 13 ? Math.min(1, ripple / 2) : 0);
            if (inner <= 3 || edge <= 12) top = DECK;
            if (inset >= 0) {
                int depth = 4 + Math.min(32, inset + (inset / 5) * 2);
                int base = top - depth;
                for (int y = base; y <= top; y++) {
                    int layer = top - y;
                    Block block = layer == 0 ? (inset < 2 ? Blocks.VERDANT_FROGLIGHT : Blocks.MOSS_BLOCK)
                        : layer < 3 ? Blocks.WARPED_WART_BLOCK
                        : layer < 6 ? Blocks.PRISMARINE
                        : layer % 9 == 0 ? Blocks.OXIDIZED_COPPER
                        : layer > 18 ? Blocks.POLISHED_BLACKSTONE : Blocks.DARK_PRISMARINE;
                    blocks[y - LOW] = block;
                }
                if (inset > 4 && (u * 19 + v * 31 + phase) % 113 == 0) {
                    for (int y = base - 4; y < base; y++)
                        blocks[y - LOW] = y == base - 4 ? Blocks.SEA_LANTERN : Blocks.AMETHYST_BLOCK;
                }
            }
            if (inner <= 2 || (outer >= 7 && outer <= 9)) {
                boolean rim = inner == 2 && (outer < 7 || outer > 9);
                boolean lamp = (outer % 8 == 0 && inner == 2) || (outer == 8 && inner == 8);
                blocks[DECK - LOW] = lamp ? Blocks.SEA_LANTERN
                    : rim ? Blocks.WAXED_COPPER_BLOCK
                    : inner == 0 && outer % 4 == 0 ? Blocks.GOLD_BLOCK
                    : Blocks.SMOOTH_QUARTZ;
                if (inset < 0) {
                    blocks[DECK - LOW - 1] = Blocks.DARK_PRISMARINE;
                    if (rim) blocks[DECK - LOW + 1] = lamp ? Blocks.OCHRE_FROGLIGHT : Blocks.PRISMARINE_BRICKS;
                    if (outer % 8 == 0) blocks[DECK - LOW - 2] = Blocks.SEA_LANTERN;
                }
            }
            int dx = switch (angle) { case 0 -> u; case 1 -> v; case 2 -> -u; default -> -v; };
            int dz = switch (angle) { case 0 -> v; case 1 -> -u; case 2 -> -v; default -> u; };
            if (outer <= 6) {
                crystal(blocks, dx, dz, DECK, 5, height, tone);
                crystal(blocks, dx - 4, dz + 3, DECK, 2, height / 2, tone + 1);
                crystal(blocks, dx + 4, dz - 4, DECK, 2, height / 3, tone + 2);
            } else if (inner > 4 && inset >= 1) {
                int p = Math.abs(dx) - 12, q = Math.abs(dz) - 12;
                if ((dx > 0) == (dz > 0)) {
                    crystal(blocks, p, q, top, 2, 7 + height / 6, tone + 1);
                } else {
                    tree(blocks, p, q, top, DECK + 7 + phase % 3);
                }
            }
            return blocks;
        }

        /**
         * Grow a faceted spire with a luminous core and a tapered glass crown.
         * @param blocks Mutable vertical band.
         * @param x Local east offset.
         * @param z Local south offset.
         * @param ground Solid root elevation.
         * @param radius Half width at the base.
         * @param height Number of blocks above ground.
         * @param tone Color group, wrapping through the palette.
         */
        private static void crystal(Block[] blocks, int x, int z, int ground, int radius, int height, int tone) {
            int a = Math.abs(x), b = Math.abs(z);
            int d = Math.max(a, b) + (Math.min(a, b) + 1) / 2;
            if (d > radius) return;
            Block[] gem = GEMS[tone % GEMS.length];
            for (int n = 1; n <= height; n++) {
                int width = Math.min(radius, (height - n) / 2);
                if (d > width) break;
                int index = ground + n - LOW;
                if (blocks[index] != null) continue;
                blocks[index] = n == 1 ? Blocks.CALCITE
                    : d == 0 || n == height - 2 * radius ? Blocks.SEA_LANTERN
                    : d < width ? gem[1]
                    : width < radius || a == 0 ? gem[2]
                    : x + z < 0 ? gem[0] : gem[1];
            }
        }

        /**
         * Build a small square cloud canopy around an upright cherry trunk.
         * @param blocks Mutable vertical band.
         * @param x Local east offset.
         * @param z Local south offset.
         * @param ground Root height at this column.
         * @param crown Shared elevation across the tree.
         */
        private static void tree(Block[] blocks, int x, int z, int ground, int crown) {
            int a = Math.abs(x), b = Math.abs(z);
            if (Math.max(a, b) > 4 || a + b > 6) return;
            if (a + b == 0) {
                for (int y = ground + 1; y < crown; y++) blocks[y - LOW] = Blocks.CHERRY_LOG;
            }
            int rise = Math.max(a, b);
            blocks[crown - 1 - LOW] = rise == 2 && (a == 0 || b == 0)
                ? Blocks.PEARLESCENT_FROGLIGHT : Blocks.PINK_CONCRETE;
            for (int y = crown; y <= crown + 3 - rise; y++)
                blocks[y - LOW] = rise == 3 && (x + z) % 3 == 0
                    ? Blocks.PEARLESCENT_FROGLIGHT : Blocks.PINK_WOOL;
        }

        /**
         * Emit the same blocks used by height and column queries.
         * @param blender Terrain transition data, unused for an isolated preset.
         * @param noise Seeded world noise.
         * @param structures Structure context, unused.
         * @param chunk Destination terrain chunk.
         * @return Completed chunk after both generation heightmaps are populated.
         */
        @Override
        public CompletableFuture<Chunk> populateNoise(Blender blender, NoiseConfig noise,
                StructureAccessor structures, Chunk chunk) {
            var pos = new BlockPos.Mutable();
            var floor = chunk.getHeightmap(Heightmap.Type.OCEAN_FLOOR_WG);
            var surface = chunk.getHeightmap(Heightmap.Type.WORLD_SURFACE_WG);
            for (int dz = 0; dz < 16; dz++) {
                for (int dx = 0; dx < 16; dx++) {
                    int x = chunk.getPos().getStartX() + dx;
                    int z = chunk.getPos().getStartZ() + dz;
                    Block[] blocks = column(noise, x, z);
                    for (int k = 0; k < blocks.length; k++) {
                        if (blocks[k] == null) continue;
                        int y = LOW + k;
                        BlockState state = blocks[k].getDefaultState();
                        chunk.setBlockState(pos.set(x, y, z), state, false);
                        floor.trackUpdate(dx, y, dz, state);
                        surface.trackUpdate(dx, y, dz, state);
                    }
                }
            }
            return CompletableFuture.completedFuture(chunk);
        }

        /**
         * @param x Absolute east coordinate.
         * @param z Absolute south coordinate.
         * @param type Heightmap predicate.
         * @param world Query height limits.
         * @param noise World noise configuration.
         * @return First free Y for the requested predicate, or the bottom in a gap.
         */
        @Override
        public int getHeight(int x, int z, Heightmap.Type type, HeightLimitView world, NoiseConfig noise) {
            Block[] blocks = column(noise, x, z);
            for (int y = Math.min(HIGH, world.getTopY() - 1); y >= Math.max(LOW, world.getBottomY()); y--) {
                Block block = blocks[y - LOW];
                if (block != null && type.getBlockPredicate().test(block.getDefaultState())) return y + 1;
            }
            return world.getBottomY();
        }

        /**
         * @param x Absolute east coordinate.
         * @param z Absolute south coordinate.
         * @param world Query height limits.
         * @param noise World noise configuration.
         * @return A complete column including air below and above the floating terrain.
         */
        @Override
        public VerticalBlockSample getColumnSample(int x, int z, HeightLimitView world, NoiseConfig noise) {
            Block[] blocks = column(noise, x, z);
            BlockState[] sample = new BlockState[world.getHeight()];
            Arrays.fill(sample, Blocks.AIR.getDefaultState());
            for (int y = Math.max(LOW, world.getBottomY()); y <= Math.min(HIGH, world.getTopY() - 1); y++) {
                if (blocks[y - LOW] != null) sample[y - world.getBottomY()] = blocks[y - LOW].getDefaultState();
            }
            return new VerticalBlockSample(world.getBottomY(), sample);
        }

        /**
         * Preserve the column materials. No return value.
         * @param region Local region.
         * @param structures Structure context.
         * @param noise Seeded noise.
         * @param chunk Target chunk.
         */
        @Override public void buildSurface(ChunkRegion region, StructureAccessor structures,
                NoiseConfig noise, Chunk chunk) {}

        /**
         * Leave voids and rock intact. No return value.
         * @param region Local region.
         * @param seed World seed.
         * @param noise Seeded noise.
         * @param biomes Biome lookup.
         * @param structures Structure context.
         * @param chunk Destination chunk.
         * @param step Carving phase.
         */
        @Override public void carve(ChunkRegion region, long seed, NoiseConfig noise, BiomeAccess biomes,
                StructureAccessor structures, Chunk chunk, GenerationStep.Carver step) {}

        /**
         * Keep biome decoration off the bridges. No return value.
         * @param region Local region.
         * @param chunk Destination chunk.
         * @param structures Structure context.
         */
        @Override public void generateFeatures(StructureWorldAccess region, Chunk chunk, StructureAccessor structures) {}

        /**
         * Skip initial population on exposed islands. No return value.
         * @param region Local region.
         */
        @Override public void populateEntities(ChunkRegion region) {}

        /**
         * @param lines Debug overlay lines to append to.
         * @param noise Seeded noise.
         * @param pos Current player position.
         * @return No value. Adds the nearest island coordinates.
         */
        @Override public void getDebugHudText(List<String> lines, NoiseConfig noise, BlockPos pos) {
            lines.add("Prismas " + Math.floorDiv(pos.getX() + 40, SPACING)
                + ", " + Math.floorDiv(pos.getZ() + 56, SPACING));
        }
    }
}
