# Reporte del catálogo de mods de Java Fabric 1.21.1

Consulta [Versiones de mods y complementos](versiones-de-mods.md) para elegir un destino, comparar con 1.21.11 o añadir otra versión. Este informe corresponde exclusivamente a 1.21.1.

**Blocksmith localizó las 146 526 declaraciones de miembros de los 66 módulos inventariados.** Una lectura independiente de los archivos de clase encontró cero firmas faltantes. La cobertura del 100 % se refiere a ese conjunto de declaraciones. El comportamiento de una combinación de reglas requiere pruebas propias.

El perfil `fabric:1.21.1` fija Java 21, Minecraft Java 1.21.1, Yarn `1.21.1+build.3`, Fabric API `0.116.13+1.21.1` y Fabric Loader `0.19.3`. El [manifiesto](../server/game/mods/catalog/fabric-1.21.1.json) registra versiones, conteos por módulo y huellas SHA-256. El MCP incluye el inventario comprimido y lo abre bajo demanda. Se puede consultar sin instalar Minecraft o Gradle.

## Funciones disponibles

Para localizar las funciones de extensión de Fabric, usa `search_mod_api` con `surface: "api"` y `kind: "method"`. El filtro `origin` permite separar los dos conjuntos.

| Espacio de API | Métodos públicos | Métodos protegidos | Constructores | Campos |
| -------------- | ---------------: | -----------------: | ------------: | -----: |
| Fabric API     |            1 846 |                 77 |            64 |    992 |
| Fabric Loader  |              169 |                  0 |            11 |     29 |

Fabric API incluye 167 campos de eventos y 31 métodos que devuelven un evento. Se resolvieron los parámetros de los callbacks de 195 entradas. Las otras tres son fábricas genéricas cuyo tipo de listener lo elige el desarrollador. El módulo de desarrollo GameTest se obtiene por separado de los 48 módulos anidados en el JAR principal. [Publicación de Fabric API](https://maven.fabricmc.net/net/fabricmc/fabric-api/fabric-api/0.116.13%2B1.21.1/)

## Inventario completo

Las columnas de métodos, constructores y campos incluyen declaraciones públicas y protegidas tras aplicar los cambios de acceso transitivos de Fabric. Cada sobrecarga cuenta por separado y cada declaración heredada cuenta una vez en su clase de origen. La tabla incluye implementación interna, métodos puente y miembros sintéticos. Las dos filas de API de la tabla anterior ya forman parte de estos totales.

| Origen                                   |     Clases |    Métodos | Constructores |     Campos | Miembros privados o de paquete |
| ---------------------------------------- | ---------: | ---------: | ------------: | ---------: | -----------------------------: |
| Minecraft, cliente y servidor combinados |      8 269 |     44 503 |         5 704 |     17 342 |                         40 415 |
| Fabric API y sus módulos                 |      1 457 |      3 991 |           429 |      1 275 |                          3 248 |
| Fabric Loader                            |        762 |      3 385 |           320 |        486 |                          2 622 |
| Mixin y MixinExtras                      |      1 533 |      6 530 |           903 |      1 270 |                          4 504 |
| Bibliotecas de Mojang                    |        652 |      3 308 |           335 |        146 |                          2 360 |
| ASM                                      |        144 |      1 432 |           186 |        588 |                          1 244 |
| **Total**                                | **12 817** | **63 149** |     **7 877** | **21 107** |                     **54 393** |

La lectura binaria detectó 91 862 miembros públicos o protegidos de origen. Fabric agregó acceso a otros 271 y aportó 30 relaciones de interfaz en 29 clases. El acceso efectivo también depende de la clase propietaria, el entorno y las restricciones de Java. Se excluyen los inicializadores estáticos y los descriptores de módulo.

El catálogo organiza **13 353 recursos en 133 grupos**, entre ellos 1 060 bloques, 1 333 objetos, 130 tipos de entidad, 1 023 etiquetas y 1 290 recetas. Hay 2 790 entradas con nombres en inglés y español de México. Las etiquetas expresan miembros declarados y referencias opcionales. La cobertura se limita a los archivos enumerados, sin los mods del usuario, paquetes experimentales opcionales, Bedrock, otras versiones, el JDK ni todas las dependencias externas de Java.

## Consultas en el MCP

Las consultas de este informe usan `target: "fabric:1.21.1"`. Los 22 temas se solapan y sirven para orientar la búsqueda. Omite `topic` al enumerar el inventario completo. Continúa con `nextOffset` mientras haya más filas.

| Objetivo                                   | Herramienta            | Otros argumentos                                                  |
| ------------------------------------------ | ---------------------- | ----------------------------------------------------------------- |
| Ver temas, formatos, versiones y cobertura | `get_mod_catalog`      | Ninguno                                                           |
| Enumerar módulos o grupos de datos         | `get_mod_catalog`      | `view: "modules"` o `view: "registries"`                          |
| Localizar la curación heredada de una vaca | `search_mod_api`       | `owner: "CowEntity", ancestors: true, name: "heal", detail: true` |
| Ver los datos del evento de muerte         | `search_mod_api`       | `kind: "event", name: "AFTER_DEATH"`                              |
| Consultar las hojas que sirven de apoyo    | `search_mod_resources` | `registry: "tags/block", id: "minecraft:leaves", detail: true`    |
| Buscar recetas que mencionen leche         | `search_mod_resources` | `registry: "recipe", references: "minecraft:milk_bucket"`         |
| Relacionar campos exportables con firmas   | `get_mod_catalog`      | `view: "bindings", profile: {"kind":"entity","rulesVersion":3}`   |
| Seguir el ejemplo completo                 | `get_mod_catalog`      | `view: "composition"`                                             |

Cada `symbol` identifica una declaración. Reutilízalo en `search_mod_api` para obtener tipos, descriptor JVM, nombres intermediarios, genéricos y notas de Yarn disponibles. Usa `synthetic: false` para retirar miembros generados por el compilador y `visibility: "all"` para incluir miembros restringidos. Para relacionar modelos y recursos ya publicados, usa `list_models` e `inspect_model`.

## Caso de la vaca y alcance de la exportación

La composición enlaza 39 símbolos distintos en seis pasos. El predicado de aparición requiere hojas bajo la criatura, cielo visible y volumen libre. La IA comprueba objetivo, alcance, visibilidad y recarga. La flecha conserva a su propietaria y la reacción valida la fuente directa, el atacante y la víctima.

`AFTER_DAMAGE` cubre impactos no letales. Para curar, se exige daño positivo sin bloqueo. `AFTER_DEATH` comprueba la autoría del golpe mortal, cuenta ese impacto y activa una sola vez el sonido, la entrega de leche y la retirada. La receta ilustrativa acepta cualquier cubeta de leche y produce el huevo de vaca normal. Para distinguir la leche de esa criatura se requiere una identidad o un componente propio.

Para este informe se compilaron las llamadas con `javac --release 21` contra los JAR reales. El [ejemplo de Nimbo para Fabric 1.21.1](../examples/nimbo/nimbo-fabric-1.21.1.zip) incluye un mod propio y un mundo de prueba. La comprobación de firmas deja pendientes los casos de puntería, escudos, tótems, bajas de terceros, eventos repetidos y devolución del recipiente. La selección de hojas también admite hojas colocadas por jugadores.

De los 92 133 miembros públicos o protegidos, **23 tienen enlaces directos a opciones del exportador** y 92 110 quedan como descubrimientos. El botín se genera como tabla de datos. El catálogo registra cero verificaciones en juego. `get_mod_rules` conserva la autoridad sobre la exportación. La cadena completa de la vaca requiere código propio.

## Verificación y actualización

- Se compararon propietarios, nombres y descriptores con una segunda lectura binaria. El cotejo de los índices Javadoc por clase, nombre y número de parámetros cubrió 91 484 entradas de [Yarn](https://maven.fabricmc.net/docs/yarn-1.21.1%2Bbuild.3/allpackages-index.html), 2 766 de [Fabric API](https://maven.fabricmc.net/net/fabricmc/fabric-api/fabric-api/0.116.13%2B1.21.1/) y 190 de [Fabric Loader](https://maven.fabricmc.net/net/fabricmc/fabric-loader/0.19.3/). Se descontaron los parámetros implícitos de constructores de enumeraciones y clases internas.
- Pasaron TypeScript, ESLint, Prettier y `npm run build:mcp`. El servidor fuente y el paquete autónomo devolvieron 61 herramientas con los protocolos 2025-11-25 y 2026-07-28. Se verificaron también el lanzador de producción y la instalación de desarrollo en un perfil aislado.
- Para regenerar, `npm run catalog:fabric -- fabric:1.21.1` usa JDK 21, la caché de Gradle y Loom con ambos JAR combinados, los mapeos y módulos exactos del [generador](../server/game/mods/catalog/sources.ts), los JAR de fuentes de Fabric y el recurso `es_mx` del índice 17 del cliente. El proveedor de informes del servidor genera los datos en un directorio temporal. Dos ejecuciones consecutivas produjeron el mismo archivo comprimido.
- Para consultar desde el repositorio, el cliente MCP puede ejecutar `node server/mcp.ts` desde la raíz o usar el paquete generado en `.desktop/mcp/agent/mcp.mjs`. Comprueba en `tools/list` que aparezcan las tres herramientas del catálogo.
