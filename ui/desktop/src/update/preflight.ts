import { access, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import type { UpdateArtifact } from './types';

// This must run before task settlement or handing bytes to a native updater.
export async function checkInstallEnvironment(options: {
  packaged: boolean; platform: string; arch: string; executable: string;
}, artifact: UpdateArtifact) {
  if (!options.packaged) throw new Error('源码预览不能安装更新，请使用安装版。');
  if (options.platform !== artifact.platform || options.arch !== artifact.arch)
    throw new Error('更新包与当前系统架构不匹配，请重新检查更新。');
  if (options.platform === 'win32') {
    if (/["\r\n]/.test(options.executable)) throw new Error('安装路径无效，请重新安装到正常目录。');
    try {
      const marker = await stat(path.join(path.dirname(options.executable), 'unins000.exe'));
      if (!marker.isFile()) throw new Error('not installed');
    } catch { throw new Error('当前为便携版，请先使用 CodeBuddy 安装包安装应用，再使用自动更新。'); }
  } else if (options.platform === 'darwin') {
    if (options.executable.includes('/AppTranslocation/'))
      throw new Error('当前应用运行在只读磁盘映像中。请退出，将 CodeBuddy 拖到“应用程序”后重新打开再更新。');
    const bundle = options.executable.match(/^(.*\.app)\/Contents\/MacOS\/[^/]+$/)?.[1];
    if (!bundle) throw new Error('无法识别应用安装位置，请从“应用程序”重新打开 CodeBuddy。');
    try { await access(bundle, constants.W_OK); await access(path.dirname(bundle), constants.W_OK); }
    catch {
      if (options.executable.startsWith('/Volumes/'))
        throw new Error('当前应用所在卷不可写，可能仍在磁盘映像中。请将 CodeBuddy 拖到“应用程序”后重新打开再更新。');
      throw new Error('没有更新此应用目录的写入权限，请将 CodeBuddy 安装到有写入权限的“应用程序”目录。');
    }
  } else throw new Error('当前平台尚未支持自动更新。');
}
