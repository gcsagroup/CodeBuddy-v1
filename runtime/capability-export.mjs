import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

// Reuse the ZIP implementation shipped with the locked Harness distribution.
const { zip } = createRequire(new URL('./harness/package.json', import.meta.url))('fflate');
const { stringify } = createRequire(new URL('../ui/desktop/package.json', import.meta.url))('smol-toml');
const id = value => createHash('sha256').update(value).digest('hex').slice(0, 12);

export async function exportCapabilities({ library, settings }, input) {
  if (typeof input.skills !== 'boolean' || typeof input.tools !== 'boolean' || !input.skills && !input.tools)
    throw Error('Select skills or MCP tools to export');
  const files = Object.create(null);
  let bytes = 0;
  const add = (name, data) => {
    if (name.split('/').some(part => !part || part === '.' || part === '..' || /[\\:\0]/.test(part)) || files[name])
      throw Error('Invalid or duplicate export path');
    const content = Buffer.isBuffer(data) ? data : Buffer.from(data);
    bytes += content.length;
    if (bytes > 32 * 1024 * 1024 || Object.keys(files).length >= 4096)
      throw Error('Export exceeds 32 MiB or 4096 files; reduce the selected content');
    files[name] = content;
  };
  const manifest = { version: 1, skills: [], tools: [], requiredVariables: [] };
  if (input.skills) {
    const { skills, diagnostics } = await library.listSkills();
    if (diagnostics?.length) throw Error('Some skills could not be read; resolve skill management diagnostics before exporting');
    for (const skill of skills.filter(s => ['global', 'shared_user'].includes(s.source.rootKind))) {
      const folder = `skills/${skill.name}-${id(JSON.stringify(skill.source))}`;
      for (const file of await library.exportSkillFiles(skill)) add(`${folder}/${file.relativePath}`, file.buffer);
      manifest.skills.push({ name: skill.name, directory: folder, enabled: skill.enabled });
    }
  }
  if (input.tools) {
    const servers = Object.create(null);
    for (const entry of await settings.extensions()) {
      if (entry.extension.type !== 'mcp') continue;
      const extension = entry.extension, server = extension.server;
      if (server.type && !['stdio', 'http'].includes(server.type)) throw Error(`Unsupported MCP transport: ${server.name}`);
      const config = { enabled: false };
      const variable = (group, name) => {
        const key = `CODEBUDDY_EXPORT_${id(entry.configKey + ':' + group + ':' + name).toUpperCase()}`;
        manifest.requiredVariables.push({ server: server.name, field: `${group}.${name}`, variable: key });
        return key;
      };
      if (server.command) {
        config.command = server.command;
        config.args = server.args ?? [];
        if (server._meta?.cwd) config.cwd = server._meta.cwd;
        config.env = Object.fromEntries((server.env ?? []).map(e => [e.name, '${' + variable('env', e.name) + '}']));
      } else {
        const url = new URL(server.url);
        url.username = ''; url.password = ''; url.hash = '';
        for (const key of new Set(url.searchParams.keys())) url.searchParams.set(key, 'REPLACE_ME');
        config.url = url.href;
        config.env_http_headers = Object.fromEntries((server.headers ?? []).map(h => [h.name, variable('headers', h.name)]));
      }
      if (extension.available_tools !== undefined) {
        if (!Array.isArray(extension.available_tools) || !extension.available_tools.length)
          throw Error(`Cannot preserve MCP tool restrictions: ${server.name}`);
        config.enabled_tools = extension.available_tools;
      }
      if (server._meta?.startupTimeoutMs) config.startup_timeout_sec = server._meta.startupTimeoutMs / 1000;
      if (extension.timeout !== undefined) config.tool_timeout_sec = extension.timeout;
      servers[server.name] = config;
      manifest.tools.push({ name: server.name, enabled: false });
    }
    add('config.toml', stringify({ mcp_servers: servers }));
  }
  if (!manifest.skills.length && !manifest.tools.length) throw Error('No user skills or MCP tools to export');
  add('manifest.json', JSON.stringify(manifest, null, 2));
  const notes = {
    'README.zh-CN.txt': '技能与 MCP 配置导出\n解压 ZIP，在 CodeBuddy 设置 → 导入与导出 → 扫描位置，把 Codex Home 设为解压目录并扫描。导入后默认关闭。\n包含全局和已共享技能及附带文件，不包含插件内置技能、项目专属技能、对话、账号或登录状态。\nMCP 环境变量及请求头值已替换，URL 查询参数需重新填写；变量清单见 manifest.json。命令、参数、技能文件保持原文，可能包含敏感信息，请自行检查后分享。机器路径需要按目标电脑调整。\n同名技能不会互相覆盖。ZIP 未加密。\n',
    'README.zh-TW.txt': '技能與 MCP 設定匯出\n解壓縮 ZIP，在 CodeBuddy 設定 → 匯入與匯出 → 掃描位置，將 Codex Home 設為解壓縮目錄並掃描。匯入後預設停用。\n包含全域和已共用技能及附帶檔案，不包含外掛內建技能、專案專屬技能、對話、帳號或登入狀態。\nMCP 環境變數和標頭值已替換，URL 查詢參數需重新填寫；變數清單見 manifest.json。命令、參數和技能檔案保留原文，可能包含敏感資訊，分享前請檢查。機器路徑需按目標電腦調整。\n同名技能不覆寫。ZIP 未加密。\n',
    'README.en.txt': 'Skills and MCP configuration export\nExtract the ZIP, open CodeBuddy Settings > Import and export > Scan locations, set Codex Home to the extracted directory, then scan. Imported items remain disabled.\nIncludes global and registered shared skills with companion files. Excludes bundled plugin skills, project-only skills, chats, accounts and login sessions.\nMCP environment/header values are replaced; URL query values must be restored. See manifest.json for required variables. Commands, arguments and skill files remain verbatim and may contain sensitive data: review before sharing. Adjust machine-specific paths.\nSame-name skills are not overwritten. ZIP is not encrypted.\n',
  };
  for (const [name, content] of Object.entries(notes)) add(name, content);
  const data = await new Promise((resolve, reject) => zip(files, { level: 6 }, (error, result) => error ? reject(error) : resolve(result)));
  return { filename: `codebuddy-capabilities-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`,
    data: Buffer.from(data).toString('base64'), skills: manifest.skills.length, tools: manifest.tools.length };
}
