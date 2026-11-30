// Preloaded into the services only when measuring coverage: V8 writes its coverage file when the
// process exits, and a service killed by the default SIGTERM never gets there.
import process from 'node:process';

process.on('SIGTERM', () => process.exit(0));
process.on('SIGINT', () => process.exit(0));
