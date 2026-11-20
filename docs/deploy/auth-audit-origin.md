# Ingress y confianza de la IP/país en la auditoría de autenticaciones

Ticket: #15419. Aplica a dev y a producción cuando exista.

## Cambio de ingress en dev (2026-11-20)

Dev ahora usa Cloudflare -> balanceador HTTPS -> HTTP:80 -> Caddy. El diseño de
confianza directa que sigue abajo corresponde al ingress anterior y no basta
para confiar en los headers a través del balanceador. El filtro actual queda
cerrado: al ver la IP privada del balanceador, Caddy descarta los headers de
Cloudflare y la auditoría guarda IP/país desconocidos. No ampliar los rangos sin
confirmar la procedencia y la restricción de acceso desde Cloudflare al LB.

Configuración, requisitos y comprobaciones:
[`dev-load-balancer.md`](../context/deploy/dev-load-balancer.md).

## Diseño

```
asesor → Cloudflare (proxy) → security group (solo rangos Cloudflare) → Caddy → builder
```

La confianza se resuelve en el ingress, en dos capas que deben cumplirse juntas:

1. **Security group**: `80` y `443` aceptan únicamente los rangos de https://www.cloudflare.com/ips/. El origen no responde por IP directa.
2. **Caddy** (`Caddyfile`, site `dev-chatbotx.fibrazo.com.co`): si el par TCP no es Cloudflare, borra `CF-Connecting-IP` y `CF-IPCountry` antes de proxear.

Con eso, un header que llega al builder ya pasó el control. `resolveAuthAuditOrigin()` (`apps/builder/src/lib/auth/auth-audit-origin.ts`) los lee directo, valida la IP con `isIP` y mapea solo `CO`/`AR`. No hay variable de entorno ni switch de aplicación que activar.

## Qué se guarda

| Caso | IP | País |
| --- | --- | --- |
| Request por Cloudflare, `CF-IPCountry: CO` / `AR` | `CF-Connecting-IP` | `co` / `ar` |
| Request por Cloudflare con otro código (`US`, `XX`) o sin header de país | `CF-Connecting-IP` | `unknown` |
| `CF-Connecting-IP` inválido (coma, basura, vacío) | sin IP | `unknown` |
| Request local (`localhost:3123`, sin Cloudflare) | sin IP | `unknown` |

"Desconocido" en el panel significa que Cloudflare no reportó Colombia ni Argentina, no que falte el dato. Si el país sale desconocido pero la IP aparece, el ingress funciona.

## Verificación

Desde una máquina fuera de la VPC:

```bash
# Tiene que fallar: el origen no se alcanza sin Cloudflare.
curl -sS -m 5 -o /dev/null -w 'directo: %{http_code}\n' https://<IP-PUBLICA-DEL-ORIGEN>/

# Tiene que dar 200.
curl -sS -m 5 -o /dev/null -w 'dominio: %{http_code}\n' https://dev-chatbotx.fibrazo.com.co/
```

Después, un login real y la última fila de `/admin/auditoria` debe mostrar IP (y país si es CO/AR).

## Puertos que no pueden quedar públicos

`docker-compose.apps.yml` publica el builder en `3123:3000`. Ese puerto **salta Caddy**: quien lo alcance puede mandar `CF-Connecting-IP` a mano y el builder lo va a creer. El security group no debe exponerlo (ni `5432`, `6379` ni `9000`).

## Mantenimiento de la lista

Los rangos de Cloudflare cambian de vez en cuando. Están en dos lugares que deben moverse juntos:

- `Caddyfile` → matcher `@not_cloudflare`.
- Security group del servidor.

Comparar contra https://www.cloudflare.com/ips/ cuando Cloudflare anuncie cambios. Si la lista del Caddyfile queda vieja, el peor caso es que se descarte una IP legítima (queda `unknown`); no abre un bypass.

## Alternativa descartada

Cloudflare Tunnel (`cloudflared`) resolvía lo mismo sin mantener rangos, pero exigía crear el túnel, guardar `CLOUDFLARE_TUNNEL_TOKEN` en AWS Secrets Manager y coordinarlo con cada entorno. Con el proxy y el security group ya en su lugar, no aporta nada acá.
