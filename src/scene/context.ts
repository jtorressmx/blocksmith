/** Distinguish a lost WebGL context from model data and other drawing failures. */
export class ContextLostError extends Error {
   override message = 'Se interrumpió la vista 3D y no se pudo recuperar automáticamente.';
}
