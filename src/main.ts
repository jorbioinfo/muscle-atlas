// Placeholder entry point; the scene task replaces this.
import { loadCatalog } from './data/load.ts';

const catalog = loadCatalog();
const app = document.querySelector<HTMLDivElement>('#app');
if (app) app.textContent = `肌肉目錄：${catalog.muscles.length} 筆`;
