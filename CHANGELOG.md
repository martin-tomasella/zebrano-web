# Changelog

## 30/12/2026 — Arreglos de la auditoría de servicio
- **Acceso**: desactivar a un empleado ahora le quita el rol en la base, bloquea su cuenta y cierra sus sesiones. Solo un admin cambia rol, cuenta o estado (`20261230_seguridad_roles_activo.sql`).
- **Cotizador**: los PDF se abren sin ejecutar código incrustado (`isEvalSupported: false`). Dependencias actualizadas sin cambios de versión mayor.
- **Respaldo horario** de los datos en un bucket privado, con relectura de cada copia (`respaldo-datos`, `docs/restaurar-respaldo.md`).
- **Drive**: Compras avisa si hay facturas sin copia y permite reconectar Google; Guatambú lo muestra en la Oficina.
- `zebrano-cotizador-prueba` vuelve a 410.
- **Guardado**: si una escritura falla, aparece un aviso que queda hasta cerrarlo. Cotizar por módulos guarda lo nuevo antes de quitar lo anterior.
- **Copia fuera de Supabase**: una vez por día, datos (sin claves internas) y archivos van a la rama `respaldo` del repo privado `zebrano`.
- Si un respaldo se atrasa (horario, 2 h; externo, 26 h), Zebrano lo muestra en la Oficina.
- Borrado el esquema `respaldo_20261021` (la base pasó de 166 a 33 MB). El log de cron guarda 14 días.

## 21/12/2026 — Mejoras comerciales (orden #22)
- **Embudo con seguimiento a los 2, 5 y 10 días**: cada consulta (proyecto en Prospecto) y cotización abierta (Cotizado, o prospecto "cotizado") tiene sus seguimientos. `embudo_programar()` arma el borrador (voseo, directo) como propuesta de Cedro y el ciclo diario de `agente-zebrano` la pasa a Alfred. **No se envía nada**: aprobarla (Oficina o Alfred) la registra y avisa que hay que mandarla a mano (WhatsApp Business no está conectado). Uno por vez; pasados 30 días o si es histórico queda "Frío" sin seguimiento automático. Reemplaza al seguimiento mensual de 7 días.
- **Cotizar por módulos → Plantillas y Lista de precios**: cocina, interior y frente de placard, vestidor, vanitory, mueble de TV, biblioteca, estante, escritorio y mesa, por metro lineal o unidad, cliente final o gremio, con o sin factura, en pesos y dólares. "Guardar en Cotizado" crea el cliente y el proyecto y lo mete en el embudo. Los precios solo cambian aprobando una propuesta de Nogal (`cotiz_proponer_precios`, trigger `propuesta_precio_au`). La lista inicial (8 plantillas, mediana por metro de presupuestos reales de mayo–julio 2026) está esperando el dale; escritorio y mesa no tienen precio.
- **Inicio**: avisos de seña y cobro pendiente arriba (`avisos_cobro()`: monto, días de atraso, "sin monto" o "sin fecha" si falta el dato; también en la Oficina), tablero del embudo (`embudo_cotizaciones`: monto, antigüedad, etapa, próximo seguimiento, probabilidad editable y total ponderado en $ y USD) y Negocio del año (`negocio_resumen()`: cobrado y vendido solo con registros reales; sin registros, "sin datos").
- `kpi_negocio_mensual` suma al final la columna `registros_cobro` (0 = sin datos) para que Negocio de Alfred no muestre $0 como dato.
- Cierre (orden #23): borradores con "del vestidor" en vez de "de el", los clientes del cotizador por plantillas entran con `origen_lead = 'otro'` (el check no acepta otro valor). Datos de prueba (cliente "PRUEBA orden22", 4 proyectos, 1 pago, 2 seguimientos) borrados; copia en el esquema `backup_20261221`.

## 15/12/2026 — Arreglos de la auditoría (orden #8)
- **Seguridad**: la vista `personal_nombres` dejó de ser SECURITY DEFINER (ahora `security_invoker`, lee de `personal_nombres_lista()`, que devuelve solo nombre/puesto a empleados). De las 23 funciones SECURITY DEFINER que podía ejecutar un usuario logueado, a 8 se les sacó EXECUTE (nadie logueado las usa); las 15 restantes lo necesitan (políticas RLS o botones de la web, todas validan rol adentro y tienen `search_path` fijo). Detalle de cada una en `supabase/migrations/20261215_seguridad_definer.sql`.
- **Mercado**: no había precios nuevos desde el 21/10 porque nunca se conectó Mercado Libre (faltan los secrets `ML_CLIENT_ID`/`ML_CLIENT_SECRET` y no hay token). La carga del 21/10 fue manual desde mejorescompras.com.ar (hoy bloquea bots, igual que la web de ML). La función ahora devuelve error si no actualiza ningún precio, y el cron nuevo `mercado-verificar` (lunes 05:20 UTC) queda en `failed` con el motivo. Falta que Martín cree la app de ML y conecte la cuenta.
- **Prospector**: el 502 de Overpass era "servidor al tope" a las 11:00 UTC. El descubrimiento pasa a los lunes 04:00 UTC, con consulta más liviana (`timeout:60`, `maxsize` 64 MB) y reintento a las 06:00 UTC si falló.

## 07/12/2026 — Render sobre la foto del lugar (en curso)
- **Un render por pared sobre su foto** (cotizador v80/v80.1) y **superposición técnica sin IA** en Nuevo trabajo. Código en `main`; falta la clave `POLLINATIONS_API_KEY` y publicar `zebrano-cotizador`. Detalle y pasos: [docs/traspaso-render-sobre-foto-07-12-2026.md](docs/traspaso-render-sobre-foto-07-12-2026.md).

## 15/11/2026
- **Cliente nuevo en Nuevo trabajo** (web y app v12): campos de nombre, teléfono y email. Se guardan en la cotización desde el primer paso y el cliente se da de alta al aprobarla, igual que antes con los clientes cargados en el texto.
- **Datos de prueba de cotizaciones borrados**: las 2 consultas de prueba (una web del 14/11 y la cocina del 14/11 asignada a Alberto), con su actividad en la Oficina y su consumo de IA. Copia en el esquema `backup_20261115`. Los 18 clientes no se tocaron: salen de órdenes y presupuestos reales.
- **Catálogo estándar** (14/11): cada producto guarda su costeo con el motor de la planilla y la comparación con Mercado Libre. Ninguno se publica hasta que se apruebe su precio. Se descartaron las 9 publicaciones de Lapacho que llevaban los precios mal calculados ($3.630–$6.050).

## 14/11/2026 (noche) — Oficina rediseñada
- **Centro de mando + oficina 3D + tablero por etapas** en una sola pantalla. Se eligió la dirección B del lienzo de diseño, más el tablero de la C.
  - Arriba, 5 indicadores compactos. "Aprendidos" suma la base de conocimiento y los aprendizajes.
  - Al medio, la oficina 3D. A su derecha, "Necesita tu decisión": bandejas con pendientes y agentes trabados, ordenados por cantidad, más "En vivo" con la actividad.
  - Abajo, "Del contacto al taller", con 6 etapas: Buscar, Atender, Cotizar, Cerrar, Producir y Difundir. Cada etapa muestra su agente, lo que tiene por aprobar, el motivo si está trabado y lo que hizo en la semana.
- **Oficina 3D nueva** (`Oficina3D.jsx`).
  - Planta tipo maqueta, compacta y ancha. La cámara la encuadra según el ancho de la pantalla.
  - Cada área tiene su alfombra con el nombre pintado en el piso, y cada agente su escritorio con notebook: la tapa tiene el color del estado.
  - Agentes más grandes, con cara. Los carteles muestran el nombre y el globo con lo pendiente.
  - Animaciones: tipea si está trabajando, levanta la mano si espera, sacude la cabeza con un aro rojo si está trabado. El que hace un pase camina por el pasillo.
  - La rueda del mouse desplaza la página; el zoom se hace desde "Plano general / área" o "Seguir a…".
- **Celular:** no se muestra ni se descarga la oficina 3D (three.js). Se ve el centro de mando, el equipo en tarjetas y el tablero con desplazamiento horizontal.
- Sin cambios de backend ni de permisos.
- **Estética corporativa de la oficina 3D** (pedido de Martín: algo más actual que los muñecos).
  - Agentes con proporciones reales y ropa de oficina: saco y pantalón en tonos medios, credencial del color del agente y peinados variados. Están articulados (hombro y codo, cadera y rodilla): se sientan de verdad, tipean, levantan la mano si esperan tu OK, cruzan los brazos si están trabados y caminan con rodillas.
  - Se sientan de espaldas a la cámara, frente a su monitor encendido, para que el escritorio no los tape. Bajo la pantalla, una luz con el color del estado.
  - Oficina: piso de roble claro, zonas con alfombra gris y una línea verde Zebrano, escritorios blancos con patas negras, sillas ejecutivas negras, plantas en maceta grafito, ventanal con marcos finos y un living con sofá gris oscuro y mesa ratona blanca.
  - Los carteles tienen tamaño fijo en pantalla: ya no se agigantan al acercar la cámara.
- **Paleta en la línea de Theron** (pedido: azul, marrón, negro y magenta).
  - Fondo azul casi negro (`#030A14`) y ventanal nocturno.
  - Piso y escritorios de nogal, alfombras azul profundo con líneas de luz azul eléctrico (`#00A3FF`).
  - Sillas y patas negras, credenciales magenta, living con sofá magenta y línea magenta.
  - Sacos en azul, gris, marrón y negro. TV con la gráfica de Theron.

## 14/11/2026
- **Oficina de agentes** (`/oficina`, en el menú arriba de todo).
  - Oficina 3D al estilo del video de MobileFirst, con 8 agentes: Zebrano (jefe), Roble (contactos), Cedro (seguimiento y cierre), Algarrobo (prospector), Nogal (cotizador), Lapacho (redes), Quebracho (mercado) y Guatambú (compras y taller). Cada uno tiene su escritorio en un área y un estado: trabajando, esperando aprobación (el número junto al nombre), trabado (con el motivo) o sin tareas (los que no trabajan hace más de un día se van al sillón).
  - Pases: cuando uno le pasa trabajo a otro, camina hasta su escritorio con un cartel (por ejemplo, "Nogal → Cedro: Cotizó mueble TV: $2.187.000").
  - TV con el tablero: consultas, cotizaciones, aprobadas, por aprobar y aprendizajes. Cámaras: "Plano general", por área y "Seguir a…". En el celular, vista en lista.
  - Al tocar un agente se abre su panel con estado, bloqueo, bandeja (Aprobar, Aprobar con corrección, Descartar) e historial.
- **Actividad real, sin tocar cada función.** Triggers sobre las tablas que ya usan los agentes (cotizaciones, prospectos, prospección, mercado, facturas, OT, propuestas y el ciclo del agente) escriben en `agentes_actividad`. Tablas nuevas: `agentes` y `agentes_actividad`; función `oficina_estado()`.
- **Doble aprobación.** `agente-zebrano` v7 suma `POST /oficina/resolver` (JWT de admin, gestión o ventas). Aprobar en la Oficina ejecuta lo mismo que `/alfred/ejecutar` y le manda un informe a Alfred. Si después llega la aprobación de Alfred, responde "Ya estaba aprobada en la Oficina" y no repite el envío.
- **Base de conocimiento y aprendizaje (cotizador v78).**
  - Cada cotización aprobada se guarda sola en `conocimiento_cotizaciones`: módulos, lo confirmado, terminación, render, placas, piezas, herrajes, horas, costo y precio.
  - La primera confirmación de la tarjeta compara lo que leyó el agente con lo que confirmó el taller. Cada diferencia se guarda en `cotizador_aprendizajes` (por ejemplo, "material: leyó rovere, corrigieron a blanco").
  - El lector de planos recibe esas correcciones y los trabajos aprobados recientes como "experiencia del taller" en cada lectura.
- Verificado: aprobación desde la Oficina (realtime, informe a Alfred, sin doble ejecución), aprendizajes y conocimiento con una sesión de prueba (después borrada). Con la clave pública, `oficina_estado`, `agentes`, `agentes_actividad`, `cotizador_aprendizajes`, el cotizador y `/oficina/resolver` responden 401.

## 11/11/2026
- **Cotizador v77: precio con el método de la planilla del taller.**
  - El agente no llegaba al presupuesto cerrado porque calculaba el precio distinto: costo × 1,81 parejo. La planilla (hoja "Lista de precios") hace: mueble / 0,55 + laqueado / 0,80, dividido por los gastos (0,975 × 0,97 × 0,95 × 0,95), y el presupuesto en efectivo sale de la columna "+ ½ IVA" (× 1,15). Con el 6065: (720.000 / 0,55 + 270.000 / 0,80) / 0,8536 × 1,15 = $2.223.100, presentado como $2.250.000.
  - El cotizador ahora usa ese mismo método. Parámetros en `cotiz_parametros`: `h_mueble` 0,55, `h_terminacion` 0,80, `recargo_efectivo_pct` 15, `jornal_pintor` 60.000. El pintor se paga por jornal (3 días = $180.000), no a $16.200 la hora.
  - Tarjeta de confirmación: suma "laterales a la vista del mueble" (0, 1 o 2), que van en los extremos del corrido. Con regrueso se duplican: es la cuarta placa del 6065.
  - Prueba de punta a punta con el plano PL2 por el chat (leer → no cotiza sin confirmar → confirmar laqueado, regrueso, zócalo 10 cm, blanco, 2 laterales, 1 estante → cotizar): 4 placas, 2 rollos, 35 h, **$2.187.000** contra $2.250.000 del presupuesto cerrado (−2,8%), con la pintura todavía en $0. En melamina: $1.884.000.
- **Cotizador v76: confirmar antes de cotizar.**
  - Cotizador AI: con un diseño cargado aparece la tarjeta "Confirmá antes de cotizar", con terminación (obligatoria), color o placa, regrueso de 36 mm, zócalo y estantes por cuerpo. Viene con lo que leyó el agente. Sin confirmar, el agente no cotiza (canal interno). Al confirmar, si ya hay render, cotiza directo. Lo confirmado se respeta aunque el modelo traiga otra cosa. Con "Cambiar" se edita. Leer un plano nuevo vuelve a pedir confirmación.
  - Nuevo trabajo: no se cotiza con la terminación "sin definir". Nueva columna "Regrueso 36" en la tabla.
  - La sesión abierta queda en la URL (`?sesion=`): al actualizar el navegador vuelve a abrirse, en el Cotizador AI y en Nuevo trabajo.
  - Tiempos del taller: si el lector devuelve un tipo genérico ("otro"), se buscan por la familia de los módulos (ej. "bajo").
  - Prueba con el plano PL2 por el chat: el agente no cotizó hasta confirmar. Con laqueado, regrueso, zócalo 10 cm y blanco: $2.005.000 sin factura, 35 h (5 días).
- **Cotizador v75: lectura de planos como arma el taller.**
  - Error de v67: la regla del lector decía "4,00 m dividido en 8 = 8 módulos de 0,50 m" y partía todo en cascos de hasta 1 m. Ahora las divisiones del frente son puertas, y el taller arma cuerpos de hasta 2 m (mueble de 4 m = 2 cuerpos de 2 m con 4 puertas). Si igual vuelve una caja por puerta, el código las agrupa en cuerpos de hasta 2 m.
  - "Estantes" son los de largo completo del cuerpo (antes podía leer 8 por cuerpo).
  - El plano dice el material, no la terminación que se vende: si el usuario no dijo melamina o laqueado, queda "sin definir" y el agente pregunta. Toda cotización sin laqueado muestra también el precio con laqueado (+3 días del pintor), en el texto y en el resumen.
  - El agente pregunta siempre si la tapa y los laterales a la vista van regruesados, si el usuario no lo dijo.
  - Mismo plano PL2, dos lecturas: las dos dan 2 cuerpos de 2 m con 4 puertas. Siguen variando lo que el plano no define (estantes, regrueso, zócalo, color): son las preguntas de "Para confirmar".
- **Cotizador v74: tiempos y laqueado como los da el taller.**
  - Mueble TV / bajo (`tiempos_taller`): corte medio día (3,5 h) con 1 persona y armado 1 día y medio (10,5 h) con 2 personas, con el canteado incluido. Sin laqueado: 2 días. Ya no se fuerzan 2 personas en el corte.
  - Laqueado o lustrado: 3 días (21 h) del pintor, 1 persona, fijo; no depende de la superficie. Con laqueado: 5 días entre 3 personas (45,5 h-persona).
  - m² a laquear: solo las caras a la vista (frente de un lado, laterales a la vista, tapa una vez aunque sea regruesada, zócalo). Solo se usa para la cantidad de pintura, que sigue sin precio.
  - Placa blanco mate: $65.000 ($55.000 de costo + $10.000).
  - 6065 con laqueado: $2.005.000 sin factura, utilidad 40,5%, 35 h de taller.
  - Mueble TV / bajo: la IA agregaba "instalación 4 h con 2 personas" por su cuenta (18 h en lugar de 14). Ahora `tiempos_taller` la deja en 0 h para ese tipo y no se suma, salvo que el usuario dé las horas.
- **Cotizador v73: ajustes contra el presupuesto 6065 (Agustina, mueble zapatero/TV).**
  - Placa blanco mate a $75.000 y preencolado blanco a $12.000 el rollo, como la planilla. En el cotizador, el precio de lista cargado a mano gana si su fecha es igual o posterior a la última factura.
  - Regrueso: la placa es siempre de 18 mm; la pieza regruesada a 36 mm se duplica (tapa y laterales a la vista). Con regrueso, la tapa se suma a los m² a laquear. Antes era una tira de 6 cm "regrueso de mesada".
  - Laqueado desglosado por insumo: pintura de fondo (base), catalizador, diluyente y pintura de acabado (semimate, brillante u opaca, mismo precio), más lija.
  - Resumen de la orden: precio sin factura, menos impuesto bancario (1,2%) y flete (3%), utilidad en $ y en %, y precio con factura (+24%). Los porcentajes están en `cotiz_parametros` (`debcred_pct`, `flete_pct`, `factura_pct`). Se ve en el panel del Cotizador AI, en Nuevo trabajo y en Órdenes.
  - Con el 6065 (2 módulos de 2 m, zócalo, regrueso, laqueado): 4 placas y 2 rollos, como la planilla; precio sin factura $2.092.000, utilidad 40,5%. Falta el precio de la pintura.
- **Cotizador v72: tiempos reales del taller.**
  - Las horas de corte, canteado y armado salen de la tabla `tiempos_taller` (horas por metro lineal, personas y mínimo por tipo de mueble), no de la estimación de la IA. Referencia de Martín para un mueble TV de 4 m: corte 4 h con 2 personas, canteado 3 h con 1 y armado 7 h (1 día) con 1. Sin laqueado queda en 2 días (14 h de taller).
  - Laqueado o lustrado: se suma la etapa de terminación sola, 21 h (3 días) por cada ~5 m², con 1 persona.
  - Si el usuario da las horas a mano, se respetan.
- **Cotizador v71: revisión completa del Cotizador AI (chat).**
  - Planos y fotos se leen con el lector estructurado de Nuevo trabajo, con `gpt-5.5` (`COTIZADOR_OPENAI_VISION_MODEL`). Antes el chat los leía con Gemini Flash y texto libre: con el plano PL2 daba 1,60 m o 0,97 m; ahora da mueble TV, 8 × 500 × 600 × 450.
  - El diseño del chat es estructurado (puertas, cajones, estantes, zócalo, laterales): 3D, plano, render y cotización salen del mismo diseño. Las correcciones por chat ("son 4 cuerpos de 1 m con 2 puertas") actualizan el diseño y el 3D, y se cotiza exactamente lo que se ve.
  - Panel con pestaña **3D**, que se puede girar, más "Editar módulos", que abre la tabla de Nuevo trabajo con esa sesión. Al aprobar el diseño, el render parte de la vista 3D (`gpt-image-2`, edición). Los cambios al render editan el render anterior.
  - **Resumen de la orden** al cotizar (texto, panel, Nuevo trabajo y Órdenes): costo de materiales (placas, herrajes y terminación), costo de MO, utilidad (precio sin IVA menos costo directo), precio de venta y tiempo aproximado en horas de taller y horas-persona.
- **Cotizador v70: render de presentación.**
  - Desde el 02/11 todos los renders salían de Pollinations, el respaldo gratuito, de baja calidad: `gpt-image-1` ya no existe para la cuenta, `dall-e-3` cambió su API y Gemini Image no tiene cupo gratis. Ahora usa `gpt-image-2` (con `gpt-image-1.5` y `gpt-image-1-mini` de respaldo, configurables en `COTIZADOR_IMG_MODELS`).
  - El render es una foto de catálogo en un ambiente acorde (luz natural, perspectiva 3/4, decoración que no tapa el mueble), y ya no un frente plano sobre fondo blanco.
  - En Nuevo trabajo, el paso 2 muestra el modelo 3D. El render parte de esa vista (edición de imagen), así respeta módulos, puertas y proporciones.
- **Órdenes → 3D y armado.**
  - Modelo 3D paramétrico de cada OT (three.js, se carga solo al abrir la pestaña): casco, fondo, estantes, puertas y cajones con las medidas del diseño y las reglas del despiece. Se gira con el mouse o el dedo, en vista armado o despiezado.
  - Pasos de armado por módulo.
  - "Instructivo de armado" imprimible: 3D armado y despiezado, pasos, planos de corte (optimizador) y despiece con columna de control.
  - Las OT cargadas a mano se ven como cajas con sus medidas.
- **Cotizador v69.** Antes de leer un plano o una foto, la IA dice cuántos grados hay que girarla y el cotizador la endereza (giro exacto de 90°, `enderezar.ts`). Así lee derechos los planos girados, en el chat y en Nuevo trabajo, sin tocar ↻; la imagen queda guardada derecha. Mueble TV de más de 800 mm de alto: avisa. Los PDF se convierten a 2200 px (antes 1600) para que se lean las cotas.
- Cotizador AI: el chat queda más angosto y al lado se ve la vista previa (render, plano técnico y plano subido, con el precio en ARS y USD). "Ampliar" abre un visor a pantalla completa con zoom (ajustar, 100%, 200% o 300%) para diseños de muchos módulos. En pantallas de menos de 1100 px el panel se oculta y aparece el botón "Ver diseño".
- **Cotizador v68.** El laqueado y el lustrado se cotizan como material, no como precio por m² aplicado.
  - Cada terminación tiene una receta (`terminacion_receta`) con el consumo por m² de cada insumo: sellador, laca o barniz, catalizador o acelerante, diluyente, tinte y lija. El costo es consumo × m² × precio vigente del insumo (factura o lista).
  - Los insumos van a las necesidades de la OT, redondeados a litros o pliegos enteros. Las horas de lijado y pintura van en la etapa "terminación" de la mano de obra, y el cotizador avisa si falta.
  - Se dejó de usar `config_pintura`.
- Insumos: el precio de lista se carga en la tabla (para lo que todavía no tiene factura). Con el filtro "pintura" aparecen las recetas de terminación con el consumo editable (solo admin) y el costo por m².
- Cotizador AI: botón ↻ para girar planos antes de enviarlos.
- Se borraron los datos de prueba: OT-2026-005, 006 y 007 con sus proyectos, obras, necesidades y etapas; clientes "Cliente cotizador OT-2026-005", "Fornes Prueba E2E" y "Cliente Prueba v65"; y las sesiones de prueba del cotizador.
- **Cotizador v67.**
  - Lectura de planos: los planos de arquitectura suelen venir girados, así que el agente se orienta por el rótulo y las vistas (planta, frente, corte) y respeta el tipo de mueble del título. También cuenta las divisiones del frente y no duplica el mueble cuando el plano trae dos vistas frente (exterior con puertas e interior con estantes). Las opciones "como adicional" no entran en la base.
  - Controles en código: si lee más de 2,8 m de alto, o más de 1 m en un mueble bajo o de TV, avisa que el plano puede estar girado. Un mueble corrido leído como un solo módulo se parte en módulos de hasta 1 m.
  - Las imágenes de planos se leen primero con Claude u OpenAI (el que tenga clave); Gemini queda de respaldo.
  - Terminación: pregunta siempre si lleva laqueado o lustrado. Se cotiza por m² con `config_pintura` (sintético, al agua o lustrado poliuretano). Por defecto toma los frentes de ambas caras más los laterales a la vista, o los m² que se carguen a mano. Sale en el costo, en el texto y en el título del presupuesto.
- Nuevo trabajo: selector de terminación y m² en el paso 2, y botón ↻ para girar los planos antes de leerlos.

## 10/11/2026
- **ERP v2, fases 2 a 7.**
  - Órdenes: cada OT tiene "Corte de placas" (optimizador en guillotina, sierra de 4 mm, sin girar las melaminas con veta, dibujo por placa, aprovechamiento y retazos) con hoja de corte imprimible, y "Materiales y compras".
  - Compras y stock: al crearse una OT se calculan sus necesidades (placas, cantos, herrajes) desde la cotización (`ot_necesidades`). Por renglón se decide comprar o usar stock; "Usar" descuenta el stock. El stock (`stock_movimientos`, vista `stock_actual`) suma las facturas con insumo identificado desde hoy, resta lo que usan las OT y se corrige con el conteo físico. Pestañas nuevas en Compras: Necesidades de OT y Stock.
  - Horas de trabajo: planificación de la cola con horas-persona por etapa (`ot_etapas`). Al cambiar las personas se recalcula la duración y la fecha de fin de esa OT y de las siguientes (jornada de 7 h, lunes a viernes, una OT por vez), y se guarda en la OT. Muestra las horas reales cargadas por etapa.
  - Clientes: ficha con obras y sus trabajos, cotizaciones (versión, precio, cierre, descuento, USD del día) y vendido, cobrado y saldo. Botón "Nuevo trabajo" desde el cliente, la obra, el prospecto y el proyecto.
  - Prospección: bandeja de mails para aprobar, editar o descartar, y "Respondió → Prospecto". Sin casilla conectada no se envía nada.
  - Mercado: "Dónde conviene competir", con el margen real mediano por categoría.
- Cotizador v66: `guardar_diseno` no modifica una cotización aprobada ni guarda una tabla vacía.
- **Cotizador v65 (núcleo del ERP v2).** Flujo por pasos para el "Nuevo trabajo": `leer` (plano, foto, bosquejo o medidas → módulos, mano de obra y estilo), `guardar_diseno` (tabla de módulos editada → plano SVG), `render` (con "pedir cambio"), `cotizar` y `aprobar_cotizacion`. Solo empleados (la clave pública recibe 401). El precio sale también en USD con el oficial BCRA del día (`cotizacion_resumen.tc_usd` y `precio_usd`, y una línea en el presupuesto de `zebrano-documentos` v4). Al aprobar, el trabajo queda dentro de una obra (nueva o la elegida), la OT entra en cola sin fecha y el prospecto pasa a ganado. Incluye v64.
- **Obras.** Tabla `obras`: una obra (lugar) agrupa varios trabajos (`proyectos.obra_id`). Los 23 proyectos existentes quedaron con una obra cada uno.
- Publicación del cotizador: la función en Supabase importa el código de este repo en un commit fijo, así lo deployado es exactamente lo versionado.
- Mercado: el relevamiento corre los lunes a las 2 am.
- Diseño Glass v6: foto de fondo (cocina a medida, Unsplash), paneles de vidrio esmerilado, menú lateral y barra superior flotantes, contenido en un panel de vidrio, tarjetas que se elevan al pasar el mouse y el primer indicador del Inicio destacado. También en el login y en el tema oscuro.

## 04/11/2026
- Usuarios: el administrador puede cambiar la contraseña de cualquier usuario (botón "Cambiar clave"; mínimo 8 caracteres). Lo hace `crear-usuario-admin` v4 con la acción `cambiar_password`, que valida que quien llama sea admin activo.
- **Tickets desde la app.** Caja chica muestra la OT y la foto del ticket (`caja_chica.comprobante_path`, bucket privado `facturas`). `zebrano-facturas` v9 exige empleado activo (antes alcanzaba con tener sesión).
- **Cola de fabricación.** Una OT aprobada queda en cola (`pendiente`) sin fecha de inicio; en Producción se ordena con ▲▼ (`prioridad`) y se le da el OK "Iniciar fabricación": recién ahí corre el tiempo (`iniciada_at`) y el proyecto pasa a En fabricación. Las tarjetas muestran días y horas transcurridos frente a las horas estimadas, y el avance se carga desde el detalle. Funciones `ot_iniciar`, `ot_reordenar`, `ot_avance` y `ot_entregar`, solo admin y gestión. "Iniciar fabricación" en Proyectos usa el mismo camino. Trigger `ot_en_cola_sin_fecha`: el cotizador ya no deja la fecha de aprobación como inicio. El rol gestión ahora ve las OT.
- Seguridad: el registro de usuarios de Supabase estaba abierto y 51 políticas (más 4 de storage) solo pedían "usuario con sesión": cualquiera podía crearse una cuenta con la clave pública y leer clientes, proyectos, facturas, costos y márgenes. Ahora exigen empleado activo (`es_empleado()`). Lo mismo para las funciones del prospector y del relevamiento de mercado y la vista `personal_nombres`. Desactivadas `supabase-secrets-setter` y `vercel-env-updater` (pasarelas abiertas sin uso).
- Cotizador v63: hora hombre de cotización $16.200 (`cotiz_parametros.hora_hombre_cotizacion`), calibrada para que la Cocina A de FORNES (6039) dé el precio de la planilla vieja ($1.988.000). El fibro de fondos no lleva el 80% de aprovechamiento.
- Cotizador v62: herrajes con los precios de la planilla del taller (octubre); suma cantos (rollos de preencolado por metro de canto), tiradores (uno por puerta y cajón) y varios (placas + 1) como el cómputo; bisagra cierre suave y pata de cocina por defecto. Validado contra la Cocina A de 6039: placas, preencolado, bisagras, correderas, patas y tiradores iguales al cómputo real.
- Cotizador v60: el nombre y contacto del cliente se guardan en cualquier etapa y un paso sin datos ya no los borra (la OT salía como "Cliente cotizador OT-…"). Las tipologías de placard/vestidor solo se usan en placares, vestidores y dormitorios (no en cocinas ni baños). No vuelve a preguntar frentes, zócalo/patas, terminaciones o regrueso si el usuario ya lo dijo. El plano de una cocina se dibuja en dos filas: alacenas arriba y bajos abajo.
- Cotizador (web): botones "Presupuesto (PDF)" y "Hoja de taller (PDF)" con link firmado, links del chat clickeables y "Ver plano técnico" abre el SVG.

## 03/11/2026
- Cotizador v59: el flujo se respeta en código: si el agente quiere cotizar sin plano aprobado, primero muestra el plano con los módulos leídos; aprobado el plano se genera el render y recién después el presupuesto (se puede saltear diciendo "sin render"). Presupuesto numerado desde v1. `zebrano-documentos` v2: presupuesto y hoja de taller en PDF (Storage mostraba el HTML como texto).
- Cotizador v58: aprovechamiento de placa 80% (`cotiz_parametros.aprovechamiento_placa`) y placas de melamina 18 mm en 2750x1830. Despiece: laterales de terminación (por lateral a la vista) y regrueso de mesada opcional; el agente los sugiere.
- Flujo completo: cada cotización genera un presupuesto versionado (v1, v2…) con el formato y condiciones de las ofertas de Zebrano; al aprobar se crea la OT, queda pendiente en Producción y se genera la hoja de taller (módulos, herrajes, tiempos por etapa y despiece). Nueva función `zebrano-documentos` (HTML imprimible en el bucket privado `documentos`, link firmado 7 días; solo service role o empleado).
- Cotizador v57: despiece por reglas del taller (`despiece.ts`). El agente describe los módulos (familia, ancho, alto, profundidad de casco, puertas, cajones, estantes, frentes, zócalo/patas) y el sistema calcula piezas, bisagras y correderas: base y techo sobre/bajo laterales, travesaños en bajos, fondo fibro 3 mm clavado, luz 3 mm, frentes superpuestos (o embutidos si se indica), bisagras 2/3/4 según alto de puerta, cajones en 18 mm con fondo fibro y lateral según el frente. Si no se dijo, pregunta frentes superpuestos/embutidos y zócalo/patas.
- Tabla `tipologias_taller`: las 57 tipologías de la planilla de cómputo (Int A–L, Vest, PC, frentes, módulos, escritorios, etc.) con sus cantidades (placas blancas, preencolado, fondo, herrajes) y 3 coeficientes de placas blancas por ml de frente (cocina, placard, vanitory) sacados de 58 presupuestos 2026.
- Cotizador v55: el agente ve las tipologías y marca cuál usa (`tipologias_ref`); en canal interno avisa "Control del taller" si el despiece se aparta más de 30% de la tipología o sale del rango de placas por ml de 2026. Las horas y personas que indica el usuario mandan sobre la estimación del agente.
- Cotizador v56: la tipología se elige por el ancho medido (dentro del mismo grupo y variante abrir/corrediza), no por el nombre que propone el modelo. En canal interno muestra qué tipología usó y cuántas placas tiene en la planilla.

## 02/11/2026 (tarde)
- Cotizador v54: la melamina blanca (Melamina blanco mate 18mm, $54.564 al 02/11) es la base. Toda placa de melamina se calcula a precio de blanca; si el color es más caro, la diferencia va aparte como "Adicional por color" (pasada por la fórmula de precio). Si un color figura más barato que la blanca (precio viejo), se cobra como blanca y se avisa. `cotizador_catalogo.precio_al_dia`: factura o precio de lista cargado hace menos de 60 días.
- Cotizador v53: precios reales. Placas y herrajes salen de `cotizador_catalogo` (última factura confirmada, llevada a hoy por dólar BCRA; si no hay factura, precio de lista marcado como desactualizado). El modelo ya no ve precios: el sistema calcula y escribe el precio.
- Mano de obra por etapa (corte, canteado, armado, terminación, instalación) con horas y personas; corte siempre 2 personas. Costo = horas × personas × costo hora MO de Personal. Precio con la fórmula del Excel (`precio_venta`, `cotiz_parametros`).
- Catálogo único: las placas y herrajes de `config_placas`/`config_herrajes` pasaron a `insumos` (con medidas de placa).
- Compras: al confirmar una factura, si un insumo ya tiene precio de otro proveedor pregunta cuál tomar (`insumos.proveedor_preferido_id`, función `conflictos_proveedor`).
- Cotizador: botón "Subir factura de compra" (mismo circuito que Compras).

## 02/11/2026
- Seguridad: `zebrano-leader` v22 cerrada (antes abierta: resumen operativo, avance de OT y gasto de Claude sin credenciales).
- Cotizador v52: render con varios proveedores (gpt-image-1 → dall-e-3 → Gemini Image → Pollinations) y guardado en Storage; se puede cotizar sin render. Antes fallaba siempre (gpt-image-1 no habilitado en la cuenta de OpenAI).
- `docs/mapa/`: vault de Obsidian con el flujo comercial y las entidades, para personas y agentes (Theron).
- Preparada (pendiente de aprobación): migración de endurecimiento (clave pública sin acceso a tablas, storage, precios internos, cron con llave interna, estados OAuth).

## 01/11/2026
- **Flujo manual completo**: botón "Nueva cotización" en Proyectos (cliente nuevo o existente, monto sin IVA, renglones de costo por rubro, presupuesto adjunto, trabajos históricos). "Nuevo cliente" en Clientes.
- **Estado Aprobado** entre Cotizado y Seña: al aprobar se fija el precio vendido y se genera la OT (`aprobar_proyecto`, `generar_ot`).
- **Imputación de compras por renglón** (`compra_imputaciones`): cada renglón de factura se reparte entre OT por cantidad; botón "Imputar completa"; lo no imputado queda como stock. Trigger impide imputar más de lo facturado.
- **Gastos y cobros por obra**: `caja_chica.ot_id`, `finanzas_movimientos.ot_id`, `pagos.proyecto_id`. Desde la ficha del proyecto se cargan gastos (flete, herrajes, colocación) y cobros.
- **Rentabilidad**: `proyecto_costos` suma imputaciones + gastos + horas × costo hora y muestra cotizado vs real, cobrado y saldo. `proyecto_materiales`: necesario vs comprado.
- Prospectos: registrar una compra crea el proyecto aprobado con su OT; los pagos quedan en el proyecto.
- Históricos: 44 cotizaciones de la base de conocimiento convertidas en 17 proyectos históricos (14 clientes) en estado Cotizado, para marcar cuáles se ganaron. Excluidos de tiempos de ciclo.
- **Seguridad del cotizador** (`zebrano-cotizador` v51): sin empleado / x-kb-secret / service role el llamado es anónimo → canal externo, no aprueba cotizaciones, topes (1.500 caracteres, 3 imágenes, 20 mensajes por sesión, 3 sesiones por IP por día, 150 llamadas externas por día, 2 renders por sesión). Consumo registrado en `ia_consumo`. La web manda el token de sesión.

## 26/05/2026
- RLS completado con políticas por rol (admin, ventas, carpintero)
- REACT_APP_SUPABASE_ANON_KEY actualizada en Vercel
- Funciones helper `get_mi_rol()` y `es_admin()` creadas en Supabase
