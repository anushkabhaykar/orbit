import 'dotenv/config';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 3001);
const app = createApp();

app.listen(PORT, () => {
  const mode = process.env.GEMINI_API_KEY?.trim() ? 'Gemini Live' : 'Zero-Assumption Rule Engine';
  const db = process.env.MONGODB_URI?.trim() ? 'MongoDB' : 'In-Memory + localStorage';
  console.log(`\nORBIT API running at http://localhost:${PORT}`);
  console.log(`Engine: ${mode}`);
  console.log(`Storage: ${db}\n`);
});
