# Tandi

**Buy on your terms.** Marketplace inverso. Una persona publica lo que necesita y su presupuesto. Los vendedores envían propuestas privadas y el comprador elige una. La interfaz está en inglés y los precios se expresan en USD.

## Arranque local con Docker Compose

Instalá Docker Desktop con Compose v2 y ejecutá estos comandos desde una terminal.

```sh
git clone https://github.com/FabrizioContrerasSarmiento/Tandi.git
cd Tandi
docker compose up --build --wait
```

Abrí [http://localhost:3000](http://localhost:3000). Usá ese origen exacto porque la API comprueba el origen de las escrituras. El primer arranque descarga las imágenes y compila los servicios. El catálogo empieza vacío. La portada usa una composición generada para Tandi y servida localmente en formato WebP.

- `docker compose logs -f` muestra los registros.
- `docker compose down` detiene los servicios. PostgreSQL conserva sus datos en un volumen.
- `docker compose up --build --wait` vuelve a arrancar con los cambios.

Compose solo expone la web por la interfaz local. Las credenciales predeterminadas son de desarrollo. Podés definir `POSTGRES_PASSWORD` en un archivo `.env` en la raíz antes de crear el volumen.

## Probar una compra entre dos cuentas

1. En una ventana normal, elegí **Post a request** y **Create account**. Publicá una notebook con un presupuesto de 500 USD.
2. En una ventana de incógnito, registrá una cuenta diferente. Abrí **Explore requests**, buscá la notebook y entrá a **View request**. Ofrecé 425 USD e indicá las condiciones.
3. Volvé a la primera ventana. Abrí **View request** en **My requests**. Las ofertas se actualizan cada cinco segundos mientras el detalle está abierto, salvo durante la confirmación. Seleccioná **Review offer** y después **Accept offer**.
4. El comprador puede volver al pedido desde **My activity → My requests**. El vendedor lo encuentra en **My activity → My offers**. Los dos pueden coordinarse por el chat privado. El chat muestra los últimos 100 mensajes y se actualiza cada cinco segundos mientras está abierto. El ícono de mensajes abre todas las conversaciones y marca los mensajes visibles como leídos. La campana abre las últimas 60 notificaciones de ofertas, negociaciones y pedidos.

Cualquier cuenta puede comprar y vender. Cada vendedor puede actualizar su propuesta hasta el cierre. En pedidos nuevos el presupuesto es flexible por defecto. **Strict** impide superar el monto y **Private** lo oculta a los vendedores sin limitar las ofertas. Las solicitudes anteriores conservan el tope estricto. Solo el comprador ve todas las propuestas. Las solicitudes abiertas se pueden cancelar. La aceptación registra un pedido y cierra la solicitud. **Tandi no custodia dinero ni contrata envíos.**

## Flujos de la cuenta

- El ícono de perfil permite modificar el avatar, el nombre y la biografía. Los perfiles son públicos. El nombre en una oferta o solicitud abre la reputación y las 25 reseñas más recientes.
- Un corazón guarda la solicitud en **My activity → Favorites**. **Save search** conserva el texto, la categoría y el orden para volver a aplicarlos desde **Saved searches**.
- Con **Make counteroffer**, el comprador propone un precio menor. El vendedor puede aceptarlo, rechazarlo o revisar su oferta. Si acepta el precio, el comprador todavía debe confirmar la oferta vigente. Una propuesta de precio por sí sola nunca crea un pedido.
- **My activity → Orders** muestra compras y ventas acordadas. El vendedor informa la entrega o el retiro y el comprador confirma la recepción. Ambas partes pueden publicar una reseña por pedido tras confirmar el pago y la recepción. La reputación refleja estas declaraciones de los participantes, no una verificación independiente.
- **Report a problem** pausa las actualizaciones del pedido y avisa a la contraparte. Quien inició la pausa puede cerrarla. El chat sigue abierto. No hay arbitraje, reversión de pagos ni atención al cliente automática.

## Métodos de pago

**Cash** y **Bank transfer** registran el método acordado. El comprador paga fuera de Tandi. El vendedor debe comprobar el ingreso en su cuenta o recibir el efectivo antes de confirmar. No compartas claves, códigos ni números de tarjeta en el chat.

La opción de tarjeta es una integración de prueba de Stripe Checkout con cargos directos a cuentas conectadas. Está deshabilitada por defecto y rechaza claves de producción. Para probarla, configurá en el archivo local `.env` una clave de prueba de la plataforma y la relación entre el número de miembro del vendedor y su cuenta conectada de prueba habilitada para tarjetas. Estos son valores de ejemplo.

```dotenv
STRIPE_SECRET_KEY=sk_test_REEMPLAZAR
STRIPE_ACCOUNTS='{"2":"acct_REEMPLAZAR"}'
```

Recreá la API con `docker compose up -d --wait api`. Ingresá como comprador y elegí una orden sin método seleccionado del vendedor configurado. Con **Card · Stripe test checkout** se abre la página alojada de Stripe. Volvé al pedido y elegí **Verify or resume test payment**. La API consulta la sesión en Stripe y valida referencia, moneda, monto y estado. No alcanza con volver a la web. Las sesiones vencidas pueden reemplazarse tras la consulta. Un pago de prueba no transfiere fondos. No uses la base de prueba para reputaciones reales.

## Desarrollo sin contenedores

Usá Node.js 24, Go 1.27.5 o superior y PostgreSQL 18 o compatible. Creá una base vacía y configurá `DATABASE_URL` con la URL de conexión. También se aceptan las variables estándar `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE`, `PGPASSWORD` y `PGSSLMODE`.

En una terminal ejecutá la API. Al arrancar aplica el esquema inicial idempotente de `backend/schema.sql`.

```sh
cd backend
go mod download
go run .
```

En otra terminal iniciá la web.

```sh
cd apps/web
npm ci
npm run dev
```

Por defecto Next.js redirige `/api/*` a `http://127.0.0.1:8080`. Para cambiar el destino, definí `API_INTERNAL_URL` antes del build de Next.js. Para cambiar el origen externo permitido, definí `APP_ORIGIN` en el proceso de Go.

## Arquitectura y pruebas

- `apps/web` contiene Next.js, React, TypeScript, Tailwind y las fuentes locales. `app/api.ts` define los tipos de los datos JSON.
- `backend` contiene la API HTTP en Go. PostgreSQL almacena usuarios, sesiones, solicitudes, propuestas, pedidos y mensajes. Los montos se guardan en centavos enteros.
- Las sesiones usan una cookie HttpOnly y vencen en siete días. Los POST requieren `Origin` y `X-Tandi: 1`. El servidor valida los permisos independientemente de la interfaz.
- La aceptación compara la oferta con el precio y los términos revisados. Cada modificación bloquea la fila de la solicitud y la base admite un único pedido por solicitud. Repetir la misma aceptación devuelve el pedido existente.

Desde `backend`, ejecutá `go vet ./...` y `go test -race -count=1 ./...`. Para incluir la integración con PostgreSQL, definí `TEST_DATABASE_URL` antes de correr los tests. Se usa y elimina un esquema aislado en esa base. Sin la variable, solo corren las pruebas unitarias.

Desde `apps/web`, ejecutá `npm ci` y `npm run build`. Para probar el sistema completo, iniciá los servicios con una base de pruebas y ejecutá `npx playwright install chromium` seguido de `npm run smoke`. La prueba crea dos usuarios y un pedido de prueba. Usá `TEST_ORIGIN` para cambiar la URL predeterminada.

## Fotos y privacidad

El nombre de perfil y las fotos del pedido son públicos. Las fotos de la oferta se comparten solo con el comprador y el autor de la propuesta. Cada formulario admite hasta tres fotos JPG, PNG o WebP de hasta 12 MB cada una. El navegador las reduce y la API las vuelve a codificar como JPEG antes de almacenarlas en PostgreSQL. Cambiar las fotos invalida cualquier confirmación pendiente de la versión anterior de la oferta.

## Alcance

Primera versión para validación local. Antes de abrir el registro al público quedan pendientes la verificación y recuperación de cuentas, límites de abuso por usuario y origen, moderación, copias de seguridad y operación con HTTPS. Faltan el alta y la verificación de vendedores con el procesador, pagos reales, conciliación con webhooks, devoluciones, disputas administradas, logística integrada, notificaciones externas, compras grupales y despliegue en la nube.
