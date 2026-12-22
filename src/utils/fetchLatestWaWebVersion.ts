import axios from 'axios';
import { DEFAULT_CONNECTION_CONFIG, fetchLatestBaileysVersion } from 'baileys';

import { createWaWebVersionResolver } from './wa-web-version-resolver';

/** The WhatsApp Web version for new sockets and `GET /`. See createWaWebVersionResolver for caching and fallbacks. */
export const fetchLatestWaWebVersion = createWaWebVersionResolver({
  async fetchServiceWorker(timeoutMs) {
    const { data } = await axios.get('https://web.whatsapp.com/sw.js', { responseType: 'text', timeout: timeoutMs });
    return data;
  },
  fetchBaileysVersion: () => fetchLatestBaileysVersion(),
  embeddedVersion: DEFAULT_CONNECTION_CONFIG.version,
});
