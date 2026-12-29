import { memo } from 'react';

import type { Build } from '../shared/types.ts';
import { type LayerSelection, LayerSelector } from './LayerTools.tsx';
import { MaterialList } from './Materials.tsx';

/** Filter materials with the same height selection used by the viewer.
 * @param props Inventory and selection settings.
 * @param props.build Current project or zone snapshot.
 * @param props.bottom Lowest available Y coordinate.
 * @param props.top Highest available Y coordinate.
 * @param props.selected Height to inspect, omitted for the entire model.
 * @param props.change Receives the selected height or undefined to restore all materials.
 * @param props.compact Display only swatches and optional quantities.
 * @param props.quantities Display quantities alongside each material.
 * @param props.showStacks Include stack equivalents in the expanded dialog.
 * @returns The material list and a height selector when space and model height allow.
 */
export const BlockInventory = memo(function BlockInventory({
   build,
   compact,
   quantities,
   showStacks,
   ...layers
}: LayerSelection & {
   build: Build;
   compact?: boolean;
   quantities?: boolean;
   showStacks?: boolean;
}) {
   return (
      <>
         {!compact && (layers.bottom !== layers.top || layers.selected !== undefined) && (
            <LayerSelector {...layers} />
         )}
         <MaterialList
            build={build}
            bottom={layers.bottom}
            height={layers.selected}
            compact={compact}
            quantities={quantities}
            showStacks={showStacks}
         />
      </>
   );
});
