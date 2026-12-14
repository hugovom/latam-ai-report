# Reporte de incidentes de IA y neurotecnología · América Latina (prototipo)

Un formulario y un esquema de datos abiertos para que personas afectadas, familias, docentes, periodistas y organizaciones documenten daños causados por inteligencia artificial o neurotecnología en América Latina.

Cada reporte usa un esquema propio que se conecta con el **marco común de reporte de incidentes de IA de la OCDE (2025)** y con la **AI Incident Database (AIID)**. Así un caso de la región puede llegar a esos registros sin reescribirse.

Prototipo en línea: https://blog.hugoosorio.com/latam-ai-report/

Este proyecto continúa el análisis [latam-ai-incidents](https://github.com/hugovom/latam-ai-incidents). Ese análisis encontró tres cosas:

- América Latina tiene el 1.9 % de los incidentes de la AIID y hasta el 4.1 % de los del monitor de la OCDE.
- La región tiene el 8.1 % de la población mundial.
- El fallo de la Corte Suprema de Chile sobre Emotiv está en el monitor de la OCDE sin país asignado, así que no aparece al filtrar por Chile.

## El esquema

El esquema sigue la organización del [Estándar de Datos de Contrataciones Abiertas (OCDS)](https://standard.open-contracting.org/):

| Carpeta | Contenido |
|---|---|
| `schema/report-schema.json` | Esquema base en JSON Schema 2020-12. Cada campo tiene `title` y `description`. Las claves van en inglés y en camelCase. |
| `codelists/` | Listas de códigos en CSV con las columnas `Code`, `Title` y `Description`, igual que en OCDS. Cada campo cerrado declara su `codelist` y su `enum`. |
| `extensions/` | Lo que la OCDE y la AIID no cubren, como extensiones al estilo OCDS: un `extension.json` y un parche JSON Merge Patch (RFC 7396) al esquema. Los archivos `+nombre.csv` agregan códigos a una codelist base. |
| `mapping/` | Correspondencias en CSV: `oecd.csv` (campo → criterio de la OCDE), `oecd-codes.csv` (código → valor de la OCDE), `oecd-severity.csv` (cómo se calcula la severidad) y `aiid.csv` (campo → campo de la AIID). |
| `form/form.json` | Los pasos del formulario y el orden de las preguntas, apuntando a rutas del esquema. |
| `locale/` | Textos del formulario en español e inglés. |
| `example/report.json` | Un reporte **ficticio** y válido. |

### Extensiones

- **`neurotechnology`:** agrega la neurotecnología como tipo de tecnología, la privacidad mental como tipo de daño, y datos sobre el dispositivo, los datos que recolectó y el consentimiento.
- **`minors`:** registra si quien reporta es menor de 18 años, sin pedir su edad. En ese caso el esquema no permite datos de contacto.
- **`vulnerableGroups`:** registra si el daño afectó en particular a grupos en situación de vulnerabilidad.

### Cobertura de la OCDE

El formulario cubre 16 de los 29 criterios de la OCDE, incluidos los 7 obligatorios. Los demás son técnicos (datos de entrenamiento, modelo, nivel de autonomía, sector) y los completa quien analiza el reporte, no la persona afectada. La tabla completa está en `mapping/oecd.csv`.

## Privacidad por diseño

- No hay servidor, base de datos ni analítica. La página solo descarga sus propios archivos.
- No usa `localStorage` ni cookies. Si se recarga la página, todo se borra.
- Una política CSP impide que la página cargue código o envíe datos a otros dominios, y no permite scripts en línea.
- No acepta archivos adjuntos, solo enlaces públicos.
- Antes de exportar, la página detecta correos, teléfonos, usuarios de redes, RUT, CURP y CPF, y permite quitarlos.

**Esto es un prototipo.** No envía reportes a ningún lado. La versión completa necesita:

- envío cifrado;
- moderación humana;
- protocolos de cuidado para niñas, niños y adolescentes;
- un acuerdo con los registros para enviarles los casos.


## Fuentes

- OECD (2025), *Towards a common reporting framework for AI incidents*, CC BY 4.0.
- AI Incident Database: formulario de envío y guía editorial.

## Licencia

El código tiene licencia MIT.

## Uso de IA

Este prototipo se desarrolló con asistencia de Claude (Anthropic). Hugo Osorio definió el problema, el diseño del esquema y las decisiones del formulario, y revisó el resultado.
