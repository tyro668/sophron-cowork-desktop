import { isAbsolute, join } from 'node:path';
import Conf from 'conf';
import { host } from '#sophorn-host';

export type Options<T extends object> = ConstructorParameters<typeof Conf<T>>[0] & {
  name?: string;
};

/** Same file layout/codec as Electron Store, without registering an IPC listener. */
export default class ProfileStore<T extends object> extends Conf<T> {
  constructor({ name = 'config', ...options }: Options<T>) {
    const cwd =
      options.cwd && isAbsolute(options.cwd) ? options.cwd : join(host.userData, options.cwd || '');
    super({ projectVersion: host.version, ...options, configName: name, cwd });
  }
}
