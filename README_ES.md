[English](./README.md) | [简体中文](./README_ZH.md) | [日本語](./README_JA.md) | [한국어](./README_KO.md) | [Español](./README_ES.md)

# Caelo

**Análisis estático para los errores que dejan las aplicaciones escritas con IA: código que pasa la comprobación de tipos, se ejecuta y aun así está mal.**

```bash
npx caelo .
```

Ejecuta el comando desde la carpeta del proyecto. El punto (`.`) indica la carpeta actual. Para analizar otra carpeta, ejecuta `npx caelo ./my-app`.

Caelo es un CLI de seguridad local y servidor MCP gratuito de Irth Labs. Tiene licencia MIT y requiere Node.js 18 o posterior. Inspecciona archivos mediante reglas fijas, sin subir código fuente ni llamar a un modelo de IA. La primera ejecución con npx puede descargar el paquete desde npm.

https://github.com/user-attachments/assets/41ed00a5-6dba-40e6-9113-26d0bbb467ab

## Un ejemplo

```ts
const USD_PER_OUTPUT_TOKEN = 15 / 1_000_000;
const cost = usage.output_tokens ?? 0 * USD_PER_OUTPUT_TOKEN;
```

`??` tiene menos precedencia que `*`, así que el precio nunca se aplica. Una respuesta de 2.000 tokens se guarda como 2.000 dólares, cuando costó 3 centavos. No hay ningún error y los tipos son correctos. Caelo lo detecta. El [ejemplo completo en inglés](./README.md#three-bugs-in-a-route-that-looks-finished) muestra tres problemas en una misma ruta.

## Inicio rápido

El informe oculta los valores de las credenciales detectadas. Para obtener el resultado en JSON, ejecuta `npx caelo . --json`.

### Claude Code

```bash
claude mcp add caelo -- npx -y caelo --mcp
```

### Cursor

Añade esta configuración a `.cursor/mcp.json`.

```json
{"mcpServers":{"caelo":{"command":"npx","args":["-y","caelo","--mcp"]}}}
```

## Comprobaciones y límites

Las comprobaciones predeterminadas incluyen cálculos de coste de IA en los que el precio no se aplica, rutas de IA sin límites de solicitudes o tiempos de espera, bucles de Anthropic sin caché de prompts, tablas de Supabase sin seguridad a nivel de fila, formatos de claves compatibles y archivos de entorno seguidos por Git. La cobertura de formatos y contexto es limitada. Revisa los resultados antes de actuar.

Algunas reglas candidatas, como las reglas abiertas de Firebase, están desactivadas por defecto. Se pueden activar con `CAELO_CANDIDATE_RULES`. Consulta las reglas y su estado en el [README en inglés](./README.md#what-it-checks).

En la revisión ciega de 300 proyectos públicos del 10 de diciembre de 2026, se confirmaron 33/40 avisos de tiempo de espera y 13/15 avisos de límites de solicitudes. Las otras reglas tuvieron muestras insuficientes para demostrar su precisión. Las notas de medición están en `lib/candidate-rules.js`.

Los códigos de salida son 0 (sin hallazgos critical), 1 (algún hallazgo critical), 2 (cobertura incompleta o error interno) y 64 (uso incorrecto). Un resultado sin hallazgos no demuestra que la aplicación sea segura. El análisis estático no ejecuta tu aplicación.

## Participa

Si Caelo te resultó útil, puedes [darle una estrella en GitHub](https://github.com/irthlabs/caelo). Usa las plantillas de incidencias para informar de errores, falsos positivos o proponer una regla. Sigue [CONTRIBUTING.md](./CONTRIBUTING.md) y aporta solo datos sintéticos. No incluyas secretos reales ni código de clientes.

[Licencia MIT](./LICENSE).
