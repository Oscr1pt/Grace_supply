# Cierre de impresión de Grace Supply

## Validación local

- Recibos autenticados, 1/1 en Chromium. Un empleado sintético inició sesión, buscó la venta por número y abrió el recibo desde Ventas. En A4 y 80 mm el contenido enviado al documento de impresión coincidió con la vista previa. La venta seleccionada mostró dos unidades a RD$27.25 y un total de RD$54.50. Se verificaron el número de recibo, el cliente, el SKU y la política. Los registros de la venta y sus líneas coincidieron antes y después de imprimir.
- La misma prueba comprobó la política para recibos anteriores al corte, vigentes, a crédito y anulados. El corte usado fue `2026-11-18T03:18:00.000Z`.
- Etiquetas, 7/7 en Chromium en este cierre. Los cuatro tamaños predefinidos y tres personalizados generaron una página cada uno, con barras vectoriales. La cobertura incluye varios SKU, nombres largos y precio visible u oculto.
- Evidencia visual previa de recibos, 6/6 en Chromium. Se inspeccionaron los PDF A4 y de 80 mm. Los casos de uno y cinco productos ocuparon una página, y los de 50 productos paginaron con encabezados de tabla repetidos. Los escenarios incluyen contado, crédito, ITBIS y política de cambios y devoluciones.
- Las 18 pruebas unitarias focalizadas de catálogo, ajustes y política de recibos pasaron. El stack de QA usó Auth, Edge Runtime, PostgREST y PostgreSQL en loopback. Después del teardown se verificaron cero usuarios, perfiles, clientes, productos, ventas y líneas, y se detuvieron sus cinco contenedores.

## Pendiente con el equipo del cliente

- Imprimir un recibo desde el diálogo nativo del navegador en A4 y en la impresora térmica de 80 mm. Confirmar el tamaño de papel seleccionado en el controlador, los márgenes y el corte del rollo.
- Imprimir y escanear etiquetas de 50 × 30 mm y del tamaño más pequeño que se use en el negocio. Confirmar la lectura con el escáner del cliente.

La revisión se prepara contra `feature/searchable-entity-selectors`. La prueba autenticada verifica el documento que el botón entrega al navegador. Los PDF se generaron con Chromium y las comprobaciones físicas quedan pendientes.
