# Restaurar un respaldo horario

- Bucket privado `respaldos`: `horario/AAAA-MM-DD_HH.json.gz` (hora UTC, últimos 48) y `diario/AAAA-MM-DD.json.gz` (últimos 30).
- Contenido: `{ "tabla": [filas] }` de todo `public`, salvo los tokens de Google, TikTok y Mercado Libre (se reconectan).
- No cubre: archivos de Storage, cuentas de Auth, ni la pérdida del proyecto entero. Para eso está el backup diario de Supabase (que tampoco incluye los archivos).

Recuperar una tabla: bajar el archivo desde el panel, descomprimirlo y cargar esa tabla en una copia aparte antes de tocar la real:

```sql
create table public.clientes_recuperada as
select * from jsonb_populate_recordset(null::public.clientes, '<arreglo JSON de la tabla>'::jsonb);
alter table public.clientes_recuperada enable row level security;

-- Comparar y devolver solo lo que falta:
insert into public.clientes select * from public.clientes_recuperada on conflict (id) do nothing;
drop table public.clientes_recuperada;
```

Las tablas con triggers (cotizaciones, OT, prospectos) pueden avisar a los agentes al reinsertar. Hacerlo en una transacción con los triggers apagados (Supabase no permite `session_replication_role`):

```sql
begin;
alter table public.ordenes_trabajo disable trigger user;
-- insert ...
alter table public.ordenes_trabajo enable trigger user;
commit;
```

## Copia fuera de Supabase

Todos los días a las 00:37, `respaldo-datos` sube a la rama `respaldo` del repo privado `martin-tomasella/zebrano`:

- `datos/AAAA-MM-DD.json.gz`: el mismo formato del respaldo horario, sin las claves internas de `zebrano_contexto` (n8n, Alfred, proxy).
- `archivos/<bucket>/<ruta>`: facturas, documentos, planos y renders. Nunca borra: un archivo eliminado en Supabase sigue ahí, y los reemplazados quedan en el historial.

Si el repo deja de ser privado, o si aparece algo con forma de clave en los datos, la copia se frena y Zebrano lo avisa en la Oficina. Recuperar un archivo: descargarlo de esa rama y volver a subirlo al mismo bucket y ruta.
