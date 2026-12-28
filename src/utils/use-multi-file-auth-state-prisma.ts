import { prismaRepository } from '@api/server.module';
import { CacheService } from '@api/services/cache.service';
import { CacheConf, configService } from '@config/env.config';
import { Logger } from '@config/logger.config';
import { INSTANCE_DIR } from '@config/path.config';
import { AuthenticationState, BufferJSON, initAuthCreds, WAProto as proto } from 'baileys';
import fs from 'fs/promises';
import path from 'path';

import { CredsStoreError, loadOrCreateCreds, writeCreds } from './creds-store';

const fixFileName = (file: string): string | undefined => {
  if (!file) {
    return undefined;
  }
  const replacedSlash = file.replace(/\//g, '__');
  const replacedColon = replacedSlash.replace(/:/g, '-');
  return replacedColon;
};

async function fileExists(file: string): Promise<any> {
  try {
    const stat = await fs.stat(file);
    if (stat.isFile()) return true;
  } catch {
    return;
  }
}

const logger = new Logger('useMultiFileAuthStatePrisma');

/** Removes the stored session without reading it, so that it also works on credentials that can't be read. */
export async function removePrismaAuthState(sessionId: string, cache: CacheService): Promise<void> {
  const cacheConfig = configService.get<CacheConf>('CACHE');

  // Redis
  try {
    if (cacheConfig.REDIS.ENABLED) {
      await cache.delete(sessionId);
      logger.info({ action: 'redis.delete', sessionId });

      return;
    }
  } catch (err) {
    logger.warn({ action: 'redis.delete', sessionId, err });
  }

  logger.info({ action: 'auth.key.delete', sessionId });

  try {
    await prismaRepository.session.deleteMany({ where: { sessionId } });
  } catch (error) {
    logger.error(CredsStoreError.from('delete', sessionId, error).message);
  }
}

export default async function useMultiFileAuthStatePrisma(
  sessionId: string,
  cache: CacheService,
): Promise<{
  state: AuthenticationState;
  saveCreds: () => Promise<void>;
  removeCreds: () => Promise<void>;
}> {
  const localFolder = path.join(INSTANCE_DIR, sessionId);
  const localFile = (key: string) => path.join(localFolder, fixFileName(key) + '.json');
  await fs.mkdir(localFolder, { recursive: true });

  // The signal keys, in Redis or in local files. The credentials are in the database (creds-store.ts).
  async function writeData(data: any, key: string): Promise<any> {
    const dataString = JSON.stringify(data, BufferJSON.replacer);
    const cacheConfig = configService.get<CacheConf>('CACHE');

    if (cacheConfig.REDIS.ENABLED) {
      return await cache.hSet(sessionId, key, data);
    }
    await fs.writeFile(localFile(key), dataString);
  }

  async function readData(key: string): Promise<any> {
    try {
      const cacheConfig = configService.get<CacheConf>('CACHE');

      if (cacheConfig.REDIS.ENABLED) {
        return await cache.hGet(sessionId, key);
      }
      if (!(await fileExists(localFile(key)))) return null;
      const rawData = await fs.readFile(localFile(key), { encoding: 'utf-8' });
      return JSON.parse(rawData, BufferJSON.reviver);
    } catch {
      return null;
    }
  }

  async function removeData(key: string): Promise<any> {
    try {
      const cacheConfig = configService.get<CacheConf>('CACHE');

      if (cacheConfig.REDIS.ENABLED) {
        return await cache.hDelete(sessionId, key);
      }
      await fs.unlink(localFile(key));
    } catch {
      return;
    }
  }

  const creds = await loadOrCreateCreds(prismaRepository.session, sessionId, initAuthCreds);

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readData(`${type}-${id}`);
              if (type === 'app-state-sync-key' && value) {
                value = proto.Message.AppStateSyncKeyData.create(value);
              }

              data[id] = value;
            }),
          );
          return data;
        },
        set: async (data) => {
          const tasks = [];
          for (const category in data) {
            for (const id in data[category]) {
              const value = data[category][id];
              const key = `${category}-${id}`;

              tasks.push(value ? writeData(value, key) : removeData(key));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: () => writeCreds(prismaRepository.session, sessionId, creds),

    removeCreds: () => removePrismaAuthState(sessionId, cache),
  };
}
