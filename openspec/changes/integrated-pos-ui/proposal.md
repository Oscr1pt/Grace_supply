# Proposal

## Why

El flujo actual de Ventas usa diálogos separados para buscar productos, armar la venta y consultar el historial. La maqueta POS aprobada integra catálogo, carrito persistente, cobro y cuadres para reducir cambios de contexto sin mover la autoridad de pagos, caja o inventario fuera de PostgreSQL.

## What Changes

- Trasladar la distribución aprobada de dos paneles al módulo Ventas: navegación de Productos, Historial y Cuadres a la izquierda, y carrito/cobro permanente a la derecha.
- Integrar catálogo con búsqueda por nombre/SKU/código, escaneo existente, selección rápida, edición y eliminación de líneas; conservar historial, filtros, paginación y acciones actuales.
- Presentar efectivo, tarjeta, transferencia y crédito como asignaciones; calcular saldo pendiente y cambio sin sumar el efectivo entregado al total asignado.
- Integrar las acciones existentes de apertura, movimientos, cuadre e historial diario sin duplicar sus operaciones ni permitir ventas después del cierre.
- Conservar venta ocasional, elegibilidad de crédito, ITBIS, precios, inventario, recibos, idempotencia, anulaciones y permisos existentes.
- Mantener scroll interno solo en los paneles aprobados y evitar scroll de página en los viewports soportados.

## Capabilities

### New Capabilities
- `integrated-pos-experience`: navegación y venta persistente dentro del POS aprobado.

### Modified Capabilities
Ninguna. Los contratos financieros, de pagos y caja existentes se consumen sin cambiar sus reglas de servidor.

## Impact

Cambios centrados en `src/routes/_app/sales.tsx` y componentes de presentación reutilizables; pruebas de componentes/Playwright y regresión de posting. No requiere migración ni dependencia nueva. El servidor continúa validando pagos, permisos, stock, crédito, caja e idempotencia.
