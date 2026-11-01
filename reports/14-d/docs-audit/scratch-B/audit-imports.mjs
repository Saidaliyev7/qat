// migrate.md:230 — auditImports is a pure function
const { auditImports } = await import('../../../../packages/toolchain/src/migrate.js')
console.log(JSON.stringify(auditImports(['react-dom/client', '@mui/material/Button']), null, 1))
