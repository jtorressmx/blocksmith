import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.channels.Channels;
import java.nio.channels.FileChannel;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Optional;
import java.util.zip.DeflaterOutputStream;

import net.minecraft.SharedConstants;
import net.minecraft.commands.Commands;
import net.minecraft.commands.arguments.blocks.BlockStateParser;
import net.minecraft.core.registries.Registries;
import net.minecraft.gametest.framework.GameTestServer;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.nbt.NbtOps;
import net.minecraft.server.Bootstrap;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.WorldLoader;
import net.minecraft.server.WorldStem;
import net.minecraft.server.notifications.EmptyNotificationService;
import net.minecraft.server.packs.repository.PackRepository;
import net.minecraft.server.packs.repository.ServerPacksSource;
import net.minecraft.server.permissions.LevelBasedPermissionSet;
import net.minecraft.server.players.PlayerList;
import net.minecraft.util.Util;
import net.minecraft.world.level.GameType;
import net.minecraft.world.level.LevelSettings;
import net.minecraft.world.level.WorldDataConfiguration;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.PalettedContainer;
import net.minecraft.world.level.chunk.Strategy;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.chunk.storage.RegionFileVersion;
import net.minecraft.world.level.levelgen.WorldGenSettings;
import net.minecraft.world.level.levelgen.WorldOptions;
import net.minecraft.world.level.levelgen.presets.WorldPresets;
import net.minecraft.world.level.storage.LevelDataAndDimensions;
import net.minecraft.world.level.storage.LevelStorageSource;
import net.minecraft.world.level.storage.PlayerDataStorage;
import net.minecraft.world.level.storage.PrimaryLevelData;

final class Overworld {
    /**
     * Load vanilla data packs with normal dimensions and structure placement enabled.
     * @param packs Isolated resource repository.
     * @param seed Signed world seed.
     * @return Loaded world and registries.
     */
    private static WorldStem load(PackRepository packs, long seed) {
        var config = new WorldLoader.InitConfig(
            new WorldLoader.PackConfig(packs, WorldDataConfiguration.DEFAULT, false, true),
            Commands.CommandSelection.DEDICATED, LevelBasedPermissionSet.OWNER);
        return Util.<WorldStem>blockUntilDone(executor -> WorldLoader.load(config, context -> {
            var dimensions = WorldPresets.createNormalWorldDimensions(context.datapackWorldRegistries());
            var baked = dimensions.bake(context.datapackDimensions().lookupOrThrow(Registries.LEVEL_STEM));
            var settings = new LevelSettings("Blocksmith", GameType.CREATIVE,
                LevelSettings.DifficultySettings.DEFAULT, true, context.dataConfiguration());
            var data = new PrimaryLevelData(settings, baked.specialWorldProperty(), baked.lifecycle());
            data.setInitialized(true);
            var generation = new WorldGenSettings(new WorldOptions(seed, true, false), dimensions);
            return new WorldLoader.DataLoadOutput<>(
                new LevelDataAndDimensions.WorldDataAndGenSettings(data, generation),
                baked.dimensionsRegistryAccess());
        }, WorldStem::new, Util.backgroundExecutor(), executor)).join();
    }

    /**
     * Attach a normal world to the offline test host without starting network or game ticks.
     * @param storage Temporary storage isolated from player saves.
     * @param packs Vanilla repository.
     * @param world Loaded data and registries.
     * @return Host on the calling thread.
     * @throws ReflectiveOperationException If the installed host API differs.
     */
    private static MinecraftServer open(LevelStorageSource.LevelStorageAccess storage,
            PackRepository packs, WorldStem world) throws ReflectiveOperationException {
        var constructor = GameTestServer.class.getDeclaredConstructor(Thread.class,
            LevelStorageSource.LevelStorageAccess.class, PackRepository.class, WorldStem.class,
            Optional.class, boolean.class, int.class);
        constructor.setAccessible(true);
        var server = constructor.newInstance(Thread.currentThread(), storage, packs, world,
            Optional.empty(), false, 1);
        var players = MinecraftServer.class.getDeclaredField("playerDataStorage");
        players.setAccessible(true);
        server.setPlayerList(new PlayerList(server, server.registries(),
            (PlayerDataStorage) players.get(server), new EmptyNotificationService()) {});
        var levels = MinecraftServer.class.getDeclaredMethod("createLevels");
        levels.setAccessible(true);
        levels.invoke(server);
        return server;
    }

    private final int width;
    private final ByteBuffer cells;
    private final String[] biomes;
    private final LinkedHashMap<BlockState, Integer> palette = new LinkedHashMap<>();

    /**
     * Allocate one full-height fragment.
     * @param side Width in chunks.
     * @return A blank local volume.
     */
    private Overworld(int side) {
        width = side * 16;
        biomes = new String[side * side * 24];
        cells = ByteBuffer.allocate(width * width * 384 * 2).order(ByteOrder.LITTLE_ENDIAN);
    }

    /**
     * Copy a decoded section into the shared x-fastest format.
     * @param states Vanilla states, including default properties.
     * @param cx Chunk offset east of the fragment origin.
     * @param cz Chunk offset south of the fragment origin.
     * @param s Section index above the bottom of the world.
     * @return No value. Updates the fragment and palette.
     */
    private void copy(PalettedContainer<BlockState> states, int cx, int cz, int s) {
        for (int y = 0; y < 16; y++) for (int z = 0; z < 16; z++) {
            int row = ((s * 16 + y) * width + cz * 16 + z) * width + cx * 16;
            for (int x = 0; x < 16; x++) {
                var block = states.get(x, y, z);
                if (block.is(Blocks.AIR)) continue;
                int id;
                if (block.is(Blocks.CAVE_AIR)) id = 65535;
                else if (block.is(Blocks.VOID_AIR)) id = 65534;
                else {
                    id = palette.computeIfAbsent(block, key -> palette.size() + 1);
                    if (id >= 65534) throw new IllegalStateException("Palette overflow");
                }
                cells.putShort((row + x) * 2, (short) id);
            }
        }
    }

    /**
     * Read a single Anvil record without opening a writable game session.
     * @param directory Validated Overworld region directory.
     * @param x Absolute chunk X.
     * @param z Absolute chunk Z.
     * @return Bounded chunk data for the installed release.
     * @throws IOException For missing, external, damaged or incomplete chunks.
     */
    private static CompoundTag readChunk(Path directory, int x, int z) throws IOException {
        var file = directory.resolve("r." + (x >> 5) + "." + (z >> 5) + ".mca");
        try (var channel = FileChannel.open(file, StandardOpenOption.READ, LinkOption.NOFOLLOW_LINKS);
             var input = new DataInputStream(Channels.newInputStream(channel))) {
            channel.position(((x & 31) + (z & 31) * 32) * 4L);
            int location = input.readInt();
            int sector = location >>> 8, sectors = location & 255;
            if (sector < 2 || sectors == 0) throw new IOException("Missing chunk");
            channel.position(sector * 4096L);
            int length = input.readInt();
            if (length <= 1 || length > sectors * 4096 - 4) throw new IOException("Invalid record");
            int id = input.readUnsignedByte();
            if (id < 1 || id > 4) throw new IOException("Unsupported region format");
            byte[] compressed = new byte[length - 1];
            input.readFully(compressed);
            var version = RegionFileVersion.fromId(id);
            try (var data = new DataInputStream(version.wrap(new ByteArrayInputStream(compressed)))) {
                var tag = NbtIo.read(data, NbtAccounter.create(16L * 1024 * 1024));
                if (tag.getIntOr("DataVersion", -1) != SharedConstants.getCurrentVersion().dataVersion().version())
                    throw new IOException("Incompatible chunk version");
                if (tag.getIntOr("xPos", x + 1) != x || tag.getIntOr("zPos", z + 1) != z
                        || !"minecraft:full".equals(tag.getStringOr("status", "")))
                    throw new IOException("Incomplete chunk");
                return tag;
            }
        }
    }

    /**
     * Store the full 16³ biome field used by Java 26.4 in YZX order.
     * @param cx Local chunk X.
     * @param cz Local chunk Z.
     * @param section Section index from minimum world height.
     * @param source Biome identifier at a linear section offset.
     * @return No value. The project retains a compact palette per section.
     */
    private void biomes(int cx, int cz, int section, java.util.function.IntFunction<String> source) {
        var palette = new LinkedHashMap<String, Integer>();
        byte[] ids = new byte[4096];
        for (int i = 0; i < ids.length; i++) {
            int id = palette.computeIfAbsent(source.apply(i), key -> palette.size());
            if (id > 255) throw new IllegalArgumentException("Unsupported biome count");
            ids[i] = (byte)id;
        }
        biomes[(cz * (width / 16) + cx) * 24 + section] =
            String.join(",", palette.keySet()) + "|" + (palette.size() == 1 ? "" : Base64.getEncoder().encodeToString(ids));
    }

    /**
     * Read only saved block states without loading entities, ticks or world data packs.
     * @param directory Validated Overworld region directory.
     * @param west Westernmost chunk X.
     * @param north Northernmost chunk Z.
     * @return No value. Populates the fragment only from complete chunks.
     * @throws IOException When a record cannot be read.
     */
    private void saved(Path directory, int west, int north) throws IOException {
        var settings = directory.resolve("../../../../data/minecraft/world_gen_settings.dat").normalize();
        if (Files.isRegularFile(settings, LinkOption.NOFOLLOW_LINKS)) {
            var tag = NbtIo.readCompressed(settings, NbtAccounter.create(16L * 1024 * 1024));
            var seed = tag.getCompound("data").flatMap(data -> data.getLong("seed"));
            if (seed.isPresent()) Files.writeString(Path.of("seed"), seed.get().toString());
        }
        var codec = PalettedContainer.codecRW(BlockState.CODEC,
            Strategy.createForBlockStates(Block.BLOCK_STATE_REGISTRY), Blocks.AIR.defaultBlockState());
        for (int cz = 0; cz < width / 16; cz++) for (int cx = 0; cx < width / 16; cx++) {
            var chunk = readChunk(directory, west + cx, north + cz);
            int seen = 0;
            for (var tag : chunk.getList("sections").orElseThrow()) {
                var section = tag.asCompound().orElseThrow();
                int s = section.getInt("Y").orElseThrow() + 4;
                if (s < 0 || s >= 24) continue;
                if ((seen & (1 << s)) != 0) throw new IOException("Duplicate section");
                seen |= 1 << s;
                var data = section.getCompound("block_states").orElseThrow();
                copy(codec.parse(NbtOps.INSTANCE, data).getOrThrow(), cx, cz, s);
                var biome = section.getCompound("biomes").orElseThrow();
                var names = biome.getList("palette").orElseThrow();
                var words = biome.getLongArray("data").orElse(new long[0]);
                int bits = Math.max(1, 32 - Integer.numberOfLeadingZeros(names.size() - 1));
                int per = 64 / bits;
                var palette = names.stream().map(value -> value.asString().orElseThrow()).toList();
                biomes(cx, cz, s, i -> palette.get(names.size() == 1 ? 0 :
                    (int)(words[i / per] >>> (i % per * bits)) & ((1 << bits) - 1)));
            }
            if (seen != 0xffffff) throw new IOException("Missing section");
        }
    }

    /**
     * Generate a bounded selection in an isolated vanilla world. Save a one-chunk rim
     * to prevent neighbors from decorating the editable columns on the first load.
     * @param seed Signed world seed.
     * @param west Westernmost chunk X.
     * @param north Northernmost chunk Z.
     * @return No value. Populates the fragment from generated chunks.
     * @throws Exception When the host fails to create the world.
     */
    private void generate(long seed, int west, int north) throws Exception {
        var source = LevelStorageSource.createDefault(Path.of("storage"));
        var packs = ServerPacksSource.createVanillaTrustedRepository();
        try (var storage = source.createAccess("world");
             var server = open(storage, packs, load(packs, seed))) {
            var level = server.overworld();
            if (level.getSeed() != seed || level.getMinY() != -64 || level.getHeight() != 384)
                throw new IllegalStateException("Unexpected Overworld settings");
            for (int cz = 0; cz < width / 16; cz++) for (int cx = 0; cx < width / 16; cx++) {
                var chunk = level.getChunkSource().getChunk(west + cx, north + cz, ChunkStatus.FULL, true);
                var sections = chunk.getSections();
                for (int s = 0; s < sections.length; s++) {
                    copy(sections[s].getStates(), cx, cz, s);
                    var samples = sections[s].getBiomes();
                    biomes(cx, cz, s, i -> samples.get(i & 15, i >> 8, (i >> 4) & 15)
                        .unwrapKey().orElseThrow().identifier().toString());
                }
            }
            int side = width / 16;
            for (int z = -1; z <= side; z++) for (int x = -1; x <= side; x++)
                if (x == -1 || z == -1 || x == side || z == side)
                    level.getChunkSource().getChunk(west + x, north + z, ChunkStatus.FULL, true);
        }
        var region = Path.of("storage/world/dimensions/minecraft/overworld/region");
        int side = width / 16;
        try (var writer = Files.newBufferedWriter(Path.of("border"))) {
            for (int z = -1; z <= side; z++) for (int x = -1; x <= side; x++) {
                if (x >= 0 && z >= 0 && x < side && z < side) continue;
                var tag = readChunk(region, west + x, north + z);
                var bytes = new ByteArrayOutputStream();
                try (var data = new DataOutputStream(new DeflaterOutputStream(bytes))) {
                    NbtIo.write(tag, data);
                }
                writer.write(Base64.getEncoder().encodeToString(bytes.toByteArray()));
                writer.newLine();
            }
        }
    }

    /**
     * Write full-height palette indices and canonical states into the isolated job directory.
     * @param args Seed or saved mode, west and north chunk coordinates, width in chunks and optional region path.
     * @return No value. Only the job directory receives output.
     * @throws Exception If the selected source cannot supply the entire fragment.
     */
    public static void main(String[] args) throws Exception {
        int west = Integer.parseInt(args[1]), north = Integer.parseInt(args[2]);
        var result = new Overworld(Integer.parseInt(args[3]));
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        try {
            if ("saved".equals(args[0])) result.saved(Path.of(args[4]), west, north);
            else result.generate(Long.parseLong(args[0]), west, north);
            Files.write(Path.of("palette"), result.palette.keySet().stream().map(BlockStateParser::serialize).toList());
            Files.write(Path.of("cells"), result.cells.array());
            Files.write(Path.of("biomes"), java.util.Arrays.asList(result.biomes));
        } finally {
            Util.shutdownExecutors();
        }
    }
}
