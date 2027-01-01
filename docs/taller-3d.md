# Taller y galería 3D

[Guía de desarrollo](desarrollo.md) · [Versiones de mods y complementos](versiones-de-mods.md)

El taller guarda **familias de modelos**. Cada familia reúne un diseño base, variantes, estados y los recursos asociados. Una biblioteca de la galería agrupa modelos publicados. Usa el identificador de biblioteca para filtrar `list_models` y el identificador del modelo para inspeccionar o editar una familia.

## De la edición a la galería

1. Empieza con `preview_model`. Para editar una publicación, obtén su ID y revisión con `inspect_model` y pásalos en `replace`. Para continuar un borrador, usa el último `previewId` de la sesión. La galería muestra las revisiones publicadas.
2. Usa `design.cuboids` para el estilo Minecraft, con una categoría, texturas por cara y 16 píxeles por bloque. Usa `design.steps` para pintar vóxeles en estilo libre. Conserva el estilo de una publicación al editarla. [Esquema del taller](../server/core/workshop/model-schema.ts) · [Validación](../server/core/workshop/model-validation.ts)
3. Revisa la apariencia y los recursos modificados antes de llamar a `publish_model`. La publicación guarda la familia y sus recursos referenciados en una transacción. Si otra operación cambió la revisión, vuelve a inspeccionar antes de editar. [Herramientas del taller](../server/mcp/model-tools.ts) · [Persistencia](../server/core/workshop/models.ts)
4. La app carga la familia publicada en `ModelWorkshop`. Desde la galería se organizan las bibliotecas y los modelos. `export_model` genera un ZIP con la geometría en reposo y la textura de una apariencia para Java o Bedrock. La instalación y el comportamiento en el juego quedan fuera de ese formato. [Galería](../src/workshop/ModelGallery.tsx) · [Taller](../src/workshop/ModelWorkshop.tsx) · [Exportación](../server/core/workshop/model-export.ts)

## Qué conservar al cambiar el taller

| Área                        | Contrato                                                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Variantes, estados y piezas | Usa ID estables y conserva las relaciones entre una apariencia y su estructura. Valida la familia completa después de aplicar cambios parciales. [Familia compartida](../shared/model-family.ts) · [Piezas](../shared/model-parts.ts)                                                                                                                                                        |
| Animación, sonido y efectos | Comparte los ID de eventos y marcadores para sincronizar medios. Usa milisegundos en la edición y en la vista previa. Los recursos de Minecraft conservan su referencia a la versión local correspondiente. [Revisión de animación](../server/core/workshop/animation-review.ts) · [Sonidos](../server/core/workshop/sound-assets.ts) · [Texturas](../server/core/workshop/visual-assets.ts) |
| Galería y persistencia      | Las operaciones de agrupación modifican la pertenencia a bibliotecas. Las operaciones de publicación modifican la familia. Conserva la lectura de modelos antiguos y verifica la revisión al guardar. [Bibliotecas](../server/core/workshop/model-libraries.ts) · [Modelos](../server/core/workshop/models.ts)                                                                               |
| Vista del taller            | Reutiliza la evaluación compartida de poses, tiempos y efectos en la revisión del servidor y la escena. Libera el audio y los recursos de la vista al cerrarla. [Pose](../shared/model-pose.ts) · [Tiempo](../shared/model-time.ts) · [Escena](../src/scene/workshop/modelView.ts) · [Audio](../src/scene/workshop/workshopAudio.ts)                                                         |

## Comprobaciones por cambio

- **Edición.** Prepara una familia mínima mediante el MCP. Comprueba que aparece en la galería después de publicar, que se puede volver a abrir y que una revisión anterior se rechaza.
- **Reproducción.** Compara `review_animation`, `review_sound` o `review_effect` con la reproducción en el taller, según el recurso cambiado. Si comparten un marcador, comprueba que se disparan juntos al reproducir y que buscar ese instante muestra la pose correspondiente sin disparar sonidos.
- **Exportación.** Abre el ZIP y comprueba la geometría en reposo, la escala y la textura de la apariencia elegida.
