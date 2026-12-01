# System Overview

InstallPass starts as a modular monolith: one API application with explicit business modules and controlled module boundaries. The web application is a separate client. Avoid microservices until operational requirements justify them.

## Initial components

- Web: Next.js / React.
- API: TypeScript / Fastify modular monolith.
- Data: PostgreSQL.
- Files: object storage adapter to be selected later.
- Background work: introduce a queue only when a real asynchronous workflow requires it.