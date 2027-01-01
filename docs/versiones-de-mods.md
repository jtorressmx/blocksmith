# Versiones de mods y complementos

[Desarrollo](desarrollo.md) · [Taller 3D](taller-3d.md) · [Informe de Fabric 1.21.1](catalogo-fabric-1.21.1.md)

## Qué admite Blocksmith

La matriz corresponde al catálogo de desarrollo y al exportador del taller. La lectura de mundos, la generación de terreno y los recursos instalados se consultan por separado mediante `list_versions`.

| Destino exacto    | Inventario de API y recursos                                            | Bloques | Entidades         | Archivo |
| ----------------- | ----------------------------------------------------------------------- | ------- | ----------------- | ------- |
| `fabric:1.21.1`   | [66 módulos](../server/game/mods/catalog/fabric-1.21.1.json)            | v1      | v1, v2, v3        | JAR     |
| `fabric:1.21.11`  | [63 módulos](../server/game/mods/catalog/fabric-1.21.11.json)           | v1      | Desarrollo manual | JAR     |
| `bedrock:1.21.80` | Sin índice de API                                                       | v1      | v1, v2, v3        | MCADDON |
| `bedrock:1.26.30` | Sin índice de API                                                       | v1      | v1, v2, v3        | MCADDON |
| `bedrock:1.26.70` | [5 paquetes estables](../server/game/mods/catalog/bedrock-1.26.70.json) | v1      | v1, v2, v3        | MCADDON |

`rulesVersion` identifica el contrato del taller. La v1 admite un bloque cúbico y, en los perfiles indicados, una entidad pasiva básica. La v2 añade comportamiento animal y botín. La v3 añade animaciones vinculadas a eventos. La revisión guardada del modelo se controla con `revision`. Cada una de estas cifras cambia de forma independiente.

Los dos catálogos Java usan JDK 21 y Fabric Loader 0.19.3. Los formatos proceden del archivo `version.json` del juego. Para formatos con dos partes, el MCP devuelve el número mayor en `dataPack` o `resourcePack` y el menor en `dataPackMinor` o `resourcePackMinor`.

| Minecraft | Fabric API        | Yarn              | Datos | Recursos | Mundo | Protocolo | Índice de recursos |
| --------- | ----------------- | ----------------- | ----- | -------- | ----- | --------- | ------------------ |
| 1.21.1    | `0.116.13+1.21.1` | `1.21.1+build.3`  | 48    | 34       | 3955  | 767       | 17                 |
| 1.21.11   | `0.141.7+1.21.11` | `1.21.11+build.6` | 94.1  | 75.0     | 4671  | 774       | 29                 |

## Elegir un destino antes de diseñar

1. Llama a `list_mod_targets` con `{"view":"releases"}`. Cada fila contiene un `id`, la edición, la versión del juego, `catalog` y las combinaciones en `exports`. El filtro `kind` restringe las exportaciones de cada fila. Sin `view` se conserva la lista plana de perfiles exportables.
2. Para una petición como «la última», aclara si se busca la publicación más reciente del juego o la más reciente compatible con la operación. Comprueba el número en las fuentes oficiales y fíjalo explícitamente. El orden de la lista carece de significado cronológico. Evita comparar versiones como texto.
3. Cuando `catalog` sea verdadero, usa el mismo `target` para `get_mod_catalog`, `search_mod_api` y `search_mod_resources`. Conserva la versión al copiar un símbolo, consultar sus sobrecargas o continuar con `nextOffset`. Los resultados de descubrimiento incluyen funciones que requieren código propio.
4. Para exportar, selecciona una combinación de `exports` y llama a `get_mod_rules`. Envía los mismos valores de `target`, `kind` y `rulesVersion` en `preview_model.mod`. Comprueba `modStatus`, revisa el modelo y ejecuta `export_model_mod` con `dryRun: true` antes de distribuirlo. El taller conserva los perfiles guardados. Si un modelo solo declara una preferencia sin perfil disponible, la persona debe elegir explícitamente otra descarga.

### Ejemplos de consulta

| Herramienta            | Argumentos                                                                           | Resultado que conviene comprobar                                                     |
| ---------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `get_mod_catalog`      | `{"target":"fabric:1.21.11"}`                                                        | Dependencias, formatos, cobertura y perfiles                                         |
| `search_mod_api`       | `{"target":"fabric:1.21.11","owner":"Entity","name":"dropItem","detail":true}`       | La firma incluye `ServerWorld`. Al repetir con 1.21.1 cambia la lista de parámetros. |
| `search_mod_resources` | `{"target":"fabric:1.21.11","registry":"entity_type","id":"minecraft:copper_golem"}` | Una entrada en 1.21.11 y ninguna en 1.21.1                                           |
| `get_mod_rules`        | `{"target":"fabric:1.21.11","kind":"block","rulesVersion":1}`                        | Esquema y requisitos del bloque                                                      |
| `get_mod_rules`        | `{"target":"bedrock:1.26.70","kind":"entity","rulesVersion":3}`                      | Reglas de animación del complemento                                                  |

El cambio de `dropItem` se puede contrastar en las referencias de [Yarn 1.21.1](https://maven.fabricmc.net/docs/yarn-1.21.1%2Bbuild.3/net/minecraft/entity/Entity.html) y [Yarn 1.21.11](https://maven.fabricmc.net/docs/yarn-1.21.11%2Bbuild.6/net/minecraft/entity/Entity.html). La consulta `get_mod_catalog` con `view: "composition"` enlaza los seis pasos del ejemplo de la vaca con las declaraciones del destino. El [ejemplo de Nimbo](../examples/nimbo/nimbo-fabric-1.21.1.zip) incluye un JAR construido para 1.21.1. Para llevarlo a otra versión hay que adaptar, recompilar y probar sus llamadas y recursos.

## Incorporar una versión de Fabric

### 1. Identificar las fuentes

- Obtén la versión de Java, URL y huellas de los JAR de cliente y servidor, bibliotecas e índice de recursos desde el documento de la versión indicado por el [manifiesto de Mojang](https://piston-meta.mojang.com/mc/game/version_manifest_v2.json). Comprueba la integridad antes de ejecutar el servidor para obtener informes.
- Consulta [Fabric Develop](https://fabricmc.net/develop/) y Fabric Meta para elegir [Loader](https://meta.fabricmc.net/v2/versions/loader/1.21.11) y [Yarn](https://meta.fabricmc.net/v2/versions/yarn/1.21.11). Sustituye el último segmento por la versión solicitada. Verifica el sufijo exacto de Minecraft en [Fabric API](https://maven.fabricmc.net/net/fabricmc/fabric-api/fabric-api/). Revisa el POM, sus módulos de desarrollo y obsoletos y la lista de JAR anidados de `fabric.mod.json`.
- Los índices actuales se construyen con clases combinadas, mapeos Tiny v2 y espacios de nombres oficial, intermediario y Yarn. Si otra publicación cambia de sistema de nombres o de formato, adapta primero [la lectura de declaraciones](../server/game/mods/catalog/declarations.ts). Una correspondencia aproximada puede enlazar una sobrecarga equivocada.

### 2. Preparar la caché y las entradas

Usa un proyecto de desarrollo [Loom](https://docs.fabricmc.net/develop/loom/) para la versión exacta, con cliente y servidor combinados. Para reproducir 1.21.11 se emplearon Loom 1.15.5, Gradle 9.9.2 y JDK 21. Resuelve las configuraciones de compilación y los JAR de fuentes de Loader y de cada módulo de Fabric API, incluidos los de GameTest. La coordenada de fuentes lleva el clasificador `sources`. La sola instalación del juego en el lanzador deja pendientes los mapeos y los JAR de desarrollo.

El [lector de entradas](../server/game/mods/catalog/sources.ts) busca bajo `GRADLE_USER_HOME/caches` o `~/.gradle/caches`. Comprueba estos componentes antes de generar.

| Ubicación                                                    | Contenido                                                                                                                                      |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `fabric-loom/<versión>/`                                     | `minecraft-server.jar` y `mappings.tiny` dentro de la carpeta de Yarn                                                                          |
| `fabric-loom/minecraftMaven/net/minecraft/`                  | `minecraft-merged` y `minecraft-merged-intermediary` de la misma combinación                                                                   |
| `modules-2/files-2.1/`                                       | Fabric API, sus fuentes y módulos externos, Loader, Mixin, bibliotecas de Mojang, ASM 9.10.1 y Gson 2.11.0                                     |
| `fabric-loom/assets/objects/` o `.minecraft/assets/objects/` | Traducción `minecraft/lang/es_mx.json` del índice indicado por Mojang, bajo los dos primeros caracteres de su SHA-1 y luego la huella completa |

Registra el destino en [mod-releases.ts](../shared/mod-releases.ts) mediante `fabric(...)` y añádelo a `fabricCatalogs`. En [pins.ts](../server/game/mods/catalog/pins.ts) fija las huellas SHA-256 del servidor, mapeos, Loader y Fabric API. Anota las bibliotecas, los módulos de desarrollo externos, el índice de recursos y la huella de la traducción. Para obtener SHA-256 en PowerShell usa `Get-FileHash -LiteralPath "ruta/al/archivo.jar" -Algorithm SHA256` sobre entradas ya verificadas.

Revisa las ampliaciones de acceso y las interfaces inyectadas. Por ejemplo, Fabric Resource Loader de 1.21.11 identifica `Resource` por el nombre de Mojang. Se confirmó `class_3298` mediante los mapeos oficiales, Tiny y `ResourceMixin` del módulo. La equivalencia se registra solo en `injectionOwners` de esa versión. Resuelve las referencias restantes antes de publicar.

### 3. Generar y contrastar

Desde la raíz, con las dependencias npm instaladas y el JDK en el PATH, ejecuta únicamente el comando del destino que quieras reconstruir.

```sh
npm run catalog:fabric -- fabric:1.21.1
npm run catalog:fabric -- fabric:1.21.11
```

Sin argumento se mantiene 1.21.1 por compatibilidad. [generate.ts](../server/game/mods/catalog/generate.ts) crea el par `fabric-<versión>.br` y `fabric-<versión>.json` en `server/game/mods/catalog/`. Incluye ambos en el mismo commit. El manifiesto contiene las huellas de entrada, formatos, módulos y conteos. El [empaquetado MCP](../server/mcp-source.ts) incorpora cada par y lo incluye en la huella del servidor. El proceso comprueba las dependencias y el SHA-256 y abre cada inventario en la primera consulta de esa versión.

Actualiza [composition.ts](../server/game/mods/catalog/composition.ts) para el nuevo paquete de recetas. Verifica todos los pasos, propietarios, descriptores JVM, callbacks y recursos. En este cambio el constructor de recetas pasó de `data/server/recipe` a `data/recipe`. Comprueba también [los informes de datos](../server/game/mods/catalog/resources.ts) y la traducción. Ejecuta dos veces la generación y compara las huellas de salida.

### 4. Activar exportaciones por tipo

Define en [mod-rules.ts](../shared/mod-rules.ts) el adaptador y los tipos implementados. Vincula su esquema en [rules.ts](../server/game/mods/rules.ts), sus métodos en [bindings.ts](../server/game/mods/catalog/bindings.ts) y su constructor en [block-mod.ts](../server/core/workshop/block-mod.ts). Conserva los perfiles que usan las familias guardadas. Si cambia el contrato de entrada, introduce otra revisión de reglas.

Para bloques, contrasta [el inicializador](../server/game/mods/fabric-runtime.ts) y [el empaquetado](../server/game/mods/fabric.ts). En 1.21.11 se asignan claves antes de construir el bloque y el objeto, se comparte la clave de traducción del bloque y se añade `assets/<namespace>/items/<path>.json`. Para entidades comprueba por separado registro, atributos, IA, renderizado, estados sincronizados, sonido, botín y animaciones. Habilita cada perfil una vez contrastado con el juego de destino.

## Consultar Bedrock 1.26.70

El catálogo funciona sin conexión. Para esta edición `get_mod_catalog` separa las declaraciones estables de las referencias a datos, formatos históricos y versiones beta. Las 10 248 declaraciones incluyen 870 métodos, 8 funciones independientes, 24 constructores públicos explícitos o implícitos y 86 propiedades de eventos. También cuentan tipos, propiedades, campos de tablas y constantes. Las 30 063 filas de recursos en 57 registros incluyen referencias cruzadas y segmentos de enumeraciones. Los nombres de recursos gráficos y de sonido no incluyen los archivos multimedia de Mojang.

| Herramienta            | Argumentos                                                                                                                      | Qué consultar                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `search_mod_api`       | `{"target":"bedrock:1.26.70","owner":"WorldAfterEvents","name":"entityDie","detail":true}`                                      | Firma del evento estable y permisos de lectura         |
| `search_mod_api`       | `{"target":"bedrock:1.26.70","owner":"EntityHealthComponent","name":"setCurrentValue","ancestors":true,"detail":true}`          | Método heredado para curar a Nimbo                     |
| `search_mod_resources` | `{"target":"bedrock:1.26.70","registry":"block","id":"minecraft:oak_leaves","detail":true}`                                     | Nombres de estados consultables en `block_state`       |
| `search_mod_resources` | `{"target":"bedrock:1.26.70","registry":"component","id":"minecraft:pushable_by_entity","detail":true}`                         | Campos observados y referencias a esquemas por formato |
| `search_mod_resources` | `{"target":"bedrock:1.26.70","registry":"script_reference","references":"@minecraft/server-gametest_1.0.0-beta","detail":true}` | Referencias de prueba separadas de la API estable      |

Usa `get_mod_catalog` con `view: "registries"` para conocer los registros y paginar con `nextOffset`. `script_module` identifica las 99 entradas publicadas, incluidos enlaces internos. `script_reference` agrupa nombres públicos por módulo, propietario y argumentos simplificados. Comprueba la versión en `references` y las firmas estables en `search_mod_api`. Los resultados de `component` combinan campos de diferentes formatos. Para comprobar un formato concreto, consulta el registro `schema` con el identificador devuelto. Los nombres de ejemplo y las claves internas pueden carecer de soporte para complementos.

### Probar a Nimbo

Abre el [mundo de supervivencia para Bedrock 1.26.71](../examples/nimbo/nimbo-bedrock-1.26.71.mcworld) para importar una partida nueva con el complemento activo. Para otro mundo, abre el [complemento para 1.26.70](../examples/nimbo/nimbo-bedrock-1.26.70.mcaddon) y activa su paquete de comportamiento junto con el de recursos. El encuentro usa el mundo de superficie, aparición de criaturas activa y dificultad distinta de Pacífico. Nimbo busca hojas naturales a cielo abierto con espacio y visibilidad. En supervivencia o aventura dispara a jugadores a un máximo de 22 bloques. Cada acierto dañino recupera hasta cuatro puntos. Al matar a un jugador celebra, desaparece y lanza una cubeta de leche especial. Una cubeta sin otros ingredientes produce el huevo de Nimbo. Beberla devuelve la cubeta vacía.

Para reconstruir el complemento ejecuta `npm run example:nimbo` después de instalar las dependencias. El [generador](../examples/nimbo/bedrock/build.ts) usa el modelo de taller y los sonidos, iconos y partículas originales del ejemplo de Fabric. El [comportamiento](../examples/nimbo/bedrock/main.ts) usa `@minecraft/server` estable. En las pruebas se usó un jugador simulado en una partida aislada con GameTest. El mundo entregado se generó por separado en Bedrock Dedicated Server 1.26.71.1 con la semilla `7016591391514367023`, sin trucos ni experimentos. El taller general conserva sus perfiles de criaturas pasivas.

## Incorporar una versión de Bedrock

1. Localiza la versión estable en [Bedrock Samples](https://github.com/Mojang/bedrock-samples/releases) y revisa sus [condiciones](https://github.com/Mojang/bedrock-samples/blob/v1.26.70.3/LICENSE.md). Para este perfil se utilizó el ZIP `bedrock-samples-v1.26.70.3-min.zip` de la [publicación v1.26.70.3](https://github.com/Mojang/bedrock-samples/releases/tag/v1.26.70.3). El generador comprueba la huella SHA-256 publicada antes de leer los datos.
2. Revisa [el versionado de Script API](https://learn.microsoft.com/en-us/minecraft/creator/documents/scripting/versioning) y las [notas de publicación](https://feedback.minecraft.net/hc/en-us/articles/50315932701837-Minecraft-Bedrock-Edition-26-70-Changelog). Fija en [mod-releases.ts](../shared/mod-releases.ts) el destino, la etiqueta de ejemplos, la huella del ZIP y las versiones de cada módulo. Añade el perfil a `bedrockCatalogs` y la versión a `bedrockReleases` con sus reglas de exportación. La versión del juego, la de cada módulo, el formato de un JSON y la revisión del taller se eligen por separado.
3. Comprueba el nombre, la versión y la licencia de cada paquete npm. En 1.26.70 se fijaron `@minecraft/server@2.12.0`, `@minecraft/server-ui@2.4.0`, `@minecraft/server-graphics@1.0.0`, `@minecraft/common@1.3.0` y `@minecraft/vanilla-data@1.26.70`. El [lector de tipos](../server/game/mods/catalog/bedrock/declarations.ts) usa las versiones instaladas desde la raíz. Si necesitas dos versiones del mismo paquete simultáneamente, separa las instalaciones de generación o configura alias por versión. Conserva los avisos de licencia y las fuentes de las versiones anteriores.
4. Con el ZIP local, ejecuta `npm run catalog:bedrock -- bedrock:1.26.70 "ruta/bedrock-samples-v1.26.70.3-min.zip"`. El [generador](../server/game/mods/catalog/bedrock/generate.ts) compara las declaraciones con los módulos nativos siguiendo `parentModule` y coteja los identificadores de bloques. Repite el proceso y comprueba que la huella del archivo comprimido coincide. Incluye el par `.br` y `.json` en la misma revisión. Mantén el ZIP fuera del repositorio.
5. Revisa [los manifiestos](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/addonsreference/packmanifest?view=minecraft-bedrock-stable), los adaptadores y los perfiles en [mod-rules.ts](../shared/mod-rules.ts). Comprueba `min_engine_version`, dependencias y orientación de texturas en [bedrock-pack.ts](../server/game/mods/bedrock-pack.ts) y [bedrock.ts](../server/game/mods/bedrock.ts). Si también se habilitan planos, revisa [los estados nativos](../server/game/resources/bedrock.ts) y [los archivos de escritorio](../desktop/agents/registry-files.ts). Prueba el paquete en la edición de destino y documenta el parche que se ejecutó.

## Comprobaciones de publicación

- Ejecuta `npm run check`, `npm run lint`, `npm run build:mcp` y, si cambia el taller, `npm run build`. Prueba con `MB_DATA_DIR=:memory:` para un único proceso. Comprueba las herramientas en una conexión nueva al [MCP de desarrollo](desarrollo.md#cambios-en-mcp-y-verificación).
- Alterna destinos en una sesión y comprueba el perfil, la paginación, los enlaces de Yarn y una firma que cambie. Rechaza perfiles inexistentes, archivos intercambiados y mezclas entre ediciones. Reabre una publicación antigua y comprueba que respeta su destino.
- Contrasta el JAR o MCADDON generado con los requisitos del perfil. Distingue la compilación, el registro en el servidor y la prueba gráfica en el cliente.

Para 1.21.11 se cotejaron 171 823 declaraciones con los archivos de clase de 63 módulos, sin firmas faltantes. De ellas, 107 917 son públicas o protegidas tras aplicar las ampliaciones de acceso. El índice contiene 15 336 clases y 15 096 recursos en 164 grupos. El servidor de Fabric en modo de generación de datos confirmó el registro de un bloque de prueba y su objeto, la luminosidad y la clave de traducción. Quedan fuera de esa comprobación el aspecto en el cliente y la ejecución de entidades propias en 1.21.11.
