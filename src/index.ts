import { config } from './config';
import { logger } from './logger';
import { startKeepAlive } from './oauth/oauthClient';
import { iniciarAgendador } from './core/sync';
import { buildServer } from './server';

async function main() {
  const app = await buildServer();
  await app.listen({ port: config.port, host: '0.0.0.0' });
  logger.info(`Portal B2B ${config.appVersion} no ar na porta ${config.port}${config.demo ? ' (modo demonstracao)' : ''}`);
  startKeepAlive();
  iniciarAgendador();
}

main().catch((err) => {
  logger.error('Falha ao iniciar:', err);
  process.exit(1);
});
