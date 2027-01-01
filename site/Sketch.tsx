import artwork from '../src/viewer/build-island.svg';

/** Illustrate the path from a blank plot to a finished cottage.
 * @param props Illustration state.
 * @param props.step Stage shown beside the corresponding instructions.
 * @returns A decorative sketch using the viewer's original isometric tiles.
 */
export function Sketch({ step }: { step: 'plot' | 'plan' | 'build' }) {
   return (
      <svg className="sketch" viewBox="0 0 304 236" aria-hidden="true">
         <use href={artwork + '#stone'} x="120" y="130" />
         <use href={artwork + '#earth'} x="152" y="146" />
         <use href={artwork + '#stone'} x="184" y="130" />
         {[0, 1, 2].map((row) =>
            [0, 1, 2].map((column) => (
               <use
                  key={column}
                  href={artwork + '#grass'}
                  x={152 + 32 * (column - row)}
                  y={82 + 16 * (column + row)}
               />
            ))
         )}
         <use href={artwork + '#glint'} x="34" y="72" />
         <use href={artwork + '#glint'} x="254" y="38" />
         <use href={artwork + '#tuft'} x="87" y="132" />
         <use href={artwork + '#flower'} x="108" y="142" color="#ff8555" />
         <use href={artwork + '#tuft'} x="204" y="137" />
         {step === 'plot' ? (
            <>
               <use href={artwork + '#plan'} x="152" y="82" />
               <use href={artwork + '#grass'} x="152" y="4" />
            </>
         ) : (
            <>
               <use href={artwork + '#oak'} transform="translate(112 116) scale(.51)" />
               {step === 'plan' ? (
                  <>
                     <use href={artwork + '#plan'} x="154" y="76" />
                     <use href={artwork + '#plan'} x="186" y="92" />
                     <use href={artwork + '#plan'} x="154" y="44" />
                     <use href={artwork + '#glint'} x="200" y="65" />
                  </>
               ) : (
                  <>
                     <path fill="#ffe1a4" d="M134 127V81l20-18 20 38v46Z" />
                     <path fill="#bb7142" d="M174 147v-46l36-18v46Z" />
                     <path fill="#683827" d="m144 132v-26l14 7v26Zm40-3v-19l16-8v19Z" />
                     <path fill="#ffdc69" d="M187 124v-12l10-5v12Z" />
                     <path fill="#9b3824" d="m125 88 26-31 28 53v11l-28-53-26 31Z" />
                     <path fill="#f67934" d="m151 57 44-22 28 53-44 22Z" />
                     <path fill="#953b26" d="M179 110v11l44-22V88Z" />
                     <path fill="#ffab56" d="m151 57 44-22 4 8-44 22Z" />
                  </>
               )}
            </>
         )}
      </svg>
   );
}
