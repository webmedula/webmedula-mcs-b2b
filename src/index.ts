import { config } from './config';
import { logger } from './logger';
import { startKeepAlive } from './oauth/oauthClient';
import { iniciarAgendador } from './core/sync';
import { buildServer } from './server';
import { gravarVisitas } from './core/visitas';

async function main() {
  const app = await buildServer();
  await app.listen({ port: config.port, host: '0.0.0.0' });
  logger.info(`Portal B2B ${config.appVersion} no ar na porta ${config.port}${config.demo ? ' (modo demonstracao)' : ''}`);
  startKeepAlive();
  iniciarAgendador();
  // Ao desligar (nova implantacao), grava as visitas que ainda estao so na memoria.
  for (const sinal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(sinal, () => {
      gravarVisitas();
      process.exit(0);
    });
  }
}

main().catch((err) => {
  logger.error('Falha ao iniciar:', err);
  process.exit(1);
});
