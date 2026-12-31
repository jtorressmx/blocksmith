/** Pin each Fabric API inventory independently from the available export adapters.
 * @param version Exact Minecraft Java release.
 * @param java Required Java feature version.
 * @param loader Fabric Loader release.
 * @param fabricApi Fabric API release without the Minecraft suffix.
 * @param yarnBuild Yarn mapping build for this game.
 * @returns Immutable release identity and dependency versions.
 */
function fabric<V extends string>(
   version: V,
   java: number,
   loader: string,
   fabricApi: string,
   yarnBuild: number
) {
   return {
      id: `fabric:${version}`,
      edition: 'java',
      version,
      java,
      loader,
      fabricApi,
      yarn: version + '+build.' + yarnBuild,
   } as const;
}

export const fabric1_21_1 = fabric('1.21.1', 21, '0.19.3', '0.116.13', 3);
export const fabric1_21_11 = fabric('1.21.11', 21, '0.19.3', '0.141.7', 6);
export const fabricCatalogs = [fabric1_21_1, fabric1_21_11];
export type FabricRelease = (typeof fabricCatalogs)[number];
export type FabricTarget = FabricRelease['id'];

export const bedrockReleases = [
   { version: '1.26.70', rules: [3, 2, 1] },
   { version: '1.26.30', rules: [3, 2, 1] },
   { version: '1.21.80', rules: [3, 2, 1] },
] satisfies { version: string; rules: (1 | 2 | 3)[] }[];
