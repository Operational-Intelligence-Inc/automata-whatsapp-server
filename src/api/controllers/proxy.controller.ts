import { InstanceDto } from '@api/dto/instance.dto';
import { ProxyDto } from '@api/dto/proxy.dto';
import { WAMonitoringService } from '@api/services/monitor.service';
import { ProxyService } from '@api/services/proxy.service';
import { configService, Proxy } from '@config/env.config';
import { Logger } from '@config/logger.config';
import { BadRequestException, NotFoundException } from '@exceptions';
import { makeProxyAgent } from '@utils/makeProxyAgent';
import { resolvePublicHost, UnsafeHostError } from '@utils/safeFetchMedia';
import axios from 'axios';
import { isIPv6 } from 'net';

const logger = new Logger('ProxyController');

export class ProxyController {
  constructor(
    private readonly proxyService: ProxyService,
    private readonly waMonitor: WAMonitoringService,
  ) {}

  public async createProxy(instance: InstanceDto, data: ProxyDto) {
    if (!this.waMonitor.waInstances[instance.instanceName]) {
      throw new NotFoundException(`The "${instance.instanceName}" instance does not exist`);
    }

    if (!data?.enabled) {
      data.host = '';
      data.port = '';
      data.protocol = '';
      data.username = '';
      data.password = '';
    }

    if (data.host) {
      const testProxy = await this.testProxy(data);
      if (!testProxy) {
        throw new BadRequestException('Invalid proxy');
      }
    }

    return this.proxyService.create(instance, data);
  }

  public async findProxy(instance: InstanceDto) {
    if (!this.waMonitor.waInstances[instance.instanceName]) {
      throw new NotFoundException(`The "${instance.instanceName}" instance does not exist`);
    }

    return this.proxyService.find(instance);
  }

  /**
   * The proxy with its host replaced by the address it was checked against, so the test connects to exactly that.
   * A tenant must not use the proxy test to probe the server's private network, so a host that resolves to a
   * non-public address is refused unless PROXY_ALLOW_PRIVATE_HOST is set.
   */
  private async publicProxy(proxy: ProxyDto): Promise<ProxyDto> {
    if (configService.get<Proxy>('PROXY')?.ALLOW_PRIVATE_HOST) return proxy;

    try {
      const address = await resolvePublicHost(proxy.host);
      return { ...proxy, host: isIPv6(address) ? `[${address}]` : address };
    } catch (error) {
      if (!(error instanceof UnsafeHostError)) throw error;
      logger.warn(`testProxy: proxy host refused: ${error.message}`);
      // One message for every refusal, so the answer does not tell which internal names exist.
      throw new BadRequestException('Invalid proxy: the host must resolve to a public address');
    }
  }

  public async testProxy(proxy: ProxyDto) {
    const testedProxy = await this.publicProxy(proxy);

    try {
      const serverIp = await axios.get('https://icanhazip.com/');
      const response = await axios.get('https://icanhazip.com/', {
        httpsAgent: makeProxyAgent(testedProxy),
      });

      const result = response?.data !== serverIp?.data;
      if (result) {
        logger.info('testProxy: proxy connection successful');
      } else {
        logger.warn("testProxy: proxy connection doesn't change the origin IP");
      }

      return result;
    } catch (error) {
      if (axios.isAxiosError(error)) {
        logger.error('testProxy error: axios error: ' + error.message);
      } else {
        logger.error('testProxy error: unexpected error: ' + error);
      }

      return false;
    }
  }
}
