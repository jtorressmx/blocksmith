import ovenModel from '../examples/comportamientos/horno-de-patatas.bsmodel?url&no-inline';
import islands from '../examples/prismas/islas.png';
import animation from './assets/animacion.jpg';
import tile from './assets/baldosa.png';
import library from './assets/biblioteca.jpg';
import exportPanel from './assets/exportar.jpg';
import gallery from './assets/galeria.jpg';
import graphics from './assets/graficos.jpg';
import guide from './assets/guia.jpg';
import oven from './assets/horno.jpg';
import brick from './assets/ladrillo.png';
import wood from './assets/madera.png';
import materials from './assets/materiales.jpg';
import mods from './assets/mods.jpg';
import worlds from './assets/mundos.jpg';
import level from './assets/nivel.jpg';
import stone from './assets/piedra.png';
import projects from './assets/proyectos.jpg';
import workshop from './assets/taller.jpg';
import viewer from './assets/visor.jpg';
import flight from './assets/vuelo.jpg';
import zones from './assets/zonas.jpg';
import { BlockGuide, BlockProcess } from './BlockGuide.tsx';
import { BuildDemo } from './BuildDemo.tsx';
import { release } from './release.ts';

export const chapters = [
   {
      name: 'Primeros pasos',
      topics: [
         {
            id: 'bloques',
            name: 'Configurar los bloques',
            title: '¿De dónde salen los bloques?',
            body: <BlockGuide />,
         },
         {
            id: 'biblioteca',
            name: 'Proyectos y favoritos',
            title: 'Abre tu primer plano',
            body: (
               <>
                  <p>
                     En Blocksmith puedes preparar una construcción de Minecraft en tu computadora y
                     recorrerla antes de poner el primer bloque en el juego. Para probarlo, abre{' '}
                     <b>Molino de viento</b>. Sus 1473 bloques ya están colocados y puedes
                     explorarlos sin conectar un asistente.
                  </p>
                  <p>
                     Si usas Bedrock, prueba con <b>Cabaña del bosque</b>. También puedes importar
                     un plano y marcarlo como favorito con la estrella.
                  </p>
                  <p>
                     Para probar otro tejado sin perder el original, abre el menú del molino, elige{' '}
                     <b>Duplicar</b> y cambia el nombre de la copia.
                  </p>
               </>
            ),
            image: library,
            alt: 'Biblioteca de construcciones con el molino marcado como favorito junto a la cabaña y el santuario.',
            caption: 'Busca por nombre o abre Favoritos para retomar el molino.',
         },
         {
            id: 'asistente',
            name: 'Diseño con IA',
            title: 'Describe lo que quieres construir',
            body: (
               <>
                  <p>
                     En la aplicación de escritorio, abre <b>Ajustes → Crear con IA</b>. Conecta tu
                     asistente y reinícialo. El servidor local MCP le da acceso a tus proyectos
                     locales. Primero <a href="#proyectos">selecciona el proyecto</a>. Después copia
                     el ID de la construcción, pégalo en el chat y escribe una petición como la del
                     ejemplo.
                  </p>
                  <BuildDemo />
                  <p>
                     La demostración reproduce la plantilla del molino. Para modificarla, prueba con
                     «Añade una ventana sobre la puerta sin mover las aspas. Antes de guardar,
                     comprueba que se pueda entrar».
                  </p>
                  <p>
                     El asistente puede buscar bloques de tu versión, elegir una paleta, repetir
                     patrones con distintas orientaciones y trazar tejados curvos. Pídele que revise
                     el interior de noche para detectar pasillos mal iluminados. Si algo no encaja,
                     pídele que ajuste el borrador o deshaga la última edición.
                  </p>
               </>
            ),
         },
         {
            id: 'visor',
            name: 'Visor 3D y controles',
            title: 'Recorre el molino por dentro y por fuera',
            body: (
               <>
                  <p>
                     Usa <b>Órbita</b> para girar alrededor del molino. Apunta a la pared y verás el
                     nombre del bloque y sus coordenadas. Cambia a <b>Caminar</b> para probar la
                     entrada a la altura del jugador o a <b>Vuelo libre</b> para atravesar el techo.
                  </p>
                  <p>
                     Oculta las capas superiores para revisar una habitación desde arriba. En{' '}
                     <b>Ajustes</b> puedes cambiar los controles y el idioma de los bloques. También
                     puedes ajustar el clima, los gráficos y el sonido del recorrido.
                  </p>
               </>
            ),
            image: viewer,
            alt: 'Vista en órbita del molino con aspas blancas, tejado de ladrillo y una pared seleccionada.',
            caption: 'El bloque bajo el puntero es arenisca lisa y está en X 1, Y 76, Z 3.',
         },
      ],
   },
   {
      name: 'Planos y construcción',
      topics: [
         {
            id: 'zonas',
            name: 'Zonas y puntos',
            title: 'Separa la torre de las aspas',
            body: (
               <>
                  <p>
                     En <b>Zonas y puntos</b>, crea una zona con dos esquinas opuestas y dale un
                     nombre. Aquí llamamos «Torre del molino» al cuerpo central. Puedes pedirle al
                     asistente que trabaje solo dentro de esa zona.
                  </p>
                  <p>
                     Un <b>punto</b> marca un lugar concreto, como la entrada. Úsalo para volver
                     allí durante el recorrido. Comparte las zonas y los puntos con un archivo{' '}
                     <b>.bsmap</b>. Los bloques y tu progreso en la guía se conservan por separado.
                  </p>
               </>
            ),
            image: zones,
            alt: 'Vista superior del tejado con el selector de mapa completo y la zona Torre del molino.',
            caption: 'Desde arriba se ve cuánto sobresalen las aspas del contorno de la torre.',
         },
         {
            id: 'materiales',
            name: 'Materiales',
            title: 'Calcula qué necesitas reunir',
            body: (
               <>
                  <p>
                     Abre <b>Materiales</b> y busca un bloque por nombre o por su identificador de
                     Minecraft. La lista cuenta todos los bloques del plano. Si solo te interesa el
                     siguiente paso, consulta los materiales de la capa en la guía.
                  </p>
               </>
            ),
            image: materials,
            alt: 'Lista de materiales del molino con un buscador y las cantidades de cada bloque.',
            caption:
               'Para este molino necesitas, entre otros materiales, 165 bloques de ladrillos y 64 de lana blanca.',
         },
         {
            id: 'guia',
            name: 'Guía paso por paso',
            title: 'Sigue la guía y guarda tu avance',
            body: (
               <>
                  <p>
                     Abre <b>Guía de capas</b>, elige el plano completo o una zona y comprueba la
                     ubicación. Puedes fijar la esquina inicial y la dirección en la que vas a
                     construir. Cada casilla representa un bloque. Activa <b>Capa inferior</b> para
                     alinear las paredes con la base que acabas de colocar.
                  </p>
                  <p>
                     Pulsa <b>Completar capa</b> cuando termines. La guía recuerda el avance de cada
                     zona por separado, así que puedes parar a mitad de la torre y retomar el
                     trabajo después.
                  </p>
               </>
            ),
            image: guide,
            alt: 'Cuarta capa de la torre a la altura Y 68 con tres de dieciocho capas completas.',
            caption:
               'En la cuarta capa van 28 bloques de arenisca lisa y cuatro troncos de roble oscuro, uno en cada esquina.',
         },
         {
            id: 'planos',
            name: 'Planos de Litematica',
            title: 'Lleva el plano a Minecraft Java',
            body: (
               <>
                  <p>
                     Selecciona el mapa completo o la zona que quieras reutilizar. En{' '}
                     <b>Exportar</b>, elige <b>Litematica</b> y descarga el archivo{' '}
                     <b>.litematic</b>. Puedes abrirlo con el mod Litematica en Java para ver dónde
                     colocar la construcción.
                  </p>
                  <p>
                     También puedes importar un plano de Litematica en Blocksmith. Elige una versión
                     de Java que coincida con la versión de datos del archivo. Al importar y volver
                     a exportar, los marcos normales y luminosos conservan el objeto y su rotación.
                  </p>
               </>
            ),
            image: exportPanel,
            alt: 'Menú Exportar con Litematica seleccionado y Molino de viento como nombre de archivo.',
            caption:
               'Litematica guarda la estructura. La opción Mundo prepara una partida completa.',
         },
      ],
   },
   {
      name: 'Proyectos y mundos',
      topics: [
         {
            id: 'proyectos',
            name: 'Proyectos y sesiones MCP',
            title: 'Reúne los planos y modelos de un mundo',
            body: (
               <>
                  <p>
                     En <b>Proyectos → Nuevo proyecto</b>, escribe «Valle del molino» y elige la
                     versión de Minecraft. Las construcciones y las librerías de modelos compartirán
                     ese destino. Puedes buscar por nombre, versión o ID y copiar elementos entre
                     proyectos compatibles.
                  </p>
                  <p>
                     Copia el <b>ID del proyecto</b> y pide a tu asistente que lo seleccione al
                     iniciar la conexión. Si vas a editar el molino, añade también el{' '}
                     <b>ID de la construcción</b>. Para trabajar en otro proyecto, abre una conexión
                     nueva.
                  </p>
                  <p>
                     <b>Para actualizar a MCP {release.mcp}</b>, abre <b>Ajustes → Crear con IA</b>{' '}
                     y revisa <b>Servicios configurados</b>. En cada cliente que comparta la
                     biblioteca, pulsa <b>Usar este MCP</b> si aparece la opción. El cambio se
                     aplica a todos los proyectos de ese cliente. Reinícialo y comprueba la versión
                     del servidor antes de volver a editar. En <b>Actividad de Blocksmith</b> puedes
                     revisar las sesiones activas y desconectarlas.
                  </p>
               </>
            ),
            image: projects,
            height: 760,
            alt: 'Menú Nuevo proyecto con las opciones de Java Fabric y Bedrock.',
            caption:
               'La versión elegida determina qué bloques y herramientas puede usar el asistente.',
         },
         {
            id: 'directo',
            name: 'Vista en vivo',
            title: 'Revisa los cambios antes de guardarlos',
            body: (
               <>
                  <p>
                     Mientras el asistente trabaja, pausa el <b>Vuelo libre</b> y activa{' '}
                     <b>Vista en vivo</b>. Podrás seguir la colocación de los bloques y leer los
                     mensajes de avance. Pídele que compruebe la ruta de entrada, los apoyos y el
                     espacio entre las aspas y la pared.
                  </p>
                  <p>
                     Cuando te convenza el resultado, pídele que guarde el borrador antes de cerrar
                     la sesión. La órbita, el recorrido a pie, la guía y las exportaciones utilizan
                     la última versión guardada.
                  </p>
               </>
            ),
            image: flight,
            alt: 'Vista frontal del molino en vuelo libre con coordenadas y la mira en el centro de las aspas.',
            caption: 'Desde el frente puedes comparar la longitud de las cuatro aspas.',
         },
         {
            id: 'graficos',
            name: 'Gráficos e interacciones',
            title: 'Comprueba las sombras y prueba el interior',
            body: (
               <>
                  <p>
                     Abre <b>Gráficos</b> desde la vista en órbita o el menú de pausa. Prueba los
                     perfiles Rendimiento, Equilibrado y Calidad. Si la imagen pierde fluidez, baja
                     la resolución o reduce el tamaño de las sombras solares.
                  </p>
                  <p>
                     En un recorrido puedes observar cómo fluye el agua, nadar a favor de la
                     corriente y ver cómo el humo y las hojas encuentran obstáculos. La simulación
                     del visor no modifica el plano guardado.
                  </p>
                  <p>
                     En versiones compatibles, gira el objeto de un marco, coloca un libro en un
                     hueco del librero cincelado o cambia la pose de una estatua de gólem de cobre.
                     Los planos de Java también conservan los marcos y su orientación al
                     intercambiarlos con Litematica.
                  </p>
               </>
            ),
            image: graphics,
            height: 760,
            alt: 'Panel Gráficos del molino con el perfil Equilibrado, suavizado FXAA y sombras solares.',
            caption:
               'En el perfil Equilibrado, las sombras solares tienen una resolución de 1024 píxeles y una intensidad del 35 %.',
         },
         {
            id: 'nivel',
            name: 'Cortes y nivel del mar',
            title: 'Encuentra la planta baja sin contar capas',
            body: (
               <>
                  <p>
                     Combina <b>Vista superior</b> con el panel <b>Capas</b>. En el molino, baja
                     hasta la capa 7 para revisar la entrada. Después pulsa <b>Nivel del mar</b>{' '}
                     para volver a la altura de referencia del proyecto.
                  </p>
                  <p>
                     El visor admite el corte aunque esa altura quede vacía entre dos capas
                     ocupadas. Así puedes separar un sótano del piso superior. Pulsa{' '}
                     <b>Mostrar todas las capas</b> para recuperar la vista completa.
                  </p>
               </>
            ),
            image: level,
            height: 760,
            alt: 'Corte horizontal del molino en la capa 7 con el acceso Nivel del mar a la izquierda.',
            caption:
               'La capa 7 está en Y 69. En este plano, Nivel del mar lleva a la capa 2, en Y 64.',
         },
         {
            id: 'mundos',
            name: 'Mundos y biomas',
            title: 'Elige el terreno para tu construcción',
            body: (
               <>
                  <p>
                     En <b>Nuevo mundo</b>, selecciona la edición y la versión. Puedes generar
                     terreno con una semilla, copiar una región de una partida local o crear un mapa
                     de bioma con relieve y tamaño propios. Prueba una pradera en un valle y revisa
                     el punto de aparición.
                  </p>
                  <p>
                     En <b>Abrir mundo</b> puedes explorar una partida, seleccionar las regiones que
                     necesitas y cargar más terreno después. Blocksmith trabaja con una copia del
                     terreno y conserva intacta la partida original. El asistente puede inspeccionar
                     alturas, excavar, colocar bloques y añadir entidades. También puede comprobar
                     rutas sobre el terreno.
                  </p>
                  <p>
                     Según la versión, exporta el mundo con su terreno, una base plana o el vacío.
                     Java usa <b>.zip</b> y Bedrock usa <b>.mcworld</b>. Para intercambiar solo una
                     estructura de Bedrock, importa o exporta un archivo <b>.mcstructure</b>.
                  </p>
               </>
            ),
            image: worlds,
            height: 790,
            alt: 'Configuración de un mapa de pradera con relieve de valle y una extensión máxima de 128 bloques.',
            caption:
               'La línea dorada delimita el área de juego y el punto rojo indica dónde aparecerás.',
         },
      ],
   },
   {
      name: 'Taller 3D y mods',
      topics: [
         {
            id: 'galeria',
            name: 'Galería de modelos',
            title: 'Organiza las creaciones de tu mundo',
            body: (
               <>
                  <p>
                     En <b>Modelos 3D</b> puedes reunir objetos, bloques y criaturas en librerías.
                     Busca por nombre o ID y filtra por estilo o fase del diseño para separar los
                     bocetos de los modelos terminados.
                  </p>
                  <p>
                     Para probar el taller, <a href="./#creations">descarga el pato de collar</a> y
                     abre <b>Importar modelo</b>. El archivo <b>.bsmodel</b> permite compartir el
                     proyecto y continuar la edición en otra instalación de Blocksmith.
                  </p>
                  <p>
                     También puedes pedirle al asistente que coloque un modelo publicado como figura
                     decorativa o que use un bloque cúbico del taller en el plano. Para exportar la
                     estructura o el mundo en formato nativo, selecciona una zona sin esos elementos
                     personalizados.
                  </p>
               </>
            ),
            image: gallery,
            height: 546,
            alt: 'Galería con Lanzapolen, el pato de collar, Nimbo y la mariposa monarca.',
            caption: 'Cada miniatura abre la ficha del modelo en el taller.',
         },
         {
            id: 'taller',
            name: 'Bocetos y taller 3D',
            title: 'Del boceto a una criatura en 3D',
            body: (
               <>
                  <p>
                     Antes de modelar, el asistente prepara un boceto y un icono de inventario. Con{' '}
                     <b>MCP {release.mcp}</b> puedes pedirle que compare dos posturas del pato y
                     cómo se desplazaría con cada una. Así puedes elegir la silueta antes de
                     construir las piezas.
                  </p>
                  <p>
                     {' '}
                     En el estilo <b>Minecraft</b> se usan piezas rectangulares con texturas por
                     cara, a escala de 16 píxeles por bloque. El estilo <b>Libre</b> permite pintar
                     el volumen con pequeños cubos de color.
                  </p>
                  <p>
                     Agrupa las piezas con sus ejes de giro. Prueba una variante de plumaje y un
                     estado con las alas abiertas. Pide al asistente que revise la caja de colisión,
                     compare la silueta con otros modelos y detecte animaciones sin una acción
                     asociada. Al publicar el borrador, la familia y sus recursos aparecen en tu
                     galería local.
                  </p>
               </>
            ),
            image: workshop,
            height: 760,
            alt: 'Ficha del pato de collar con su icono conceptual, variante base y función de alimentación.',
            caption: 'La ficha relaciona el aspecto del pato con acciones como picotear semillas.',
         },
         {
            id: 'texturas',
            name: 'Texturas por capas',
            title: 'Prueba materiales antes de cubrir la fachada',
            body: (
               <>
                  <p>
                     Prueba con «Crea una textura de tablones de 16 × 16 píxeles, con juntas oscuras
                     y un poco de grano. Muéstrala repetida sobre una pared y en las tres caras
                     visibles de un cubo».
                  </p>
                  <figure className="swatches">
                     {[
                        ['Tablones', wood],
                        ['Ladrillos', brick],
                        ['Piedra', stone],
                        ['Baldosas', tile],
                     ].map(([name, image]) => (
                        <div key={name}>
                           <img src={image} alt="" width="144" height="144" />
                           {name}
                        </div>
                     ))}
                     <figcaption>
                        Cuatro patrones generados con el motor de texturas de Blocksmith.
                     </figcaption>
                  </figure>
                  <p>
                     El asistente puede combinar hasta ocho capas, ajustar la transparencia y
                     conservar la semilla para repetir el resultado. Puedes generar archivos PNG de
                     8, 16, 32 o 64 píxeles por lado y aplicar materiales a las caras de un modelo
                     del taller.
                  </p>
               </>
            ),
         },
         {
            id: 'animacion',
            name: 'Animación, sonido y efectos',
            title: 'Haz coincidir el movimiento con el sonido',
            body: (
               <>
                  <p>
                     Abre <b>Animaciones</b> en el modelo de Nimbo y selecciona «Tensar los cuernos
                     y disparar». Avanza fotograma a fotograma para comparar la pose con el modelo
                     base. Los marcadores permiten sincronizar un sonido o un efecto visual con un
                     instante del movimiento.
                  </p>
                  <p>
                     Usa <b>Eventos</b> para consultar qué acción activa cada recurso. En{' '}
                     <b>Secuencia</b> puedes revisar varios movimientos seguidos y comprobar la
                     transición entre ellos.
                  </p>
               </>
            ),
            image: animation,
            height: 760,
            alt: 'Nimbo con destellos sobre los cuernos y el marcador Soltar la flecha en la línea de tiempo.',
            caption:
               'En el segundo 0,75, el marcador «Soltar la flecha» activa el sonido «Cuerda de ámbar».',
         },
         {
            id: 'mods',
            name: 'Mods y complementos',
            title: 'Decide cómo se comporta la criatura',
            body: (
               <>
                  <p>
                     En la pestaña <b>Minecraft</b> del pato, revisa su vida, velocidad y caja de
                     colisión. Puedes ajustar si flota, qué come, cómo reacciona al jugador y qué
                     objetos deja. Los bloques también admiten reglas de interacción.
                  </p>
                  <p>
                     Elige un destino compatible con las reglas del modelo. El taller genera un mod{' '}
                     <b>.jar</b> para Fabric o un complemento <b>.mcaddon</b> para Bedrock. Las
                     opciones dependen de la versión exacta del juego.
                  </p>
                  <p>
                     Si solo necesitas la geometría en reposo y la textura de una apariencia, pide
                     al asistente una exportación estática en ZIP. Ese archivo no incluye el
                     comportamiento de la criatura.
                  </p>
               </>
            ),
            image: mods,
            height: 760,
            alt: 'Opciones de exportación del pato para Fabric con controles de comportamiento, vida y velocidad.',
            caption:
               'El perfil del pato para Java 1.21.1 tiene activada la opción Mantenerse a flote.',
         },
         {
            id: 'horno',
            name: 'Pruebas de comportamiento',
            title: 'Prueba un horno que avisa cuando termina',
            body: (
               <>
                  <p>
                     Un bloque puede recordar qué contiene, esperar un tiempo y cambiar de aspecto.
                     Para probarlo,{' '}
                     <a href={ovenModel} download="horno-de-patatas.bsmodel">
                        descarga el horno de patatas
                     </a>
                     , impórtalo en <b>Modelos 3D</b> y abre{' '}
                     <b>Minecraft → Probar comportamiento</b>.
                  </p>
                  <p>
                     Elige <b>Interactuar</b>, escribe <b>minecraft:potato</b> en el campo del
                     artículo y pulsa <b>Aplicar evento</b>. Cambia el evento a{' '}
                     <b>Tick del juego</b>, escribe 100 en Repeticiones y vuelve a aplicarlo.
                  </p>
                  <p>
                     El panel muestra qué reglas se ejecutaron y qué cambió. Puedes probar un punto
                     de contacto concreto o reiniciar la simulación. El taller evalúa las reglas del
                     objeto sin reproducir toda la física del juego.
                  </p>
               </>
            ),
            image: oven,
            height: 760,
            alt: 'Horno con el indicador verde y el resultado minecraft:baked_potato en el panel de pruebas.',
            caption:
               'Tras 100 ticks, equivalentes a cinco segundos de juego, el horno guarda una patata asada y se ilumina el indicador verde.',
         },
         {
            id: 'fabric',
            name: 'Proyectos de Fabric',
            title: 'Empaqueta un mod completo y ponlo a prueba',
            body: (
               <>
                  <p>
                     Desde <b>Blocksmith 2.20.0</b>, el asistente puede reunir bloques, herramientas
                     y criaturas publicadas en un solo archivo <b>.jar</b> para <b>Fabric 1.21.1</b>
                     . Por ejemplo, puedes crear un mineral, definir a qué altura aparecen sus vetas
                     y elegir con qué herramienta extraerlo.
                  </p>
                  <p>
                     Las vetas aparecen en terreno nuevo. Para una criatura hostil compatible,
                     puedes configurar ataques cuerpo a cuerpo y una barra de vida de jefe.
                  </p>
                  <p>
                     Pide al asistente una compilación de prueba con <b>GameTest</b>. El servidor
                     temporal comprueba el mod sin instalarlo en tu partida. Revisa el aspecto de
                     los modelos por separado en el cliente de Minecraft.
                  </p>
               </>
            ),
            image: islands,
            width: 896,
            height: 768,
            alt: 'Isla flotante con una torre violeta, árboles rosados y cuatro puentes de colores.',
            caption:
               'Islas de prismas, un ejemplo del repositorio que combina un mundo y un mod para Fabric 1.21.1.',
         },
      ],
   },
   {
      name: 'Cómo funciona por dentro',
      topics: [
         {
            id: 'proceso-bloques',
            name: 'Del catálogo al plano',
            title: 'Cómo se conectan dos vallas',
            body: <BlockProcess />,
         },
      ],
   },
];
