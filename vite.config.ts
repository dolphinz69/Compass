import { defineConfig, loadEnv } from 'vite';
import generate from './api/assessments/generate';
import evaluate from './api/assessments/evaluate';
import status from './api/assessments/status';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  for (const name of ['GEMINI_API_KEY', 'GEMINI_MODEL', 'ASSESSMENT_TOKEN_SECRET', 'COMPASS_ENABLE_AI', 'COMPASS_DEMO_ACCESS_TOKEN']) {
    if (process.env[name] === undefined && env[name] !== undefined) process.env[name] = env[name];
  }
  return {
    plugins: [{
      name: 'compass-local-api',
      configureServer(server) {
        for (const [path, route] of [['generate', generate], ['evaluate', evaluate], ['status', status]] as const) {
          server.middlewares.use('/api/assessments/' + path, (req, res) => void route(req, res));
        }
      },
    }],
  };
});
