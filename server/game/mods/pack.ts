/** Encode a resource or pack descriptor without a byte order mark.
 * @param document JSON-compatible data.
 * @returns UTF-8 bytes for the archive entry.
 */
export function json(document: object): Buffer {
   return Buffer.from(JSON.stringify(document));
}

/** Build the manual testing function shared by both editions.
 * @param identifier Validated namespaced block ID.
 * @returns Commands that replace the floor and place one sample in empty space.
 */
export function testFunction(identifier: string): Buffer {
   return Buffer.from(
      'fill ~-2 ~-1 ~ ~2 ~-1 ~10 ' + identifier + '\nsetblock ~ ~ ~12 ' + identifier + ' keep\n'
   );
}
